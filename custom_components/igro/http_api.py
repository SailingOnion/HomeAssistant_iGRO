"""HTTP views and media helpers for iGro photo journal."""

from __future__ import annotations

import asyncio
import hmac
import logging
import mimetypes
from pathlib import Path
from typing import Any
import uuid

from aiohttp import web
from homeassistant.components.http import HomeAssistantView
from homeassistant.core import HomeAssistant

from .const import (
    ALLOWED_IMAGE_EXTENSIONS,
    DEFAULT_TIMELAPSE_FPS,
    DEFAULT_TIMELAPSE_MAX_WIDTH,
    DOMAIN,
    EVENT_PHOTO_ADDED,
    EVENT_TIMELAPSE_GENERATED,
    MAX_PHOTO_SIZE_BYTES,
    TIMELAPSE_SUBDIR,
)
from .coordinator import (
    IGroCoordinator,
    photo_url,
    timelapse_download_url,
    timelapse_url,
)
from .timelapse import build_timelapse_sync, filter_timelapse_photos

_LOGGER = logging.getLogger(__name__)


def _get_coordinator(hass: HomeAssistant) -> IGroCoordinator | None:
    domain_data = hass.data.get(DOMAIN)
    if not domain_data:
        return None
    return domain_data.get("coordinator")


def _write_bytes_sync(target_path: Path, data: bytes) -> None:
    target_path.parent.mkdir(parents=True, exist_ok=True)
    target_path.write_bytes(data)


def _remove_file_sync(target_path: Path) -> None:
    try:
        if target_path.is_file():
            target_path.unlink()
    except OSError as err:
        _LOGGER.warning("Failed to delete iGro photo file %s: %s", target_path, err)


async def async_remove_photo_file(media_dir: Path, filename: str) -> None:
    """Safely remove a photo file inside media_dir."""
    safe_name = Path(filename).name
    target = (media_dir / safe_name).resolve()
    try:
        target.relative_to(media_dir.resolve())
    except ValueError:
        return
    await asyncio.to_thread(_remove_file_sync, target)


async def async_remove_timelapse_file(media_dir: Path, filename: str) -> None:
    """Safely remove a generated timelapse file inside media_dir/timelapses."""
    safe_name = Path(filename).name
    tl_dir = (media_dir / TIMELAPSE_SUBDIR).resolve()
    target = (tl_dir / safe_name).resolve()
    try:
        target.relative_to(tl_dir)
    except ValueError:
        return
    await asyncio.to_thread(_remove_file_sync, target)


async def async_save_photo_bytes(
    hass: HomeAssistant,
    coordinator: IGroCoordinator,
    data: bytes,
    ext: str,
    mime_type: str,
    *,
    plant_id: str | None = None,
    environment_id: str | None = None,
    log_id: str | None = None,
    stage: str | None = None,
    caption: str | None = None,
    source: str = "upload",
    taken_at: str | None = None,
) -> dict[str, Any]:
    """Persist photo bytes to disk and create a SQLite photo record."""
    if len(data) > MAX_PHOTO_SIZE_BYTES:
        raise ValueError(f"Photo exceeds maximum size of {MAX_PHOTO_SIZE_BYTES // (1024 * 1024)} MB")
    if len(data) == 0:
        raise ValueError("Photo file is empty")

    clean_ext = ext.lower()
    if not clean_ext.startswith("."):
        clean_ext = f".{clean_ext}"
    if clean_ext not in ALLOWED_IMAGE_EXTENSIONS:
        clean_ext = ".jpg"

    filename = f"{uuid.uuid4().hex}{clean_ext}"
    target_path = coordinator.media_dir / filename
    await asyncio.to_thread(_write_bytes_sync, target_path, data)

    # Snapshot current environment climate for future timelapse overlays
    climate_snap: dict[str, Any] = {}
    if not taken_at:
        if plant_id:
            climate_snap = coordinator.get_environment_readings_for_plant(plant_id)
        elif environment_id and coordinator.data:
            env = coordinator.data.get("environments", {}).get(environment_id)
            if env:
                climate_snap = {
                    "temp_c": env.get("temperature_c"),
                    "humidity": env.get("humidity"),
                    "vpd_kpa": env.get("vpd_kpa"),
                }

    record = await coordinator.db.async_create_photo(
        {
            "plant_id": plant_id,
            "environment_id": environment_id,
            "log_id": log_id,
            "stage": stage,
            "filename": filename,
            "mime_type": mime_type or "image/jpeg",
            "caption": caption,
            "source": source,
            "temp_c": climate_snap.get("temp_c"),
            "humidity": climate_snap.get("humidity"),
            "vpd_kpa": climate_snap.get("vpd_kpa"),
            "taken_at": taken_at,
        }
    )
    record["url"] = photo_url(record["id"], record["access_token"])

    hass.bus.async_fire(
        EVENT_PHOTO_ADDED,
        {
            "photo_id": record["id"],
            "plant_id": record.get("plant_id"),
            "environment_id": record.get("environment_id"),
            "stage": record.get("stage"),
            "source": source,
        },
    )
    await coordinator.async_request_refresh()
    return record


