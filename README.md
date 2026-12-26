# ❄️ Nordic Dash 2.0 — Fjord Descent

An indie-grade **Modern Three.js 3D downhill adventure** starring **Bram the Yule Dwarf**, carving down a **real-world Geirangerfjord (Norway) DEM elevation heightmap** across sunlit chasms, **Dwarven Sky-Viaduct megastructures**, and 22,000+ wind-rippling tundra grass blades!

### 🎮 Play Live on GitHub Pages
👉 **[Play Nordic Dash 2.0 in your browser](https://sourav15mukherjee.github.io/nordic-dash/)**

![Nordic Dash 2.0 — Dwarven Sky-Viaduct](media_asset/screenshot_03_viaduct_v2.png)

*(Classic single-file v1 is preserved at [`legacy/v1-classic.html`](./legacy/v1-classic.html).)*

---

## ✨ What's New in 2.0 (Milestone 1)
- **Real-World Geirangerfjord (Norway) DEM Terrain** — 2×2 AWS Mapzen Terrarium elevation tiles mapped across a `2.6 km × 2.6 km` alpine valley with sheer cliff drop-offs and distant glowing fjord-shore cabin clusters.
- **Photoscanned CC0 1K PBR + Real `.hdr` Sky** — Poly Haven `snowy_hillside` 1K HDRI + 5 complete 1K PBR texture sets (`snow_02`, `rock_face_03`, `gravel_road`, `medieval_blocks_05`, `bark_willow_02`) — total build `<14 MB`!
- **Triplanar Cliff Shader & Valley Height-Fog** — Razor-sharp craggy vertical granite cliffs with zero UV stretching, seamless trail-to-snow splatting, diamond snow micro-sparkles, and sunlit fjord mist below.
- **Dwarven Sky-Viaduct Megastructures** — 3 drivable arched stone bridges spanning open mountain gorges (rune portals, blazing hanging braziers, open cliff-skim gaps) + 3 colossal background vista viaducts + the **Great Yule Beacon** finish tower.
- **22,000+ GPU-Instanced Grass Blades & 1,400+ Alpha-Cutout Spruce Trees** — Real dappled shadows slicing **true screen-space `GodRaysEffect`**, grounded by **`N8AOPostPass` contact shadows**.
- **Free-Carve Physics & Dual Cameras** — Continuous carving (zero 3-lane snap), downhill slope acceleration, counter-steer **2-tier Drift Boost**, mid-air slope-matched **Clean Landings (+25%)**, **Lantern Flame / Cliff-Skimming** risk-reward loop, real gravity off-cliff drops with **Rope-Bell Rescue**, and toggleable **3rd-Person Chase Cam / 1st-Person GoPro POV (`V`)**.

## 🕹️ Controls
- `A` / `D` or `←` / `→` *(or touch drag)*: Carve
- `Shift` + Steer *(or `S` + Steer)*: Counter-Steer **Drift Boost** (Blue → Gold)
- `Space`: Jump · `W` / `S` in mid-air: Pitch for **Clean Landing**
- `V`: Toggle **3rd-Person Chase Cam / 1st-Person GoPro POV**
- `P` / `Esc`: Pause

## 🛠️ Local Development
```bash
npm install
npm run fetch-assets   # Re-downloads DEM tiles, HDRI & PBR textures (~12.6 MB)
npm run dev
npm run build
```
