"""Timelapse video/GIF generator and daily camera snapshot scheduler for iGro (Issue #3).

Gracefully detects optional encoder capabilities (Pillow and ffmpeg) at runtime so
iGro requires zero extra pip packages beyond Home Assistant's standard runtime.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
import logging
from pathlib import Path
import shutil
import subprocess
import tempfile
from typing import Any
import uuid

from .calculations import format_hhmm, parse_hhmm, parse_iso_datetime
from .const import (
    DEFAULT_TIMELAPSE_FPS,
    DEFAULT_TIMELAPSE_MAX_WIDTH,
    STAGE_LABELS,
    TIMELAPSE_FORMATS,
    TIMELAPSE_SUBDIR,
)

_LOGGER = logging.getLogger(__name__)

_MIME_BY_FORMAT: dict[str, str] = {
    "gif": "image/gif",
    "webp": "image/webp",
    "mp4": "video/mp4",
}

_OVERLAY_BG_RGBA = (15, 23, 42, 196)
_OVERLAY_ACCENT_RGBA = (34, 197, 94, 240)
_OVERLAY_TEXT_RGBA = (248, 250, 252, 255)
_CANVAS_BG_RGB = (15, 23, 42)


def detect_timelapse_capabilities() -> dict[str, Any]:
    """Detect available Pillow and ffmpeg encoders without raising ImportError."""
    pillow_available = False
    webp_available = False
    pillow_version: str | None = None

    try:
        import PIL
        from PIL import Image, features  # noqa: F401

        pillow_available = True
        pillow_version = getattr(PIL, "__version__", None)
        try:
            webp_available = bool(
                features.check("webp_anim") or features.check("webp")
            )
        except Exception:  # noqa: BLE001
            webp_available = False
    except ImportError:
        pillow_available = False

    ffmpeg_path = shutil.which("ffmpeg")
    ffmpeg_available = bool(ffmpeg_path)

    supported_formats: list[str] = []
    if pillow_available or ffmpeg_available:
        supported_formats.append("gif")
    if (pillow_available and webp_available) or ffmpeg_available:
        supported_formats.append("webp")
    if ffmpeg_available:
        supported_formats.append("mp4")

    recommended_format: str | None = None
    if "mp4" in supported_formats:
        recommended_format = "mp4"
    elif "webp" in supported_formats:
        recommended_format = "webp"
    elif "gif" in supported_formats:
        recommended_format = "gif"

    return {
        "pillow_available": pillow_available,
        "pillow_version": pillow_version,
        "webp_available": webp_available,
        "ffmpeg_available": ffmpeg_available,
        "ffmpeg_path": ffmpeg_path,
        "overlay_available": pillow_available,
        "supported_formats": supported_formats,
        "recommended_format": recommended_format,
    }


def evaluate_auto_snapshot_due(
    config: dict[str, Any],
    now_local: datetime,
    *,
    light_eval: dict[str, Any] | None = None,
    light_state: str | None = None,
    has_camera: bool = False,
    is_environment: bool = True,
) -> dict[str, Any]:
    """Determine if an environment or plant is due for its daily camera snapshot."""
    today_str = now_local.date().isoformat()
    enabled = bool(config.get("auto_snapshot_enabled"))

    mode = (
        (config.get("auto_snapshot_mode") or "lights_on_offset").strip()
        if is_environment
        else "fixed_time"
    )
    if (
        is_environment
        and mode == "lights_on_offset"
        and config.get("light_on_time")
        and (config.get("light_schedule") or "").strip() != "0/24"
    ):
        on_h, on_m = parse_hhmm(config.get("light_on_time"), (6, 0))
        offset_min = max(0, min(720, int(config.get("auto_snapshot_offset_min") or 30)))
        target_min = (on_h * 60 + on_m + offset_min) % 1440
    else:
        t_h, t_m = parse_hhmm(config.get("auto_snapshot_time"), (12, 0))
        target_min = t_h * 60 + t_m

    target_time_str = format_hhmm(target_min // 60, target_min % 60)

    if not enabled:
        return {
            "due": False,
            "reason": "disabled",
            "target_time": target_time_str,
            "today_date": today_str,
        }
    if not has_camera:
        return {
            "due": False,
            "reason": "no_camera",
            "target_time": target_time_str,
            "today_date": today_str,
        }
    if config.get("last_auto_snapshot_date") == today_str:
        return {
            "due": False,
            "reason": "already_captured_today",
            "target_time": target_time_str,
            "today_date": today_str,
        }

    only_lights_on = (
        bool(config.get("auto_snapshot_only_lights_on"))
        if config.get("auto_snapshot_only_lights_on") is not None
        else True
    )
    if only_lights_on:
        if light_state == "off":
            lights_on = False
        elif light_state == "on":
            lights_on = True
        elif light_eval and light_eval.get("enabled"):
            lights_on = bool(light_eval.get("is_lights_on"))
        else:
            lights_on = True
        if not lights_on:
            return {
                "due": False,
                "reason": "lights_off",
                "target_time": target_time_str,
                "today_date": today_str,
            }

    now_min = now_local.hour * 60 + now_local.minute
    if now_min < target_min:
        return {
            "due": False,
            "reason": "before_target_time",
            "target_time": target_time_str,
            "today_date": today_str,
        }

    return {
        "due": True,
        "reason": "due",
        "target_time": target_time_str,
        "today_date": today_str,
    }


def _parse_date_bound(raw: str | None, *, end_of_day: bool = False) -> datetime | None:
    """Parse an ISO date or datetime bound into a UTC-aware datetime."""
    if not raw or not str(raw).strip():
        return None
    text = str(raw).strip()
    if len(text) == 10 and text[4] == "-" and text[7] == "-":
        dt = parse_iso_datetime(text)
        if dt is None:
            return None
        if end_of_day:
            return dt.replace(hour=23, minute=59, second=59, microsecond=999999)
        return dt.replace(hour=0, minute=0, second=0, microsecond=0)
    return parse_iso_datetime(text)


def filter_timelapse_photos(
    photos: list[dict[str, Any]],
    *,
    stage: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
) -> list[dict[str, Any]]:
    """Filter and chronologically sort photos for timelapse generation."""
    start_dt = _parse_date_bound(start_date, end_of_day=False)
    end_dt = _parse_date_bound(end_date, end_of_day=True)
    stage_norm = stage.strip().lower() if stage and stage.strip() else None

    filtered: list[dict[str, Any]] = []
    for ph in photos:
        if stage_norm and (ph.get("stage") or "").strip().lower() != stage_norm:
            continue
        taken_dt = parse_iso_datetime(ph.get("taken_at") or ph.get("created_at"))
        if start_dt is not None and (taken_dt is None or taken_dt < start_dt):
            continue
        if end_dt is not None and (taken_dt is None or taken_dt > end_dt):
            continue
        filtered.append(ph)

    filtered.sort(
        key=lambda p: (
            parse_iso_datetime(p.get("taken_at") or p.get("created_at"))
            or datetime.min.replace(tzinfo=UTC),
            str(p.get("id") or ""),
        )
    )
    return filtered


def find_nearest_vpd_for_photo(
    photo: dict[str, Any], logs: list[dict[str, Any]] | None = None
) -> float | None:
    """Return photo's stored VPD or fall back to nearest journal log within 24h."""
    if photo.get("vpd_kpa") is not None:
        try:
            return float(photo["vpd_kpa"])
        except (ValueError, TypeError):
            pass
    if not logs:
        return None
    taken_dt = parse_iso_datetime(photo.get("taken_at") or photo.get("created_at"))
    if taken_dt is None:
        return None

    best_vpd: float | None = None
    best_delta = timedelta(hours=24)
    for lg in logs:
        if lg.get("vpd_kpa") is None:
            continue
        lg_dt = parse_iso_datetime(lg.get("logged_at") or lg.get("created_at"))
        if lg_dt is None:
            continue
        delta = abs(lg_dt - taken_dt)
        if delta <= best_delta:
            best_delta = delta
            try:
                best_vpd = float(lg["vpd_kpa"])
            except (ValueError, TypeError):
                continue
    return best_vpd


