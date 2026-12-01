"""Unit tests for Seedbank / Genetics Vault & Clone Lineage Tree (Issue #13)."""

from __future__ import annotations

from pathlib import Path

import pytest

from custom_components.igro.calculations import (
    build_clone_lineage_trees,
    compute_clone_stats,
    compute_germination_rate_pct,
)
from custom_components.igro.database import IGroDatabase


def test_germination_rate_and_clone_stats() -> None:
    """Germination rate and clone rooting strike rate handle edge cases cleanly."""
    assert compute_germination_rate_pct(0, 0) is None
    assert compute_germination_rate_pct(None, None) is None
    assert compute_germination_rate_pct(10, 8) == 80.0
    assert compute_germination_rate_pct(4, 6) == 100.0  # clamped to attempted

    plants = [
        {"id": "mom", "name": "Mom", "is_mother": 1},
        {
            "id": "c1",
            "name": "Cut 1",
            "mother_plant_id": "mom",
            "clone_rooted": 1,
            "rooting_days": 8,
        },
        {
            "id": "c2",
            "name": "Cut 2",
            "mother_plant_id": "mom",
            "clone_rooted": 1,
            "rooting_days": 12,
        },
        {
            "id": "c3",
            "name": "Cut 3",
            "mother_plant_id": "mom",
            "clone_rooted": 0,
            "rooting_days": None,
        },
        {
            "id": "c4",
            "name": "Cut 4 (in dome)",
            "mother_plant_id": "mom",
            "clone_rooted": None,
            "rooting_days": None,
        },
    ]
    stats = compute_clone_stats("mom", plants)
    assert stats["clone_count"] == 4
    # 2 rooted out of 3 evaluated (in-dome excluded from denominator)
    assert stats["clone_strike_rate_pct"] == 66.7
    assert stats["avg_rooting_days"] == 10.0

    empty_stats = compute_clone_stats("missing", plants)
    assert empty_stats["clone_count"] == 0
    assert empty_stats["clone_strike_rate_pct"] is None
    assert empty_stats["avg_rooting_days"] is None


@pytest.mark.asyncio
async def test_seedbank_crud_and_pop_seeds(tmp_path: Path) -> None:
    """Seed packs support CRUD, stock decrement, germination stats, and spawning plants."""
    db = IGroDatabase(tmp_path / "seedbank.db")
    await db.async_initialize()

    env = await db.async_create_environment({"name": "Veg Tent", "env_type": "tent"})
    pack = await db.async_create_seed_batch(
        {
            "name": "Blueberry Muffin",
            "breeder": "Humboldt Seed Co.",
            "seed_type": "feminized",
            "generation": "F4",
            "pack_size": 10,
            "seed_count": 10,
            "expected_flower_days": 50,
            "storage_location": "Fridge Drawer A",
            "lineage_summary": "Purple Panty Dropper x Razzle Berry",
        }
    )
    assert pack["pack_size"] == 10
    assert pack["seed_count"] == 10

    updated = await db.async_update_seed_batch(
        pack["id"], {"storage_location": "Mini Fridge Top Shelf", "notes": "Fast finisher"}
    )
    assert updated is not None
    assert updated["storage_location"] == "Mini Fridge Top Shelf"

    pop_res = await db.async_pop_seeds(
        pack["id"],
        {
            "seeds_popped": 4,
            "sprouted_count": 3,
            "name_prefix": "BBM",
            "environment_id": env["id"],
            "medium": "coco",
            "started_at": "2026-04-01",
        },
    )
    assert pop_res is not None
    sb = pop_res["seed_batch"]
    assert sb["seed_count"] == 6
    assert sb["germinated_attempted"] == 4
    assert sb["germinated_succeeded"] == 3
    assert (
        compute_germination_rate_pct(
            sb["germinated_attempted"], sb["germinated_succeeded"]
        )
        == 75.0
    )

    spawned = pop_res["plants"]
    assert len(spawned) == 3
    assert [p["name"] for p in spawned] == ["BBM #1", "BBM #2", "BBM #3"]
    for p in spawned:
        assert p["seed_batch_id"] == pack["id"]
        assert p["strain"] == "Blueberry Muffin"
        assert p["breeder"] == "Humboldt Seed Co."
        assert p["expected_flower_days"] == 50
        assert p["environment_id"] == env["id"]

    # Autoflower seed type spawns autoflower plant_type
    auto_pack = await db.async_create_seed_batch(
        {"name": "Mephisto's Wedding", "seed_type": "autoflower", "seed_count": 5}
    )
    auto_pop = await db.async_pop_seeds(
        auto_pack["id"], {"seeds_popped": 1, "sprouted_count": 1}
    )
    assert auto_pop is not None
    assert auto_pop["plants"][0]["plant_type"] == "autoflower"
    assert auto_pop["seed_batch"]["seed_count"] == 4