async def async_capture_camera_photo(
    hass: HomeAssistant,
    coordinator: IGroCoordinator,
    camera_entity_id: str,
    *,
    plant_id: str | None = None,
    environment_id: str | None = None,
    stage: str | None = None,
    caption: str | None = None,
    source: str = "camera",
) -> dict[str, Any]:
    """Capture a live snapshot from an HA camera entity and save it to iGro."""
    from homeassistant.components import camera

    image = await camera.async_get_image(hass, camera_entity_id)
    content_type = image.content_type or "image/jpeg"
    ext = mimetypes.guess_extension(content_type) or ".jpg"
    if ext == ".jpe":
        ext = ".jpg"

    return await async_save_photo_bytes(
        hass,
        coordinator,
        image.content,
        ext,
        content_type,
        plant_id=plant_id,
        environment_id=environment_id,
        stage=stage,
        caption=caption,
        source=source,
    )


async def async_generate_timelapse(
    hass: HomeAssistant,
    coordinator: IGroCoordinator,
    *,
    plant_id: str | None = None,
    environment_id: str | None = None,
    stage: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    output_format: str = "auto",
    fps: float = DEFAULT_TIMELAPSE_FPS,
    max_width: int = DEFAULT_TIMELAPSE_MAX_WIDTH,
    show_overlay: bool = True,
    include_environment_photos: bool = False,
    title: str | None = None,
) -> dict[str, Any]:
    """Generate a timelapse GIF/WebP/MP4 in the background executor and persist it."""
    if not plant_id and not environment_id:
        raise ValueError("Provide a plant or environment to build a timelapse.")

    data = coordinator.data or {}
    plant = data.get("plants", {}).get(plant_id) if plant_id else None
    if plant_id and plant is None:
        plant = await coordinator.db.async_get_plant(plant_id)
    if plant_id and plant is None:
        raise ValueError(f"Plant '{plant_id}' not found.")

    eff_env_id = environment_id or (plant.get("environment_id") if plant else None)
    env = data.get("environments", {}).get(eff_env_id) if eff_env_id else None
    if eff_env_id and env is None:
        env = await coordinator.db.async_get_environment(eff_env_id)

    photo_pool: dict[str, dict[str, Any]] = {}
    if plant_id:
        for ph in await coordinator.db.async_list_photos(plant_id=plant_id, limit=500):
            photo_pool[ph["id"]] = ph
        if include_environment_photos and eff_env_id:
            for ph in await coordinator.db.async_list_photos(
                environment_id=eff_env_id, limit=500
            ):
                if not ph.get("plant_id"):
                    photo_pool.setdefault(ph["id"], ph)
    elif eff_env_id:
        for ph in await coordinator.db.async_list_photos(
            environment_id=eff_env_id, limit=500
        ):
            photo_pool[ph["id"]] = ph

    filtered = filter_timelapse_photos(
        list(photo_pool.values()),
        stage=stage,
        start_date=start_date,
        end_date=end_date,
    )
    if len(filtered) < 2:
        raise ValueError(
            f"At least 2 matching photos are required to generate a timelapse (found {len(filtered)})."
        )

    logs = (
        await coordinator.db.async_list_logs(
            plant_id=plant_id,
            environment_id=None if plant_id else eff_env_id,
            limit=500,
        )
        if show_overlay
        else []
    )

    built = await asyncio.to_thread(
        build_timelapse_sync,
        coordinator.media_dir,
        filtered,
        output_format=output_format,
        fps=fps,
        max_width=max_width,
        show_overlay=show_overlay,
        plant=plant,
        environment=env,
        logs=logs,
    )

    base_name = (
        plant["name"]
        if plant
        else (env["name"] if env else "Grow")
    )
    stage_suffix = f" ({stage.title()})" if stage else ""
    final_title = (title or f"{base_name}{stage_suffix} Timelapse").strip()

    record = await coordinator.db.async_create_timelapse(
        {
            "plant_id": plant_id,
            "environment_id": eff_env_id,
            "title": final_title,
            "filename": built["filename"],
            "mime_type": built["mime_type"],
            "output_format": built["output_format"],
            "frame_count": built["frame_count"],
            "fps": built["fps"],
            "width": built["width"],
            "height": built["height"],
            "file_size_bytes": built["file_size_bytes"],
            "stage_filter": stage or None,
            "start_date": start_date or None,
            "end_date": end_date or None,
            "show_overlay": show_overlay,
        }
    )
    record["url"] = timelapse_url(record["id"], record["access_token"])
    record["download_url"] = timelapse_download_url(
        record["id"], record["access_token"]
    )
    record["plant_name"] = plant["name"] if plant else None
    record["environment_name"] = env["name"] if env else None

    hass.bus.async_fire(
        EVENT_TIMELAPSE_GENERATED,
        {
            "timelapse_id": record["id"],
            "plant_id": record.get("plant_id"),
            "environment_id": record.get("environment_id"),
            "output_format": record["output_format"],
            "frame_count": record["frame_count"],
            "file_size_bytes": record["file_size_bytes"],
            "url": record["url"],
        },
    )
    await coordinator.async_request_refresh()
    return record


