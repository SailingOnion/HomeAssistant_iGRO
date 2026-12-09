"""Unit tests for Strain & Breeder Catalogue and Auto Plant Naming (Issue #40)."""

from __future__ import annotations

from pathlib import Path
import sqlite3

import pytest

from custom_components.igro.calculations import (
    compute_batch_plant_names,
    compute_next_plant_name,
)
from custom_components.igro.database import SCHEMA_VERSION, IGroDatabase


def test_compute_next_plant_name() -> None:
    """Auto plant naming increments sequentially per strain, case-insensitively."""
    assert compute_next_plant_name("Northern Lights", []) == "Northern Lights #1"
    assert (
        compute_next_plant_name(
            "Northern Lights", ["Northern Lights #1", "Northern Lights #2"]
        )
        == "Northern Lights #3"
    )
    assert (
        compute_next_plant_name(
            "Northern Lights", ["northern lights", "Northern Lights 4", "OG Kush #12"]
        )
        == "Northern Lights #5"
    )
    assert compute_next_plant_name("", ["Plant #1"]) == "Plant #2"


@pytest.mark.asyncio
async def test_catalogue_seeding_crud_and_auto_naming(tmp_path: Path) -> None:
    """Schema v14 seeds starter breeders/strains once, supports CRUD, and auto-names plants."""
    assert SCHEMA_VERSION >= 14
    db = IGroDatabase(tmp_path / "catalogue.db")
    await db.async_initialize()

    breeders = await db.async_list_breeders()
    strains = await db.async_list_strains()
    breeder_names = {b["name"] for b in breeders}
    strain_names = {s["name"] for s in strains}
    assert "Sensi Seeds" in breeder_names
    assert "Mephisto Genetics" in breeder_names
    assert "Northern Lights" in strain_names
    assert "Double Grape" in strain_names

    # Deleting a starter entry stays deleted across re-initialization
    ace = next(b for b in breeders if b["name"] == "Ace Seeds")
    assert await db.async_delete_breeder(ace["id"]) is True
    await db.async_initialize()
    assert "Ace Seeds" not in {b["name"] for b in await db.async_list_breeders()}

    # Breeder & Strain CRUD
    b_custom = await db.async_create_breeder(
        {"name": "SolFire Gardens", "website": "https://example.com", "notes": "Exotics"}
    )
    assert b_custom["name"] == "SolFire Gardens"
    b_upd = await db.async_update_breeder(b_custom["id"], {"notes": "Updated note"})
    assert b_upd is not None and b_upd["notes"] == "Updated note"

    s_custom = await db.async_create_strain(
        {
            "name": "Hood Candyz",
            "breeder_id": b_custom["id"],
            "plant_type": "photoperiod",
            "expected_flower_days": 63,
            "lineage": "Why U Gelly x Runtz",
        }
    )
    assert s_custom["name"] == "Hood Candyz"
    assert s_custom["expected_flower_days"] == 63

    by_breeder = await db.async_list_strains(breeder_id=b_custom["id"])
    assert [s["name"] for s in by_breeder] == ["Hood Candyz"]

    s_upd = await db.async_update_strain(s_custom["id"], {"expected_flower_days": 65})
    assert s_upd is not None and s_upd["expected_flower_days"] == 65

    # Auto-naming when plant name is omitted
    p1 = await db.async_create_plant(
        {"name": "", "strain": "Northern Lights", "breeder": "Sensi Seeds"}
    )
    p2 = await db.async_create_plant({"strain": "Northern Lights"})
    assert p1["name"] == "Northern Lights #1"
    assert p2["name"] == "Northern Lights #2"

    # Creating a plant with a brand-new custom strain/breeder adds both to the catalogue
    p3 = await db.async_create_plant(
        {
            "strain": "Custom Garage Cut",
            "breeder": "Backyard Breeder",
            "expected_flower_days": 58,
        }
    )
    assert p3["name"] == "Custom Garage Cut #1"
    assert "Backyard Breeder" in {b["name"] for b in await db.async_list_breeders()}
    assert "Custom Garage Cut" in {s["name"] for s in await db.async_list_strains()}

    assert await db.async_delete_strain(s_custom["id"]) is True