@pytest.mark.asyncio
async def test_take_clones_multigeneration_and_lineage_trees(tmp_path: Path) -> None:
    """Taking G1 & G2 clones flags mothers, tracks rooting stats, and builds lineage trees."""
    db = IGroDatabase(tmp_path / "clones.db")
    await db.async_initialize()

    pack = await db.async_create_seed_batch(
        {"name": "GMO Cookies", "breeder": "Mamiko", "seed_count": 6, "pack_size": 6}
    )
    pop = await db.async_pop_seeds(
        pack["id"], {"seeds_popped": 1, "sprouted_count": 1, "name_prefix": "GMO Keeper"}
    )
    assert pop is not None
    seed_mom = pop["plants"][0]

    # Take 2 G1 cuts from seed plant
    g1_res = await db.async_take_clones(
        seed_mom["id"],
        {
            "count": 2,
            "name_prefix": "GMO G1",
            "medium": "rockwool",
            "cut_date": "2026-04-10",
            "rooting_days": 9,
            "clone_rooted": True,
        },
    )
    assert g1_res is not None
    assert g1_res["mother"]["is_mother"] == 1
    assert len(g1_res["clones"]) == 2
    g1_a, g1_b = g1_res["clones"]
    assert g1_a["clone_generation"] == 1
    assert g1_a["mother_plant_id"] == seed_mom["id"]
    assert g1_a["seed_batch_id"] == pack["id"]
    assert g1_a["plant_type"] == "clone"
    assert g1_a["clone_rooted"] == 1
    assert g1_a["rooting_days"] == 9

    # Mark second G1 cut as failed
    updated_b = await db.async_update_plant(
        g1_b["id"], {"clone_rooted": False, "rooting_days": None}
    )
    assert updated_b is not None
    assert updated_b["clone_rooted"] == 0

    # Take 1 G2 cut from rooted G1 cut
    g2_res = await db.async_take_clones(
        g1_a["id"],
        {"count": 1, "name_prefix": "GMO G2", "cut_date": "2026-05-01"},
    )
    assert g2_res is not None
    assert g2_res["mother"]["is_mother"] == 1
    g2_cut = g2_res["clones"][0]
    assert g2_cut["clone_generation"] == 2
    assert g2_cut["mother_plant_id"] == g1_a["id"]
    assert g2_cut["clone_rooted"] is None  # still rooting in dome

    # Also create a standalone mother (no seed pack)
    standalone_mom = await db.async_create_plant(
        {"name": "Forum Cut", "strain": "GSC", "is_mother": True}
    )

    snap = await db.async_get_snapshot()
    all_batches = snap["seed_batches"]
    all_plants = snap["plants"]
    trees = build_clone_lineage_trees(all_batches, all_plants)
    assert len(trees) == 2

    seed_tree = next(t for t in trees if t["node_type"] == "seed_batch")
    assert seed_tree["id"] == pack["id"]
    assert len(seed_tree["children"]) == 1
    mom_node = seed_tree["children"][0]
    assert mom_node["id"] == seed_mom["id"]
    assert mom_node["clone_count"] == 2
    assert mom_node["clone_strike_rate_pct"] == 50.0
    assert mom_node["avg_rooting_days"] == 9.0
    assert len(mom_node["children"]) == 2
    g1_node = next(c for c in mom_node["children"] if c["id"] == g1_a["id"])
    assert len(g1_node["children"]) == 1
    assert g1_node["children"][0]["id"] == g2_cut["id"]
    assert g1_node["children"][0]["clone_generation"] == 2

    mom_only_tree = next(t for t in trees if t["id"] == standalone_mom["id"])
    assert mom_only_tree["node_type"] == "plant"
    assert mom_only_tree["is_mother"] is True

    # Cycle guard: artificially cyclic mother_plant_id must not recurse infinitely
    cyclic_plants = [
        {"id": "p1", "name": "Cycle A", "is_mother": 1, "mother_plant_id": "p2"},
        {"id": "p2", "name": "Cycle B", "is_mother": 1, "mother_plant_id": "p1"},
    ]
    cyclic_trees = build_clone_lineage_trees([], cyclic_plants)
    assert isinstance(cyclic_trees, list)
