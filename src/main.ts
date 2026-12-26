import './style.css';
import * as THREE from 'three';
import { AssetManager } from './engine/AssetManager';
import { AudioEngine } from './engine/AudioEngine';
import { ParticlePool } from './engine/ParticlePool';
import { RendererPipeline } from './engine/RendererPipeline';
import { BramRig } from './player/BramRig';
import { FreeCarveController, type HudSnapshot } from './player/FreeCarveController';
import { FjordWorld } from './world/FjordWorld';
import { ReindeerHerds } from './world/ReindeerHerds';
import { RidePickups } from './world/RidePickups';
import { RivalCouriers } from './world/RivalCouriers';

const canvas = document.getElementById('app-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;
const popupLayer = document.getElementById('popup-layer') as HTMLElement;
const frostVignette = document.getElementById('frost-vignette') as HTMLElement;
const speedLines = document.getElementById('speed-lines') as HTMLElement;

function showPopup(text: string, color = '#ffd978'): void {
  const el = document.createElement('div');
  el.className = 'float-pop';
  el.textContent = text;
  el.style.color = color;
  popupLayer.appendChild(el);
  setTimeout(() => el.remove(), 1020);
}

uiRoot.innerHTML = `
  <div class="loader" id="loader">
    <h2>Nordic Dash 2.0</h2>
    <div class="loader-bar"><div class="loader-fill" id="loader-fill"></div></div>
    <div class="loader-label" id="loader-label">Initializing WebGL2 engine…</div>
  </div>

  <div class="hud" id="hud" style="display:none;">
    <div class="hud-left">
      <div class="hud-pill">
        <div class="stat"><span>Rank</span><strong class="gold" id="h-rank">4th / 4</strong></div>
        <div class="stat"><span>Speed</span><strong id="h-speed">0 km/h</strong></div>
        <div class="stat"><span>Slope</span><strong id="h-grade">0%</strong></div>
        <div class="stat"><span>Bells</span><strong class="gold" id="h-bells">0</strong></div>
      </div>
      <div class="meter-box">
        <div class="meter-row"><span id="h-flame-lbl">🔥 Lantern Flame</span><span id="h-flame-pct">85%</span></div>
        <div class="meter-track"><div class="meter-fill" id="h-flame-bar"></div></div>
      </div>
      <div class="ride-badge hidden" id="ride-badge">
        <span id="h-ride-name">ARCTIC REINDEER</span>
        <strong id="h-ride-time">18.0s</strong>
      </div>
    </div>
    <div class="story-banner hidden" id="story-banner">
      <div class="story-act" id="story-act">ACT I · SUNLIT TIMBERLINE</div>
      <div class="story-line" id="story-line"></div>
    </div>
    <div class="hud-right">
      <div class="toolbar">
        <button class="chip" id="btn-cam">Cam: 3rd Person (V)</button>
        <button class="chip" id="btn-mute">🔊</button>
      </div>
    </div>
  </div>

  <div class="progress-hud" id="progress-hud" style="display:none;">
    <div class="meter-row">
      <span class="zone-badge" id="h-zone">Act I · Sunlit Timberline</span>
      <span id="h-dist">0 / 2500m</span>
    </div>
    <div class="meter-track prog-track">
      <div class="meter-fill" id="h-prog-bar" style="width:0%;background:linear-gradient(90deg,#ffd978,#34e89e);"></div>
      <div class="rival-dots" id="rival-dots"></div>
    </div>
  </div>

  <div class="overlay hidden" id="title-overlay">
    <div class="title-top">
      <div class="eyebrow">✦ Geirangerfjord Real-DEM · 3-Act Story Race ✦</div>
      <h1>Nordic Dash 2.0</h1>
      <p>Outrun 3 AI Rival Couriers across steep alpine plunges, uphill crests, wild reindeer herds &amp; Dwarven Sky-Viaducts! Grab high-risk Nordic Rides &amp; cliff-edge boost gates to relight the Great Yule Beacon first.</p>
    </div>
    <div class="title-bottom">
      <button class="btn-primary" id="btn-start">Begin Descent</button>
      <div class="controls-bar">
        <div><span class="kbd">A</span><span class="kbd">D</span> / <span class="kbd">←</span><span class="kbd">→</span><br/>Carve</div>
        <div><span class="kbd">Shift</span> + Steer<br/>Drift Boost</div>
        <div><span class="kbd">Space</span> + <span class="kbd">W</span><span class="kbd">S</span><br/>Jump / Tuck</div>
        <div><span class="kbd">V</span><br/>1st / 3rd POV</div>
      </div>
    </div>
  </div>

  <div class="overlay center hidden" id="victory-overlay">
    <div class="summary-card">
      <div class="eyebrow" id="v-badge">★ Beacon Ignited! ★</div>
      <h2 id="v-title">Fjord Conquered!</h2>
      <p id="v-sub" style="color:#c8e2f8;font-size:0.9rem;">Bram relit the Great Yule Beacon across the Geirangerfjord abyss.</p>
      <div class="summary-grid">
        <div class="summary-box"><span class="stat-label" style="font-size:0.65rem;color:#9ecae8;font-weight:800;">RACE FINISH</span><div id="v-rank" style="font-size:1.45rem;font-weight:900;color:#34e89e;">1st / 4</div></div>
        <div class="summary-box"><span class="stat-label" style="font-size:0.65rem;color:#9ecae8;font-weight:800;">TIME</span><div id="v-time" style="font-size:1.45rem;font-weight:900;color:#ffd978;">0s</div></div>
        <div class="summary-box"><span class="stat-label" style="font-size:0.65rem;color:#9ecae8;font-weight:800;">YULE BELLS</span><div id="v-bells" style="font-size:1.45rem;font-weight:900;color:#ffd978;">0</div></div>
        <div class="summary-box"><span class="stat-label" style="font-size:0.65rem;color:#9ecae8;font-weight:800;">CLEAN LANDINGS</span><div id="v-clean" style="font-size:1.45rem;font-weight:900;color:#34e89e;">0</div></div>
      </div>
      <button class="btn-primary" id="btn-replay">Descend Again</button>
    </div>
  </div>
`;

const loaderEl = document.getElementById('loader')!;
const loaderFill = document.getElementById('loader-fill')!;
const loaderLabel = document.getElementById('loader-label')!;
const hudEl = document.getElementById('hud')!;
const progHudEl = document.getElementById('progress-hud')!;
const titleEl = document.getElementById('title-overlay')!;
const victoryEl = document.getElementById('victory-overlay')!;

const hRank = document.getElementById('h-rank')!;
const hSpeed = document.getElementById('h-speed')!;
const hGrade = document.getElementById('h-grade')!;
const hBells = document.getElementById('h-bells')!;
const hFlameLbl = document.getElementById('h-flame-lbl')!;
const hFlamePct = document.getElementById('h-flame-pct')!;
const hFlameBar = document.getElementById('h-flame-bar')!;
const rideBadge = document.getElementById('ride-badge')!;
const hRideName = document.getElementById('h-ride-name')!;
const hRideTime = document.getElementById('h-ride-time')!;
const storyBanner = document.getElementById('story-banner')!;
const storyActEl = document.getElementById('story-act')!;
const storyLineEl = document.getElementById('story-line')!;
const hZone = document.getElementById('h-zone')!;
const hDist = document.getElementById('h-dist')!;
const hProgBar = document.getElementById('h-prog-bar')!;
const rivalDotsEl = document.getElementById('rival-dots')!;
const btnCam = document.getElementById('btn-cam')!;

let storyHideTimer: number | null = null;
function showStoryBeat(actTitle: string, line: string): void {
  storyActEl.textContent = actTitle;
  storyLineEl.textContent = line;
  storyBanner.classList.remove('hidden');
  if (storyHideTimer !== null) window.clearTimeout(storyHideTimer);
  storyHideTimer = window.setTimeout(() => storyBanner.classList.add('hidden'), 5200);
}

const ordinal = (n: number): string => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : '4th');