@pytest.mark.asyncio
async def test_catalogue_migration_imports_existing_user_strains_and_breeders(
    tmp_path: Path,
) -> None:
    """Upgrading from a pre-v14 DB imports existing plant/seedbank strains & breeders."""
    db_path = tmp_path / "upgrade_cat.db"
    db = IGroDatabase(db_path)
    await db.async_initialize()

    # Simulate an existing pre-catalogue DB with custom entries and no catalogue_seeded flag
    with sqlite3.connect(str(db_path)) as conn:
        conn.execute("DELETE FROM meta WHERE key = 'catalogue_seeded'")
        conn.execute("DELETE FROM strains")
        conn.execute("DELETE FROM breeders")
        conn.execute(
            """
            INSERT INTO plants (
                id, name, strain, breeder, plant_type, medium, stage,
                started_at, stage_started_at, expected_flower_days, created_at, updated_at
            ) VALUES (
                'p_old', 'GDP Keeper', 'Granddaddy Purple', 'Ken Estes', 'photoperiod',
                'soil', 'flowering', '2026-01-01', '2026-02-01', 62, '2026-01-01', '2026-01-01'
            )
            """
        )

    await db.async_initialize()
    breeders = {b["name"] for b in await db.async_list_breeders()}
    strains = {s["name"]: s for s in await db.async_list_strains()}
    assert "Ken Estes" in breeders
    assert "Granddaddy Purple" in strains
    assert strains["Granddaddy Purple"]["expected_flower_days"] == 62


@pytest.mark.asyncio
async def test_batch_plant_creation_sequential_numbering_and_stage_history(
    tmp_path: Path,
) -> None:
    """Batch creation inserts 1..100 plants atomically with sequential names and stage history (Issue #38)."""
    assert compute_batch_plant_names("Northern Lights", 3) == [
        "Northern Lights #1",
        "Northern Lights #2",
        "Northern Lights #3",
    ]
    assert compute_batch_plant_names(
        "Northern Lights", 2, existing_names=["Northern Lights #1", "Northern Lights #2"]
    ) == ["Northern Lights #3", "Northern Lights #4"]
    assert compute_batch_plant_names("Northern Lights", 2, start_index=10) == [
        "Northern Lights #10",
        "Northern Lights #11",
    ]

    db = IGroDatabase(tmp_path / "batch_plants.db")
    await db.async_initialize()
    env = await db.async_create_environment({"name": "SOG Tent"})

    # Create 20 Northern Lights plants in one atomic batch with name omitted
    batch1 = await db.async_create_plants_batch(
        {
            "strain": "Northern Lights",
            "breeder": "Sensi Seeds",
            "environment_id": env["id"],
            "medium": "coco",
            "stage": "vegetative",
            "expected_flower_days": 56,
        },
        quantity=20,
    )
    assert len(batch1) == 20
    assert batch1[0]["name"] == "Northern Lights #1"
    assert batch1[-1]["name"] == "Northern Lights #20"
    assert all(p["environment_id"] == env["id"] for p in batch1)
    assert all(p["stage"] == "vegetative" for p in batch1)
    assert all(p["medium"] == "coco" for p in batch1)

    # Creating 3 more auto-continues from #21..#23
    batch2 = await db.async_create_plants_batch(
        {"strain": "Northern Lights", "environment_id": env["id"]},
        quantity=3,
    )
    assert [p["name"] for p in batch2] == [
        "Northern Lights #21",
        "Northern Lights #22",
        "Northern Lights #23",
    ]

    # Custom start_index override
    batch3 = await db.async_create_plants_batch(
        {"name": "Pheno Hunt", "strain": "OG Kush"},
        quantity=2,
        start_index=101,
    )
    assert [p["name"] for p in batch3] == ["Pheno Hunt #101", "Pheno Hunt #102"]

    snap = await db.async_get_snapshot()
    assert len(snap["plants"]) == 25
    assert len(snap["stage_history"]) == 25
