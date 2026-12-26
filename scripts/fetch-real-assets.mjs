import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicAssets = path.join(rootDir, 'public', 'assets');
const USER_AGENT = 'NordicDash/2.0 (https://github.com/sourav15mukherjee/nordic-dash)';

async function downloadFile(url, dest, headers = {}) {
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1024) {
    throw new Error(`Downloaded file too small (${buf.length} bytes) from ${url}`);
  }
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, buf);
  console.log(`  ✓ ${path.relative(rootDir, dest)} (${(buf.length / 1024).toFixed(1)} KB)`);
  return buf.length;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching JSON ${url}`);
  }
  return res.json();
}

async function fetchDEM() {
  console.log('\n[1/3] Fetching Geirangerfjord (Norway) Terrarium DEM tiles (z=12)...');
  const tiles = [
    { x: 2128, y: 1140, name: 'tile_0_0.png' },
    { x: 2129, y: 1140, name: 'tile_1_0.png' },
    { x: 2128, y: 1141, name: 'tile_0_1.png' },
    { x: 2129, y: 1141, name: 'tile_1_1.png' }
  ];
  for (const t of tiles) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/${t.x}/${t.y}.png`;
    await downloadFile(url, path.join(publicAssets, 'dem', t.name));
  }
}

async function fetchHDRI() {
  console.log('\n[2/3] Fetching Poly Haven 1K .hdr polar sky...');
  const candidates = [
    'snowy_hillside',
    'snow_field_2_puresky',
    'kloofendal_48d_partly_cloudy_puresky',
    'autumn_field_puresky'
  ];
  for (const id of candidates) {
    try {
      const json = await fetchJson(`https://api.polyhaven.com/files/${id}`);
      const url = json?.hdri?.['1k']?.hdr?.url;
      if (!url) continue;
      console.log(`  Using HDRI candidate: ${id}`);
      await downloadFile(url, path.join(publicAssets, 'hdri', 'arctic_sky_1k.hdr'), {
        'User-Agent': USER_AGENT
      });
      return id;
    } catch (err) {
      console.warn(`  ! Candidate ${id} failed: ${err.message}`);
    }
  }
  throw new Error('All HDRI candidates failed to download.');
}

async function fetchTextureSlot(slotName, candidates) {
  for (const id of candidates) {
    try {
      const json = await fetchJson(`https://api.polyhaven.com/files/${id}`);
      const keys = Object.keys(json);
      const findMap = (names) => {
        for (const n of names) {
          const hit = keys.find(k => k.toLowerCase() === n.toLowerCase());
          const url = hit ? json[hit]?.['1k']?.jpg?.url || json[hit]?.['1k']?.png?.url : null;
          if (url) return url;
        }
        return null;
      };
      const diffUrl = findMap(['Diffuse', 'diff', 'col_1', 'col', 'albedo', 'color']);
      const norUrl = findMap(['nor_gl', 'Normal', 'nor']);
      const roughUrl = findMap(['Rough', 'rough', 'roughness', 'arm']);
      if (!diffUrl || !norUrl || !roughUrl) {
        console.warn(`  ! Candidate ${id} missing maps (keys: ${keys.join(', ')})`);
        continue;
      }
      console.log(`  Slot "${slotName}" -> ${id}`);
      const texDir = path.join(publicAssets, 'textures');
      await downloadFile(diffUrl, path.join(texDir, `${slotName}_diff.jpg`), { 'User-Agent': USER_AGENT });
      await downloadFile(norUrl, path.join(texDir, `${slotName}_nor.jpg`), { 'User-Agent': USER_AGENT });
      await downloadFile(roughUrl, path.join(texDir, `${slotName}_rough.jpg`), { 'User-Agent': USER_AGENT });
      return id;
    } catch (err) {
      console.warn(`  ! Slot "${slotName}" candidate ${id} failed: ${err.message}`);
    }
  }
  throw new Error(`All texture candidates failed for slot "${slotName}".`);
}

async function getDirSize(dir) {
  let total = 0;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) total += await getDirSize(full);
    else total += (await fs.stat(full)).size;
  }
  return total;
}

async function main() {
  await fetchDEM();
  const hdriId = await fetchHDRI();

  console.log('\n[3/3] Fetching Poly Haven 1K JPG PBR texture sets...');
  const slots = {
    snow: ['snow_02', 'snow_03', 'snow_01'],
    rock: ['rock_face_03', 'aerial_rocks_02', 'rock_boulder_dry'],
    trail: ['snowy_forest_path_01', 'gravel_road', 'dirt_aerial_02', 'forest_leaves_02'],
    stone: ['medieval_blocks_05', 'stone_wall', 'cobblestone_large_01', 'castle_brick_02_red'],
    wood: ['bark_willow_02', 'pine_bark', 'rough_wood']
  };
  const chosen = {};
  for (const [slot, cands] of Object.entries(slots)) {
    chosen[slot] = await fetchTextureSlot(slot, cands);
  }

  const totalBytes = await getDirSize(publicAssets);
  const totalMB = totalBytes / (1024 * 1024);
  console.log('\n=== Asset Summary ===');
  console.log('HDRI:', hdriId);
  console.log('Textures:', JSON.stringify(chosen));
  console.log(`Total public/assets/ size: ${totalMB.toFixed(2)} MB`);
  if (totalMB >= 15) {
    throw new Error(`Total assets exceed 15 MB limit (${totalMB.toFixed(2)} MB)`);
  }
  console.log('All real assets fetched successfully!');
}

main().catch((err) => {
  console.error('\nERROR:', err);
  process.exit(1);
});
