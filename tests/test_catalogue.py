"""Unit tests for Strain & Breeder Catalogue and Auto Plant Naming (Issue #40)."""

from __future__ import annotations

from pathlib import Path
import sqlite3

import pytest

from custom_components.igro.calculations import compute_next_plant_name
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
