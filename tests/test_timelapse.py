"""Unit tests for Timelapse Video/GIF Generator & Daily Auto-Snapshots (Issue #3)."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any

import pytest

from custom_components.igro import timelapse as tl_mod
from custom_components.igro.database import SCHEMA_VERSION, IGroDatabase
from custom_components.igro.timelapse import (
    build_frame_overlay_text,
    build_timelapse_sync,
    detect_timelapse_capabilities,
    evaluate_auto_snapshot_due,
    filter_timelapse_photos,
)


def test_filter_photos_and_overlay_text() -> None:
    """Photos filter chronologically by stage/date and build Day/Stage/Date/VPD overlays."""
    plant = {
        "id": "p1",
        "name": "Northern Lights #1",
        "started_at": "2026-05-01T00:00:00+00:00",
    }
    photos = [
        {
            "id": "ph3",
            "stage": "flowering",
            "taken_at": "2026-06-10T12:00:00+00:00",
            "vpd_kpa": 1.35,
        },
        {
            "id": "ph1",
            "stage": "vegetative",
            "taken_at": "2026-05-10T12:00:00+00:00",
            "vpd_kpa": None,
        },
        {
            "id": "ph2",
            "stage": "vegetative",
            "taken_at": "2026-05-20T12:00:00+00:00",
            "vpd_kpa": None,
        },
    ]
    logs = [
        {"logged_at": "2026-05-10T10:00:00+00:00", "vpd_kpa": 1.05},
        {"logged_at": "2026-05-01T10:00:00+00:00", "vpd_kpa": 0.65},
    ]

    ordered = filter_timelapse_photos(photos)
    assert [p["id"] for p in ordered] == ["ph1", "ph2", "ph3"]

    veg_only = filter_timelapse_photos(photos, stage="vegetative")
    assert [p["id"] for p in veg_only] == ["ph1", "ph2"]

    date_bounded = filter_timelapse_photos(
        photos, start_date="2026-05-15", end_date="2026-06-10"
    )
    assert [p["id"] for p in date_bounded] == ["ph2", "ph3"]

    # ph1 inherits nearest VPD within 24h from logs (1.05 kPa); Day 10 from May 1 -> May 10
    ov1 = build_frame_overlay_text(ordered[0], plant=plant, logs=logs)
    assert "Northern Lights #1" in ov1
    assert "Day 10" in ov1
    assert "Vegetative" in ov1
    assert "2026-05-10" in ov1
    assert "VPD 1.05 kPa" in ov1

    # ph2 has no nearby log within 24h -> omits VPD cleanly
    ov2 = build_frame_overlay_text(ordered[1], plant=plant, logs=logs)
    assert "Day 20" in ov2
    assert "VPD" not in ov2

    # ph3 uses its own stored VPD (1.35 kPa)
    ov3 = build_frame_overlay_text(ordered[2], plant=plant, logs=logs)
    assert "Flowering" in ov3
    assert "VPD 1.35 kPa" in ov3


def test_auto_snapshot_scheduler_evaluation() -> None:
    """Daily auto-snapshot scheduler respects enable flag, camera, lights-on, and offsets."""
    base_env: dict[str, Any] = {
        "auto_snapshot_enabled": True,
        "auto_snapshot_mode": "lights_on_offset",
        "auto_snapshot_offset_min": 30,
        "auto_snapshot_time": "12:00",
        "auto_snapshot_only_lights_on": True,
        "light_on_time": "06:00",
        "light_schedule": "18/6",
        "last_auto_snapshot_date": None,
    }

    # Disabled
    res_off = evaluate_auto_snapshot_due(
        {**base_env, "auto_snapshot_enabled": False},
        datetime(2026, 6, 1, 8, 0),
        has_camera=True,
    )
    assert res_off["due"] is False
    assert res_off["reason"] == "disabled"

    # No camera
    res_nocam = evaluate_auto_snapshot_due(
        base_env, datetime(2026, 6, 1, 8, 0), has_camera=False
    )
    assert res_nocam["due"] is False
    assert res_nocam["reason"] == "no_camera"

    # Before 06:30 target
    res_early = evaluate_auto_snapshot_due(
        base_env, datetime(2026, 6, 1, 6, 15), light_state="on", has_camera=True
    )
    assert res_early["due"] is False
    assert res_early["reason"] == "before_target_time"
    assert res_early["target_time"] == "06:30"

    # Lights off blocks capture
    res_dark = evaluate_auto_snapshot_due(
        base_env, datetime(2026, 6, 1, 6, 45), light_state="off", has_camera=True
    )
    assert res_dark["due"] is False
    assert res_dark["reason"] == "lights_off"

    # Lights on at 06:35 -> due!
    res_due = evaluate_auto_snapshot_due(
        base_env, datetime(2026, 6, 1, 6, 35), light_state="on", has_camera=True
    )
    assert res_due["due"] is True
    assert res_due["target_time"] == "06:30"

    # Already captured today -> not due
    res_done = evaluate_auto_snapshot_due(
        {**base_env, "last_auto_snapshot_date": "2026-06-01"},
        datetime(2026, 6, 1, 10, 0),
        light_state="on",
        has_camera=True,
    )
    assert res_done["due"] is False
    assert res_done["reason"] == "already_captured_today"

    # Midnight-crossing offset (23:45 + 30m = 00:15)
    overnight = {**base_env, "light_on_time": "23:45", "auto_snapshot_offset_min": 30}
    res_night = evaluate_auto_snapshot_due(
        overnight, datetime(2026, 6, 2, 0, 20), light_state="on", has_camera=True
    )
    assert res_night["due"] is True
    assert res_night["target_time"] == "00:15"

    # Plant-level fixed-time mode
    plant_cfg = {
        "auto_snapshot_enabled": True,
        "auto_snapshot_time": "12:00",
        "auto_snapshot_only_lights_on": True,
        "last_auto_snapshot_date": None,
    }
    res_plant = evaluate_auto_snapshot_due(
        plant_cfg,
        datetime(2026, 6, 1, 12, 5),
        light_state="on",
        has_camera=True,
        is_environment=False,
    )
    assert res_plant["due"] is True
    assert res_plant["target_time"] == "12:00"


def test_build_timelapse_gif_and_graceful_encoder_handling(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """GIF timelapse builds cleanly with Pillow overlays and reports missing encoders gracefully."""
    caps = detect_timelapse_capabilities()
    assert isinstance(caps["supported_formats"], list)

    if caps["pillow_available"]:
        from PIL import Image

        # Generate 3 synthetic frames with mixed aspect ratios
        photos: list[dict[str, Any]] = []
        specs = [
            ("f1.jpg", (400, 300), (40, 120, 60), "2026-05-05T12:00:00+00:00", "vegetative", 1.0),
            ("f2.jpg", (300, 400), (60, 150, 70), "2026-05-15T12:00:00+00:00", "vegetative", 1.1),
            ("f3.png", (420, 300), (110, 70, 140), "2026-05-28T12:00:00+00:00", "flowering", 1.35),
        ]
        for idx, (fname, size, color, taken, stage, vpd) in enumerate(specs, start=1):
            img = Image.new("RGB", size, color)
            img.save(tmp_path / fname)
            photos.append(
                {
                    "id": f"ph{idx}",
                    "filename": fname,
                    "taken_at": taken,
                    "stage": stage,
                    "vpd_kpa": vpd,
                }
            )

        plant = {
            "id": "p1",
            "name": "Gelato #33",
            "started_at": "2026-05-01T00:00:00+00:00",
        }
        built = build_timelapse_sync(
            tmp_path,
            photos,
            output_format="gif",
            fps=5.0,
            max_width=320,
            show_overlay=True,
            plant=plant,
        )
        assert built["output_format"] == "gif"
        assert built["mime_type"] == "image/gif"
        assert built["frame_count"] == 3
        assert built["width"] % 2 == 0
        assert built["height"] % 2 == 0
        assert built["file_size_bytes"] > 0

        out_file = tmp_path / "timelapses" / built["filename"]
        assert out_file.is_file()
        with Image.open(out_file) as gif_img:
            assert getattr(gif_img, "n_frames", 1) == 3

        # End-to-end animated WebP build when Pillow WebP or ffmpeg is available
        if "webp" in caps["supported_formats"]:
            built_webp = build_timelapse_sync(
                tmp_path,
                photos,
                output_format="webp",
                fps=4.0,
                max_width=320,
                show_overlay=True,
                plant=plant,
            )
            assert built_webp["output_format"] == "webp"
            assert built_webp["mime_type"] == "image/webp"
            assert built_webp["file_size_bytes"] > 0
            assert (tmp_path / "timelapses" / built_webp["filename"]).is_file()

        # End-to-end FFmpeg MP4 build when ffmpeg is available on the runner
        if caps["ffmpeg_available"]:
            built_mp4 = build_timelapse_sync(
                tmp_path,
                photos,
                output_format="mp4",
                fps=4.0,
                max_width=320,
                show_overlay=True,
                plant=plant,
            )
            assert built_mp4["output_format"] == "mp4"
            assert built_mp4["mime_type"] == "video/mp4"
            assert built_mp4["frame_count"] == 3
            assert built_mp4["file_size_bytes"] > 0
            assert (tmp_path / "timelapses" / built_mp4["filename"]).is_file()

        # Fewer than 2 photos raises ValueError
        with pytest.raises(ValueError, match="At least 2"):
            build_timelapse_sync(tmp_path, [photos[0]], output_format="gif")

    # Graceful error when ffmpeg is unavailable and MP4 is requested
    monkeypatch.setattr(
        tl_mod,
        "detect_timelapse_capabilities",
        lambda: {
            "pillow_available": True,
            "pillow_version": "10.0",
            "webp_available": True,
            "ffmpeg_available": False,
            "ffmpeg_path": None,
            "overlay_available": True,
            "supported_formats": ["gif", "webp"],
            "recommended_format": "webp",
        },
    )
    with pytest.raises(RuntimeError, match="ffmpeg"):
        build_timelapse_sync(tmp_path, [], output_format="mp4")

    # Graceful error when neither Pillow nor ffmpeg is available
    monkeypatch.setattr(
        tl_mod,
        "detect_timelapse_capabilities",
        lambda: {
            "pillow_available": False,
            "pillow_version": None,
            "webp_available": False,
            "ffmpeg_available": False,
            "ffmpeg_path": None,
            "overlay_available": False,
            "supported_formats": [],
            "recommended_format": None,
        },
    )
    with pytest.raises(RuntimeError, match="No timelapse encoder"):
        build_timelapse_sync(tmp_path, [], output_format="auto")


@pytest.mark.asyncio
async def test_database_timelapses_and_auto_snapshot_persistence(tmp_path: Path) -> None:
    """Schema v13 persists auto-snapshot config, photo VPD metadata, and timelapse records."""
    assert SCHEMA_VERSION >= 13
    db = IGroDatabase(tmp_path / "timelapse.db")
    await db.async_initialize()

    env = await db.async_create_environment(
        {
            "name": "Veg Tent",
            "camera_entity_id": "camera.veg_cam",
            "auto_snapshot_enabled": True,
            "auto_snapshot_mode": "lights_on_offset",
            "auto_snapshot_offset_min": 45,
            "auto_snapshot_only_lights_on": True,
        }
    )
    assert env["auto_snapshot_enabled"] == 1
    assert env["auto_snapshot_mode"] == "lights_on_offset"
    assert env["auto_snapshot_offset_min"] == 45

    plant = await db.async_create_plant(
        {
            "name": "Blue Dream",
            "environment_id": env["id"],
            "auto_snapshot_enabled": True,
            "auto_snapshot_time": "11:30",
        }
    )
    assert plant["auto_snapshot_enabled"] == 1
    assert plant["auto_snapshot_time"] == "11:30"

    await db.async_mark_auto_snapshot_date("environment", env["id"], "2026-06-01")
    await db.async_mark_auto_snapshot_date("plant", plant["id"], "2026-06-01")

    env_reloaded = await db.async_get_environment(env["id"])
    plant_reloaded = await db.async_get_plant(plant["id"])
    assert env_reloaded is not None
    assert env_reloaded["last_auto_snapshot_date"] == "2026-06-01"
    assert plant_reloaded is not None
    assert plant_reloaded["last_auto_snapshot_date"] == "2026-06-01"

    photo = await db.async_create_photo(
        {
            "plant_id": plant["id"],
            "filename": "snap1.jpg",
            "mime_type": "image/jpeg",
            "temp_c": 25.4,
            "humidity": 61.0,
            "vpd_kpa": 1.12,
            "source": "auto_camera",
        }
    )
    assert photo["vpd_kpa"] == 1.12
    assert photo["temp_c"] == 25.4

    tl = await db.async_create_timelapse(
        {
            "plant_id": plant["id"],
            "environment_id": env["id"],
            "title": "Blue Dream Full Grow",
            "filename": "timelapse_abc123.gif",
            "mime_type": "image/gif",
            "output_format": "gif",
            "frame_count": 42,
            "fps": 6.0,
            "width": 720,
            "height": 540,
            "file_size_bytes": 123456,
            "stage_filter": "flowering",
            "show_overlay": True,
        }
    )
    assert tl["id"]
    assert tl["access_token"]
    assert tl["frame_count"] == 42
    assert tl["show_overlay"] is True

    fetched = await db.async_get_timelapse(tl["id"])
    assert fetched is not None
    assert fetched["title"] == "Blue Dream Full Grow"

    listed = await db.async_list_timelapses(plant_id=plant["id"])
    assert len(listed) == 1
    assert listed[0]["id"] == tl["id"]

    snap = await db.async_get_snapshot()
    assert len(snap["timelapses"]) == 1

    deleted_fn = await db.async_delete_timelapse(tl["id"])
    assert deleted_fn == "timelapse_abc123.gif"
    assert await db.async_get_timelapse(tl["id"]) is None