class IGroPhotoUploadView(HomeAssistantView):
    """Authenticated endpoint to upload photos via multipart/form-data."""

    url = f"/api/{DOMAIN}/photos/upload"
    name = f"api:{DOMAIN}:photos:upload"
    requires_auth = True

    async def post(self, request: web.Request) -> web.Response:
        """Handle multipart photo upload."""
        hass: HomeAssistant = request.app["hass"]
        coordinator = _get_coordinator(hass)
        if coordinator is None:
            return web.json_response({"error": "iGro not initialized"}, status=503)

        try:
            reader = await request.multipart()
        except Exception as err:
            return web.json_response({"error": f"Invalid multipart payload: {err}"}, status=400)

        file_bytes: bytes | None = None
        orig_filename = "upload.jpg"
        mime_type = "image/jpeg"
        fields: dict[str, str] = {}

        while True:
            part = await reader.next()
            if part is None:
                break
            if part.name == "file":
                orig_filename = part.filename or "upload.jpg"
                mime_type = part.headers.get("Content-Type", "image/jpeg")
                chunks = bytearray()
                while True:
                    chunk = await part.read_chunk(65536)
                    if not chunk:
                        break
                    chunks.extend(chunk)
                    if len(chunks) > MAX_PHOTO_SIZE_BYTES:
                        return web.json_response(
                            {"error": "File exceeds 15 MB limit"}, status=413
                        )
                file_bytes = bytes(chunks)
            elif part.name:
                fields[part.name] = (await part.text()).strip()

        if file_bytes is None:
            return web.json_response({"error": "Missing 'file' field"}, status=400)

        ext = Path(orig_filename).suffix.lower()
        if not ext or ext not in ALLOWED_IMAGE_EXTENSIONS:
            guessed = mimetypes.guess_extension(mime_type) or ".jpg"
            ext = ".jpg" if guessed == ".jpe" else guessed

        try:
            record = await async_save_photo_bytes(
                hass,
                coordinator,
                file_bytes,
                ext,
                mime_type,
                plant_id=fields.get("plant_id") or None,
                environment_id=fields.get("environment_id") or None,
                log_id=fields.get("log_id") or None,
                stage=fields.get("stage") or None,
                caption=fields.get("caption") or None,
                source="upload",
                taken_at=fields.get("taken_at") or None,
            )
        except ValueError as err:
            return web.json_response({"error": str(err)}, status=400)

        return web.json_response({"photo": record}, status=201)