async function bootstrap(): Promise<void> {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x7d98b0, 0.00085);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.15, 4800);
  scene.add(camera); // Important so attached 1st-person GoPro rig renders!

  const pipeline = new RendererPipeline(canvas, scene, camera);
  const assetsMgr = new AssetManager(pipeline.renderer);
  const audio = new AudioEngine();
  const particles = new ParticlePool(scene);

  const assets = await assetsMgr.loadAll((label, pct) => {
    loaderLabel.textContent = label;
    loaderFill.style.width = `${pct}%`;
  });

  // Real HDRI Polar Sky IBL reflections across snow, stone, brass & water
  scene.environment = assets.envMap;

  const world = new FjordWorld(scene, assets);
  const bram = new BramRig();
  scene.add(bram.root);
  const rivals = new RivalCouriers(scene, world.spline);
  const herds = new ReindeerHerds(scene, world.spline);
  const rides = new RidePickups(scene, world.spline);

  const actNames: Record<1 | 2 | 3, string> = {
    1: 'Act I · Sunlit Timberline',
    2: 'Act II · Shattered Viaducts',
    3: 'Act III · Blizzard Switchbacks'
  };

  const updateHud = (s: HudSnapshot): void => {
    hRank.textContent = `${ordinal(s.rank)} / 4`;
    hSpeed.textContent = `${s.speedKmh} km/h`;
    const gTxt = s.gradePct >= 0 ? `▼ ${s.gradePct}%` : `▲ ${Math.abs(s.gradePct)}%`;
    hGrade.textContent = gTxt;
    hGrade.style.color = s.gradePct < -3 ? '#ff9b70' : s.gradePct > 10 ? '#34e89e' : '#ffffff';
    hBells.textContent = String(s.bells);
    hFlamePct.textContent = s.overdrive ? 'OVERDRIVE' : `${s.flame}%`;
    hFlameLbl.textContent = s.overdrive
      ? '✦ Aurora Overdrive'
      : s.drafting
      ? '💨 Slipstream Draft!'
      : s.cliffSkim
      ? '🔥 Cliff Skimming!'
      : '🔥 Lantern Flame';
    hFlameBar.style.width = `${s.flame}%`;
    hFlameBar.classList.toggle('overdrive', s.overdrive);

    if (s.activeRide !== 'none') {
      rideBadge.classList.remove('hidden');
      hRideName.textContent = s.rideName;
      hRideTime.textContent = `${s.rideTimer.toFixed(1)}s`;
    } else {
      rideBadge.classList.add('hidden');
    }

    hZone.textContent = s.onViaduct ? `⚔ Sky-Viaduct · Act ${s.act}` : actNames[s.act];
    hDist.textContent = `${s.distanceM} / ${s.totalM}m`;
    hProgBar.style.width = `${(s.progress * 100).toFixed(1)}%`;
    rivalDotsEl.innerHTML = s.rivalProgress
      .map((r) => `<span class="rival-dot" title="${r.name}" style="left:${(r.progress * 100).toFixed(1)}%;background:${r.colorHex};"></span>`)
      .join('');
    btnCam.textContent = s.camView === '3p' ? 'Cam: 3rd Person (V)' : 'Cam: 1st Person POV (V)';

    frostVignette.classList.toggle('overdrive', s.overdrive);
    frostVignette.classList.toggle('cold', !s.overdrive && (s.flame < 26 || s.act === 3));
    speedLines.classList.toggle('active', s.mode === 'playing' && (s.speedKmh > 105 || s.overdrive || s.activeRide === 'rocket_sled'));

    if (s.mode === 'victory') {
      hudEl.style.display = 'none';
      progHudEl.style.display = 'none';
      document.getElementById('v-badge')!.textContent = s.rank === 1 ? '★ SOLSTICE CHAMPION! ★' : '★ BEACON IGNITED! ★';
      document.getElementById('v-title')!.textContent = s.rank === 1 ? '1st Place Victory!' : `Finished ${ordinal(s.rank)}!`;
      document.getElementById('v-sub')!.textContent =
        s.rank === 1
          ? 'Bram outran every rival courier and lit the Great Yule Beacon first!'
          : 'You reached the Great Yule Beacon — carve steeper & grab cliff-line boosts to claim 1st!';
      document.getElementById('v-rank')!.textContent = `${ordinal(s.rank)} / 4`;
      document.getElementById('v-time')!.textContent = `${s.timeSec.toFixed(1)}s`;
      document.getElementById('v-bells')!.textContent = String(s.bells);
      document.getElementById('v-clean')!.textContent = String(s.cleanLandings);
      victoryEl.classList.remove('hidden');
    }
  };

  const controller = new FreeCarveController(
    world,
    bram,
    rivals,
    herds,
    rides,
    camera,
    particles,
    audio,
    showPopup,
    showStoryBeat,
    updateHud
  );

  // URL query param support for deterministic QA viewpoints (e.g. ?s=455)
  const qS = new URLSearchParams(window.location.search).get('s');
  if (qS !== null && !Number.isNaN(Number(qS))) {
    titleEl.classList.add('hidden');
    hudEl.style.display = 'flex';
    progHudEl.style.display = 'block';
    controller.startRun();
    controller.teleportToS(Number(qS));
  }

  // Deterministic QA helper to inspect any point along the 2.5km descent
  (window as unknown as Record<string, unknown>).__nordicDebug = {
    teleportToS: (s: number) => controller.teleportToS(s),
    getState: () => ({
      s: Math.round(controller.currentS),
      y: Number(controller.pos.y.toFixed(2)),
      speed: Number(controller.speed.toFixed(1)),
      airborne: controller.airborne,
      onViaduct: controller.onViaduct,
      crashes: controller.crashes,
      totalLength: Math.round(world.spline.totalLength),
      viaducts: world.spline.viaducts
    })
  };

  document.getElementById('btn-start')!.addEventListener('click', () => {
    titleEl.classList.add('hidden');
    hudEl.style.display = 'flex';
    progHudEl.style.display = 'block';
    controller.startRun();
  });
  document.getElementById('btn-replay')!.addEventListener('click', () => {
    victoryEl.classList.add('hidden');
    hudEl.style.display = 'flex';
    progHudEl.style.display = 'block';
    controller.startRun();
  });
  btnCam.addEventListener('click', () => controller.toggleCamera());
  document.getElementById('btn-mute')!.addEventListener('click', (e) => {
    audio.init();
    (e.currentTarget as HTMLButtonElement).textContent = audio.toggleMute() ? '🔇' : '🔊';
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    pipeline.resize(window.innerWidth, window.innerHeight);
  });

  // Hide loading screen & show title screen ONLY if not jumping straight to ?s=<meters>
  loaderEl.classList.add('hidden');
  if (qS === null || Number.isNaN(Number(qS))) {
    titleEl.classList.remove('hidden');
  }

  const clock = new THREE.Clock();
  const loop = (): void => {
    requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;

    controller.update(dt, elapsed);
    const prog = Math.min(1, controller.currentS / Math.max(1, world.spline.totalLength));
    const stormTint = THREE.MathUtils.smoothstep(prog, 0.58, 0.88);
    const auroraBoost = (controller.overdriveTimer > 0 ? 2.2 : 1.0) + stormTint * 1.1;
    world.update(dt, elapsed, controller.pos, auroraBoost, stormTint);
    particles.update(dt, elapsed, controller.pos);
    pipeline.updateAtmosphere(prog, scene);
    pipeline.updateAnchors(controller.pos, camera.position);
    pipeline.render();
  };
  loop();
}

bootstrap().catch((err) => {
  console.error('Bootstrap failed:', err);
  loaderLabel.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
});
