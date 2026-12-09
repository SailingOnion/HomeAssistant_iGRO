# Photo Journal, Daily Auto-Snapshots & Timelapse Generator

iGro lets you build a visual grow diary from phone uploads or Home Assistant cameras, automate daily lights-on snapshots with zero YAML, and export animated GIF, WebP, or MP4 timelapses directly inside Home Assistant.

---

## 1. Capturing & Uploading Photos

### Manual Upload & One-Click Camera Snap
- From **📷 Gallery** or any **Plant Detail -> 📷 Photos** sub-tab:
  - Click **⬆️ Upload Photo** to upload `.jpg`, `.png`, `.webp`, or `.gif` images (up to 15 MB) with optional caption, stage tag, and custom backdated timestamp.
  - Click **🎥 Snap Camera** (or press `button.<plant>_capture_photo` / call `igro.capture_photo`) to capture a live frame from any Home Assistant `camera.*` entity (ESP32-CAM, Reolink, UniFi, Wyze, Frigate, etc.).
- New photos automatically snapshot the tent's live **Temperature**, **Humidity**, and **Leaf VPD** for future timelapse overlays.
- Click any photo to open the full-screen Lightbox, set it as the plant's **Cover Photo**, or delete it.

---

## 2. Built-In Daily Lights-On Auto-Snapshots (Zero YAML)

Instead of maintaining manual Home Assistant YAML automations to take daily timelapse photos, configure automatic snapshots directly in iGro:

### Per Environment (Tent Camera)
1. Open **⛺ Environments -> ✏️ Edit Environment**.
2. Bind a **Tent Camera (`camera.*`)**.
3. Scroll to **📸 Daily Lights-On Camera Snapshot (Timelapse Helper)** and enable it.
4. Choose a **Snapshot Timing Mode**:
   - **After Lights-On (Offset)** *(Recommended)*: Captures `N` minutes after your configured `Lights On Time` (default `30 min`, handles midnight-crossing schedules cleanly).
   - **Fixed Local Time**: Captures once per day at a specific local `HH:MM`.
5. Keep **Only capture while lights are ON** checked so iGro skips dark periods automatically.

### Per Plant (Dedicated Plant Camera)
Open **Edit Plant -> 📸 Daily Auto-Snapshot**, enable it, choose a daily capture time, and keep **Only capture while lights are ON** checked. The plant uses its own camera if bound, or inherits its environment's camera.

---

## 3. Generating Timelapses (`🎬 Create Timelapse`)

Open **🎬 Create Timelapse** from either the **📷 Gallery** tab or a plant's **📷 Photos** sub-tab (or automate via `igro.generate_timelapse`):

1. **Source Target**: Choose a **Single Plant** or a **Whole Environment / Tent**.
   - When targeting a single plant, optionally check **Also include untagged tent camera snapshots from this plant's environment** to pull in daily tent camera photos.
2. **Filters**: Optionally narrow frames by **Grow Stage** (for example, `Flowering` only) and/or **Start Date** & **End Date**.
3. **Output Format**:
   - **`Auto`**: Picks the best available encoder (`MP4 -> WebP -> GIF`).
   - **`Animated GIF (.gif)`**: Universal sharing (uses Pillow or FFmpeg).
   - **`Animated WebP (.webp)`**: Smaller files with 24-bit color (uses Pillow WebP or FFmpeg).
   - **`MP4 Video (.mp4 - H.264)`**: Highest quality & smallest size for long grows (requires FFmpeg).
4. **Playback & Resolution**: Choose **FPS** (`0.5-30`, default `4`) and **Max Width** (`480px`, `720px`, `1080px`). Mixed portrait/landscape frames are automatically EXIF-oriented and letterboxed onto a uniform dark canvas.
5. **Metadata Overlay Bar**: Check **Burn Day #, Stage, Date & VPD overlay bar onto each frame** to add a crisp translucent bar at the bottom of every frame (uses each photo's stored VPD, falling back to the nearest journal log within 24 hours for older photos).
6. Click **🎬 Generate Timelapse**. Rendering runs in a background worker thread so Home Assistant stays responsive. Once finished, preview it inline (`<video>` or `<img>`), download it with one click, or find it anytime in the **🎬 Generated Timelapses** gallery strip.

---

## 4. Encoder Availability Notes (Zero Extra Pip Requirements)

iGro detects encoder capabilities dynamically at runtime and displays badges inside the Timelapse modal:
- **Pillow**: Included by default in Home Assistant Core (enables GIF, Animated WebP, EXIF auto-orient, and Day/Stage/Date/VPD overlays).
- **FFmpeg**: Pre-installed on Home Assistant OS, Supervised, and standard HA Container images (enables H.264 MP4 output). If FFmpeg is not present on a minimal custom Python install, MP4 is gracefully disabled while GIF/WebP continue working normally.