class IGroPhotoServeView(HomeAssistantView):
    """Serve stored photos via unguessable per-photo token or authenticated session."""

    url = f"/api/{DOMAIN}/photos/{{photo_id}}"
    name = f"api:{DOMAIN}:photos:serve"
    requires_auth = False

    async def get(self, request: web.Request, photo_id: str) -> web.StreamResponse:
        """Serve a stored photo file."""
        hass: HomeAssistant = request.app["hass"]
        coordinator = _get_coordinator(hass)
        if coordinator is None:
            return web.Response(status=503, text="iGro not initialized")

        record = await coordinator.db.async_get_photo(photo_id)
        if record is None:
            return web.Response(status=404, text="Photo not found")

        is_authenticated = bool(request.get("hass_user"))
        provided_token = request.query.get("token", "")
        expected_token = record.get("access_token", "")
        token_valid = bool(
            provided_token
            and expected_token
            and hmac.compare_digest(provided_token, expected_token)
        )

        if not (is_authenticated or token_valid):
            return web.Response(status=401, text="Unauthorized")

        safe_name = Path(record["filename"]).name
        file_path = (coordinator.media_dir / safe_name).resolve()
        try:
            file_path.relative_to(coordinator.media_dir.resolve())
        except ValueError:
            return web.Response(status=403, text="Forbidden")

        if not file_path.is_file():
            return web.Response(status=404, text="Photo file missing")

        return web.FileResponse(
            path=file_path,
            headers={
                "Content-Type": record.get("mime_type") or "image/jpeg",
                "Cache-Control": "private, max-age=3600",
            },
        )


class IGroTimelapseServeView(HomeAssistantView):
    """Serve generated timelapse GIF/WebP/MP4 files via token or HA session."""

    url = f"/api/{DOMAIN}/timelapses/{{timelapse_id}}"
    name = f"api:{DOMAIN}:timelapses:serve"
    requires_auth = False

    async def get(self, request: web.Request, timelapse_id: str) -> web.StreamResponse:
        """Serve a generated timelapse file inline or as an attachment download."""
        hass: HomeAssistant = request.app["hass"]
        coordinator = _get_coordinator(hass)
        if coordinator is None:
            return web.Response(status=503, text="iGro not initialized")

        record = await coordinator.db.async_get_timelapse(timelapse_id)
        if record is None:
            return web.Response(status=404, text="Timelapse not found")

        is_authenticated = bool(request.get("hass_user"))
        provided_token = request.query.get("token", "")
        expected_token = record.get("access_token", "")
        token_valid = bool(
            provided_token
            and expected_token
            and hmac.compare_digest(provided_token, expected_token)
        )

        if not (is_authenticated or token_valid):
            return web.Response(status=401, text="Unauthorized")

        safe_name = Path(record["filename"]).name
        tl_dir = (coordinator.media_dir / TIMELAPSE_SUBDIR).resolve()
        file_path = (tl_dir / safe_name).resolve()
        try:
            file_path.relative_to(tl_dir)
        except ValueError:
            return web.Response(status=403, text="Forbidden")

        if not file_path.is_file():
            return web.Response(status=404, text="Timelapse file missing")

        headers = {
            "Content-Type": record.get("mime_type") or "image/gif",
            "Cache-Control": "private, max-age=3600",
        }
        if request.query.get("download") in ("1", "true", "yes"):
            slug = "".join(
                ch if ch.isalnum() or ch in ("-", "_") else "_"
                for ch in (record.get("title") or "igro_timelapse")
            ).strip("_") or "igro_timelapse"
            ext = record.get("output_format") or "gif"
            headers["Content-Disposition"] = f'attachment; filename="{slug}.{ext}"'

        return web.FileResponse(path=file_path, headers=headers)