def build_frame_overlay_text(
    photo: dict[str, Any],
    *,
    plant: dict[str, Any] | None = None,
    environment: dict[str, Any] | None = None,
    logs: list[dict[str, Any]] | None = None,
    frame_index: int = 0,
    total_frames: int = 1,
) -> str:
    """Build a concise human-readable overlay label for a single timelapse frame."""
    parts: list[str] = []
    if plant and plant.get("name"):
        parts.append(str(plant["name"]))
    elif environment and environment.get("name"):
        parts.append(str(environment["name"]))

    taken_dt = parse_iso_datetime(photo.get("taken_at") or photo.get("created_at"))
    if plant and plant.get("started_at") and taken_dt is not None:
        start_dt = parse_iso_datetime(plant.get("started_at"))
        if start_dt is not None:
            day_num = max(1, (taken_dt.date() - start_dt.date()).days + 1)
            parts.append(f"Day {day_num}")

    stage = photo.get("stage")
    if stage:
        parts.append(STAGE_LABELS.get(stage, str(stage).replace("_", " ").title()))

    if taken_dt is not None:
        parts.append(taken_dt.strftime("%Y-%m-%d"))

    vpd = find_nearest_vpd_for_photo(photo, logs)
    if vpd is not None:
        parts.append(f"VPD {vpd:.2f} kPa")

    if not parts:
        parts.append(f"Frame {frame_index + 1}/{max(1, total_frames)}")

    return "  |  ".join(parts)


def _load_overlay_font(font_size: int) -> Any:
    """Load a legible TrueType font if available, falling back to Pillow default."""
    from PIL import ImageFont

    candidates = (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "DejaVuSans-Bold.ttf",
        "DejaVuSans.ttf",
        "arial.ttf",
    )
    for cand in candidates:
        try:
            return ImageFont.truetype(cand, font_size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=font_size)
    except TypeError:
        return ImageFont.load_default()


def _render_frame_pillow(
    image_path: Path,
    canvas_size: tuple[int, int],
    *,
    overlay_text: str | None = None,
) -> Any:
    """Load, EXIF-orient, letterbox-fit, and optionally burn overlay onto one frame."""
    from PIL import Image, ImageDraw, ImageOps

    canvas_w, canvas_h = canvas_size
    resample = (
        getattr(Image, "Resampling", Image).LANCZOS
        if hasattr(Image, "Resampling") or hasattr(Image, "LANCZOS")
        else Image.BICUBIC
    )

    with Image.open(image_path) as raw_img:
        img = ImageOps.exif_transpose(raw_img)
        if img.mode != "RGB":
            img = img.convert("RGB")
        img.thumbnail((canvas_w, canvas_h), resample)
        canvas = Image.new("RGB", (canvas_w, canvas_h), _CANVAS_BG_RGB)
        offset_x = (canvas_w - img.width) // 2
        offset_y = (canvas_h - img.height) // 2
        canvas.paste(img, (offset_x, offset_y))

    if not overlay_text:
        return canvas

    bar_h = max(28, min(52, int(canvas_h * 0.085)))
    font_size = max(12, min(22, int(bar_h * 0.48)))
    font = _load_overlay_font(font_size)

    rgba = canvas.convert("RGBA")
    overlay = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    bar_top = canvas_h - bar_h
    draw.rectangle([(0, bar_top), (canvas_w, canvas_h)], fill=_OVERLAY_BG_RGBA)
    draw.rectangle([(0, bar_top), (5, canvas_h)], fill=_OVERLAY_ACCENT_RGBA)

    text_x = 14
    try:
        bbox = draw.textbbox((0, 0), overlay_text, font=font)
        text_h = bbox[3] - bbox[1]
        text_y = bar_top + max(2, (bar_h - text_h) // 2) - bbox[1]
    except Exception:  # noqa: BLE001
        text_y = bar_top + max(4, (bar_h - font_size) // 2)

    draw.text((text_x, text_y), overlay_text, fill=_OVERLAY_TEXT_RGBA, font=font)
    composited = Image.alpha_composite(rgba, overlay)
    return composited.convert("RGB")


def _encode_mp4_from_png_dir(
    ffmpeg_path: str, frame_dir: Path, output_path: Path, fps: float
) -> None:
    """Encode sequential PNG frames into a browser-compatible H.264/MP4 file."""
    input_pattern = str(frame_dir / "frame_%05d.png")
    fps_str = f"{fps:.3f}".rstrip("0").rstrip(".")

    h264_cmd = [
        ffmpeg_path,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-framerate",
        fps_str,
        "-i",
        input_pattern,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(output_path),
    ]
    proc = subprocess.run(h264_cmd, capture_output=True, text=True, check=False)
    if proc.returncode == 0 and output_path.is_file() and output_path.stat().st_size > 0:
        return

    # Fallback codec if libx264 is unavailable in a minimal ffmpeg build
    mpeg4_cmd = [
        ffmpeg_path,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-framerate",
        fps_str,
        "-i",
        input_pattern,
        "-c:v",
        "mpeg4",
        "-q:v",
        "4",
        "-movflags",
        "+faststart",
        str(output_path),
    ]
    proc2 = subprocess.run(mpeg4_cmd, capture_output=True, text=True, check=False)
    if proc2.returncode != 0 or not output_path.is_file():
        err_msg = (proc2.stderr or proc.stderr or "ffmpeg encoding failed").strip()
        raise RuntimeError(f"FFmpeg MP4 encoding failed: {err_msg}")


def _encode_ffmpeg_only(
    ffmpeg_path: str,
    photo_paths: list[Path],
    output_path: Path,
    output_format: str,
    fps: float,
    max_width: int,
) -> tuple[int, int]:
    """Fallback encoder when ffmpeg is installed without Pillow."""
    even_w = max(240, max_width - (max_width % 2))
    even_h = max(180, int(even_w * 9 / 16))
    even_h = even_h - (even_h % 2)
    frame_duration = 1.0 / max(0.5, fps)

    with tempfile.TemporaryDirectory(prefix="igro_tl_ff_") as tmpdir:
        concat_file = Path(tmpdir) / "frames.txt"
        lines: list[str] = []
        for p in photo_paths:
            escaped = str(p).replace("'", "'\\''")
            lines.append(f"file '{escaped}'")
            lines.append(f"duration {frame_duration:.6f}")
        if photo_paths:
            last_esc = str(photo_paths[-1]).replace("'", "'\\''")
            lines.append(f"file '{last_esc}'")
        concat_file.write_text("\n".join(lines) + "\n", encoding="utf-8")

        vf = (
            f"scale={even_w}:{even_h}:force_original_aspect_ratio=decrease,"
            f"pad={even_w}:{even_h}:(ow-iw)/2:(oh-ih)/2:color=#0f172a"
        )
        cmd = [
            ffmpeg_path,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_file),
            "-vf",
            vf,
        ]
        if output_format == "mp4":
            cmd.extend(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart"])
        elif output_format == "webp":
            cmd.extend(["-loop", "0", "-q:v", "78"])
        else:
            cmd.extend(["-loop", "0"])
        cmd.append(str(output_path))

        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0 or not output_path.is_file():
            err_msg = (proc.stderr or "ffmpeg encoding failed").strip()
            raise RuntimeError(f"FFmpeg {output_format.upper()} encoding failed: {err_msg}")

    return even_w, even_h


def build_timelapse_sync(
    media_dir: Path,
    photos: list[dict[str, Any]],
    *,
    output_format: str = "auto",
    fps: float = DEFAULT_TIMELAPSE_FPS,
    max_width: int = DEFAULT_TIMELAPSE_MAX_WIDTH,
    show_overlay: bool = True,
    plant: dict[str, Any] | None = None,
    environment: dict[str, Any] | None = None,
    logs: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Build a timelapse GIF, animated WebP, or MP4 in a worker thread.

    Raises:
        RuntimeError: When required encoder dependencies (Pillow/ffmpeg) are missing.
        ValueError: When fewer than 2 valid image files are found or format is invalid.
    """
    caps = detect_timelapse_capabilities()
    supported: list[str] = caps["supported_formats"]
    if not supported:
        raise RuntimeError(
            "No timelapse encoder available. Install Pillow (GIF/WebP) or ffmpeg (MP4/GIF/WebP) in your Home Assistant environment."
        )

    req_fmt = (output_format or "auto").strip().lower()
    if req_fmt == "auto":
        resolved_fmt = caps["recommended_format"] or supported[0]
    elif req_fmt in TIMELAPSE_FORMATS:
        if req_fmt not in supported:
            needed = "ffmpeg" if req_fmt == "mp4" else "Pillow or ffmpeg"
            raise RuntimeError(
                f"Output format '{req_fmt.upper()}' requires {needed}, which was not found on this system. Supported formats: {', '.join(f.upper() for f in supported)}."
            )
        resolved_fmt = req_fmt
    else:
        raise ValueError(
            f"Unsupported timelapse format '{output_format}'. Choose from: auto, {', '.join(TIMELAPSE_FORMATS)}."
        )

    clean_fps = round(max(0.5, min(30.0, float(fps or DEFAULT_TIMELAPSE_FPS))), 2)
    clean_max_w = max(240, min(1920, int(max_width or DEFAULT_TIMELAPSE_MAX_WIDTH)))
    clean_max_w = clean_max_w - (clean_max_w % 2)

    media_root = media_dir.resolve()
    valid_entries: list[tuple[dict[str, Any], Path]] = []
    for ph in photos:
        raw_fn = ph.get("filename")
        if not raw_fn:
            continue
        safe_name = Path(str(raw_fn)).name
        candidate = (media_root / safe_name).resolve()
        try:
            candidate.relative_to(media_root)
        except ValueError:
            continue
        if candidate.is_file():
            valid_entries.append((ph, candidate))

    if len(valid_entries) < 2:
        raise ValueError(
            f"At least 2 photo files are required to build a timelapse (found {len(valid_entries)})."
        )

    out_dir = media_root / TIMELAPSE_SUBDIR
    out_dir.mkdir(parents=True, exist_ok=True)
    out_filename = f"timelapse_{uuid.uuid4().hex[:12]}.{resolved_fmt}"
    out_path = out_dir / out_filename

    canvas_w = clean_max_w
    canvas_h = max(180, int(clean_max_w * 9 / 16))
    canvas_h -= canvas_h % 2

    if caps["pillow_available"]:
        from PIL import Image, ImageOps

        # Inspect first valid image to derive natural aspect ratio
        for _, first_path in valid_entries:
            try:
                with Image.open(first_path) as probe_img:
                    oriented = ImageOps.exif_transpose(probe_img)
                    ow, oh = oriented.size
                    if ow > 0 and oh > 0:
                        target_w = min(clean_max_w, ow)
                        target_w = max(240, target_w - (target_w % 2))
                        target_h = int(round(target_w * (oh / ow)))
                        target_h = max(160, min(1920, target_h - (target_h % 2)))
                        canvas_w, canvas_h = target_w, target_h
                        break
            except Exception:  # noqa: BLE001
                continue

        rendered_frames: list[Any] = []
        total_n = len(valid_entries)
        for idx, (ph, img_path) in enumerate(valid_entries):
            overlay_text = (
                build_frame_overlay_text(
                    ph,
                    plant=plant,
                    environment=environment,
                    logs=logs,
                    frame_index=idx,
                    total_frames=total_n,
                )
                if show_overlay
                else None
            )
            try:
                frame = _render_frame_pillow(
                    img_path, (canvas_w, canvas_h), overlay_text=overlay_text
                )
                rendered_frames.append(frame)
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning("Skipping unreadable timelapse frame %s: %s", img_path, err)

        if len(rendered_frames) < 2:
            raise ValueError(
                f"At least 2 readable images are required to build a timelapse (decoded {len(rendered_frames)})."
            )

        frame_ms = max(30, int(round(1000.0 / clean_fps)))
        if resolved_fmt == "gif":
            pal_frames = [
                fr.convert("P", palette=Image.Palette.ADAPTIVE, colors=256)
                for fr in rendered_frames
            ]
            pal_frames[0].save(
                out_path,
                format="GIF",
                save_all=True,
                append_images=pal_frames[1:],
                duration=frame_ms,
                loop=0,
                optimize=True,
            )
        elif resolved_fmt == "webp" and caps["webp_available"]:
            rendered_frames[0].save(
                out_path,
                format="WEBP",
                save_all=True,
                append_images=rendered_frames[1:],
                duration=frame_ms,
                loop=0,
                quality=82,
                method=4,
            )
        elif resolved_fmt == "mp4" or (resolved_fmt == "webp" and caps["ffmpeg_available"]):
            with tempfile.TemporaryDirectory(prefix="igro_tl_frames_") as tmpdir:
                tmp_path = Path(tmpdir)
                for idx, fr in enumerate(rendered_frames, start=1):
                    fr.save(tmp_path / f"frame_{idx:05d}.png", format="PNG")
                if resolved_fmt == "mp4":
                    _encode_mp4_from_png_dir(
                        str(caps["ffmpeg_path"]), tmp_path, out_path, clean_fps
                    )
                else:
                    # FFmpeg animated WebP from rendered PNGs (preserves overlays!)
                    fps_str = f"{clean_fps:.3f}".rstrip("0").rstrip(".")
                    cmd = [
                        str(caps["ffmpeg_path"]),
                        "-y",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-framerate",
                        fps_str,
                        "-i",
                        str(tmp_path / "frame_%05d.png"),
                        "-loop",
                        "0",
                        "-q:v",
                        "78",
                        str(out_path),
                    ]
                    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
                    if proc.returncode != 0 or not out_path.is_file():
                        raise RuntimeError(
                            f"FFmpeg WebP encoding failed: {(proc.stderr or '').strip()}"
                        )
        frame_count = len(rendered_frames)
    else:
        # FFmpeg-only fallback (no Pillow installed)
        canvas_w, canvas_h = _encode_ffmpeg_only(
            str(caps["ffmpeg_path"]),
            [p for _, p in valid_entries],
            out_path,
            resolved_fmt,
            clean_fps,
            clean_max_w,
        )
        frame_count = len(valid_entries)

    file_size = out_path.stat().st_size if out_path.is_file() else 0
    return {
        "filename": out_filename,
        "mime_type": _MIME_BY_FORMAT.get(resolved_fmt, "application/octet-stream"),
        "output_format": resolved_fmt,
        "frame_count": frame_count,
        "fps": clean_fps,
        "width": canvas_w,
        "height": canvas_h,
        "file_size_bytes": file_size,
    }
