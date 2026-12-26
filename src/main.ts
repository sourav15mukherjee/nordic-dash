import './style.css';
import * as THREE from 'three';
import { AssetManager } from './engine/AssetManager';
import { AudioEngine } from './engine/AudioEngine';
import { ParticlePool } from './engine/ParticlePool';
import { RendererPipeline } from './engine/RendererPipeline';
import {
  AvalancheWall,
  computeMedal,
  type DifficultyMode,
  GEAR_CATALOG,
  type GearId,
  getGearDef,
  GhostRacer,
  GOALS_CATALOG,
  loadSave,
  type SaveData,
  writeSave
} from './game/Progression';
import { BramRig } from './player/BramRig';
import { FreeCarveController, type HudSnapshot, type RunOutcome } from './player/FreeCarveController';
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
        <div class="stat"><span>Lives</span><strong class="lives" id="h-lives">♥♥♥</strong></div>
      </div>
      <div class="meter-box">
        <div class="meter-row"><span id="h-flame-lbl">🔥 Lantern Flame</span><span id="h-flame-pct">88%</span></div>
        <div class="meter-track"><div class="meter-fill" id="h-flame-bar"></div></div>
      </div>
      <div class="ride-badge hidden" id="ride-badge">
        <span id="h-ride-name">ARCTIC REINDEER</span>
        <strong id="h-ride-time">18.0s</strong>
      </div>
      <div class="avalanche-badge hidden" id="avalanche-badge">
        ⚠ AVALANCHE: <strong id="h-aval-gap">50m</strong> BEHIND!
      </div>
    </div>
    <div class="story-banner hidden" id="story-banner">
      <div class="story-act" id="story-act">ACT I · SUNLIT TIMBERLINE</div>
      <div class="story-line" id="story-line"></div>
    </div>
    <div class="hud-right">
      <div class="toolbar">
        <button class="chip" id="btn-pause">⏸ Pause (P)</button>
        <button class="chip" id="btn-cam">Cam: 3rd (V)</button>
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
      <div class="eyebrow">✦ Geirangerfjord Real-DEM · 3-Act Story Campaign ✦</div>
      <h1>Nordic Dash 2.0</h1>
      <p>Outrun 3 Rival Couriers across steep plunges, uphill crests, reindeer herds &amp; an Act III Avalanche! Keep your Lantern burning — if your flame dies or lives run out, it’s Game Over.</p>
      <div class="career-bar" id="career-bar"></div>
    </div>

    <div class="title-bottom">
      <div class="loadout-panel">
        <div class="loadout-row">
          <span class="loadout-lbl">Difficulty:</span>
          <button class="chip diff-btn active" id="diff-story">Solstice Story (3 ♥)</button>
          <button class="chip diff-btn" id="diff-hardcore">Frostbite Hardcore (1 ♥)</button>
          <button class="chip" id="btn-goals">🏆 Goals (<span id="goals-count">0/6</span>)</button>
        </div>
        <div class="gear-grid" id="gear-grid"></div>
      </div>

      <button class="btn-primary" id="btn-start">Begin Descent</button>
      <div class="controls-bar">
        <div><span class="kbd">A</span><span class="kbd">D</span> / <span class="kbd">←</span><span class="kbd">→</span><br/>Carve</div>
        <div><span class="kbd">Shift</span> + Steer<br/>Drift Boost</div>
        <div><span class="kbd">Space</span> + <span class="kbd">W</span><br/>Jump / Tuck</div>
        <div><span class="kbd">R</span> / <span class="kbd">P</span> / <span class="kbd">V</span><br/>Retry · Pause · POV</div>
      </div>
    </div>
  </div>

  <div class="overlay center hidden" id="goals-overlay">
    <div class="summary-card wide-card">
      <div class="eyebrow">🏆 Nordic Courier Quests</div>
      <h2>Campaign Goals</h2>
      <div class="goals-list" id="goals-list"></div>
      <button class="btn-primary" id="btn-goals-close">Back</button>
    </div>
  </div>

  <div class="overlay center hidden" id="pause-overlay">
    <div class="summary-card">
      <div class="eyebrow">⏸ Descent Paused</div>
      <h2>Take a Breather</h2>
      <p style="color:#c8e2f8;font-size:0.88rem;margin-bottom:16px;">Press <strong>P</strong> or <strong>Esc</strong> to resume, or <strong>R</strong> for an instant restart.</p>
      <div class="btn-stack">
        <button class="btn-primary" id="btn-resume">Resume Descent</button>
        <button class="chip big-chip" id="btn-pause-retry">↻ Restart Run (R)</button>
        <button class="chip big-chip" id="btn-pause-title">⌂ Title &amp; Gear Shop</button>
      </div>
    </div>
  </div>

  <div class="overlay center hidden" id="gameover-overlay">
    <div class="summary-card gameover-card">
      <div class="eyebrow danger-eyebrow">☠ DESCENT FAILED</div>
      <h2>Game Over</h2>
      <p id="go-reason" style="color:#ffb4bc;font-size:0.94rem;font-weight:800;margin-bottom:10px;"></p>
      <div class="summary-grid">
        <div class="summary-box"><span class="stat-label">DISTANCE</span><div id="go-dist" class="stat-val gold">0m</div></div>
        <div class="summary-box"><span class="stat-label">BELLS BANKED</span><div id="go-bells" class="stat-val gold">+0</div></div>
      </div>
      <div class="btn-stack">
        <button class="btn-primary" id="btn-go-retry">Try Again (R)</button>
        <button class="chip big-chip" id="btn-go-title">⌂ Title &amp; Gear Shop</button>
      </div>
    </div>
  </div>

  <div class="overlay center hidden" id="victory-overlay">
    <div class="summary-card">
      <div class="eyebrow" id="v-badge">★ Beacon Ignited! ★</div>
      <h2 id="v-title">Fjord Conquered!</h2>
      <p id="v-sub" style="color:#c8e2f8;font-size:0.88rem;"></p>
      <div id="v-new-goals" class="new-goals"></div>
      <div class="summary-grid">
        <div class="summary-box"><span class="stat-label">RACE FINISH</span><div id="v-rank" class="stat-val green">1st / 4</div></div>
        <div class="summary-box"><span class="stat-label">MEDAL</span><div id="v-medal" class="stat-val gold">Gold</div></div>
        <div class="summary-box"><span class="stat-label">TIME</span><div id="v-time" class="stat-val gold">0s</div></div>
        <div class="summary-box"><span class="stat-label">BELLS EARNED</span><div id="v-bells" class="stat-val gold">+0</div></div>
      </div>
      <div class="btn-stack">
        <button class="btn-primary" id="btn-replay">Descend Again</button>
        <button class="chip big-chip" id="btn-copy-score">📋 Copy Run Summary to Share</button>
        <button class="chip big-chip" id="btn-v-title">⌂ Title &amp; Gear Shop</button>
      </div>
    </div>
  </div>
`;

const loaderEl = document.getElementById('loader')!;
const loaderFill = document.getElementById('loader-fill')!;
const loaderLabel = document.getElementById('loader-label')!;
const hudEl = document.getElementById('hud')!;
const progHudEl = document.getElementById('progress-hud')!;
const titleEl = document.getElementById('title-overlay')!;
const goalsEl = document.getElementById('goals-overlay')!;
const pauseEl = document.getElementById('pause-overlay')!;
const gameOverEl = document.getElementById('gameover-overlay')!;
const victoryEl = document.getElementById('victory-overlay')!;

const hRank = document.getElementById('h-rank')!;
const hSpeed = document.getElementById('h-speed')!;
const hGrade = document.getElementById('h-grade')!;
const hBells = document.getElementById('h-bells')!;
const hLives = document.getElementById('h-lives')!;
const hFlameLbl = document.getElementById('h-flame-lbl')!;
const hFlamePct = document.getElementById('h-flame-pct')!;
const hFlameBar = document.getElementById('h-flame-bar')!;
const rideBadge = document.getElementById('ride-badge')!;
const hRideName = document.getElementById('h-ride-name')!;
const hRideTime = document.getElementById('h-ride-time')!;
const avalancheBadge = document.getElementById('avalanche-badge')!;
const hAvalGap = document.getElementById('h-aval-gap')!;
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

let save: SaveData = loadSave();
let lastShareSummary = '';

function renderSaveUI(): void {
  const careerBar = document.getElementById('career-bar')!;
  const bestTimeTxt = save.bestTimeSec !== null ? `${save.bestTimeSec.toFixed(1)}s` : '—';
  careerBar.innerHTML = `
    <span>🔔 <strong>${save.bellBank}</strong> Bells</span>
    <span>⏱ Best: <strong>${bestTimeTxt}</strong></span>
    <span>🏅 Medal: <strong>${save.bestMedal}</strong></span>
    <span>🏆 Goals: <strong>${save.completedGoals.length}/${GOALS_CATALOG.length}</strong></span>
  `;
  document.getElementById('goals-count')!.textContent = `${save.completedGoals.length}/${GOALS_CATALOG.length}`;

  document.getElementById('diff-story')!.classList.toggle('active', save.difficulty === 'story');
  document.getElementById('diff-hardcore')!.classList.toggle('active', save.difficulty === 'hardcore');

  const gearGrid = document.getElementById('gear-grid')!;
  gearGrid.innerHTML = GEAR_CATALOG.map((g) => {
    const owned = save.unlockedGear.includes(g.id);
    const equipped = save.equippedGear === g.id;
    const canBuy = !owned && save.bellBank >= g.cost;
    const tag = equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `UNLOCK 🔔 ${g.cost}`;
    return `
      <button class="gear-card ${equipped ? 'equipped' : ''} ${!owned && !canBuy ? 'locked' : ''}" data-gear="${g.id}">
        <div class="gear-top"><strong>${g.name}</strong><span class="gear-tag">${tag}</span></div>
        <div class="gear-desc">${g.desc}</div>
      </button>
    `;
  }).join('');

  gearGrid.querySelectorAll<HTMLButtonElement>('.gear-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.gear as GearId;
      const g = getGearDef(id);
      if (save.unlockedGear.includes(id)) {
        save.equippedGear = id;
        writeSave(save);
        renderSaveUI();
      } else if (save.bellBank >= g.cost) {
        save.bellBank -= g.cost;
        save.unlockedGear.push(id);
        save.equippedGear = id;
        writeSave(save);
        showPopup(`✦ UNLOCKED ${g.name.toUpperCase()}!`, '#34e89e');
        renderSaveUI();
      }
    });
  });

  const goalsList = document.getElementById('goals-list')!;
  goalsList.innerHTML = GOALS_CATALOG.map((goal) => {
    const done = save.completedGoals.includes(goal.id);
    return `
      <div class="goal-item ${done ? 'done' : ''}">
        <div>
          <strong>${done ? '✓ ' : '○ '}${goal.title}</strong>
          <div class="goal-desc">${goal.desc}</div>
        </div>
        <span class="goal-reward">${done ? 'DONE' : `+${goal.rewardBells} 🔔`}</span>
      </div>
    `;
  }).join('');
}

async function bootstrap(): Promise<void> {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x7d98b0, 0.00085);

  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.15, 4800);
  scene.add(camera);

  const pipeline = new RendererPipeline(canvas, scene, camera);
  const assetsMgr = new AssetManager(pipeline.renderer);
  const audio = new AudioEngine();
  const particles = new ParticlePool(scene);

  const assets = await assetsMgr.loadAll((label, pct) => {
    loaderLabel.textContent = label;
    loaderFill.style.width = `${pct}%`;
  });

  scene.environment = assets.envMap;

  const world = new FjordWorld(scene, assets);
  const bram = new BramRig();
  scene.add(bram.root);
  const rivals = new RivalCouriers(scene, world.spline);
  const herds = new ReindeerHerds(scene, world.spline);
  const rides = new RidePickups(scene, world.spline);
  const ghost = new GhostRacer(scene, world.spline);
  const avalanche = new AvalancheWall(scene, world.spline);

  const actNames: Record<1 | 2 | 3, string> = {
    1: 'Act I · Sunlit Timberline',
    2: 'Act II · Shattered Viaducts',
    3: 'Act III · Blizzard Switchbacks'
  };

  let lastMode = 'title';

  const handleRunEnd = (out: RunOutcome): void => {
    save.totalRuns++;
    save.bellBank += out.bells;

    const newlyCompleted: string[] = [];
    const checkGoal = (id: string, cond: boolean) => {
      if (cond && !save.completedGoals.includes(id)) {
        save.completedGoals.push(id);
        const def = GOALS_CATALOG.find((g) => g.id === id);
        if (def) {
          save.bellBank += def.rewardBells;
          newlyCompleted.push(`${def.title} (+${def.rewardBells} 🔔)`);
        }
      }
    };

    checkGoal('gates_3', out.gatesHit >= 3);
    checkGoal('rides_2', out.ridesUsed >= 2);

    if (out.won) {
      checkGoal('finish', true);
      checkGoal('win_1st', out.rank === 1);
      checkGoal('flawless', out.crashes === 0 && out.rescues === 0);
      checkGoal('hardcore_win', out.rank === 1 && out.difficulty === 'hardcore');
      if (out.rank === 1) save.wins++;

      const medal = computeMedal(out.rank, out.timeSec, out.difficulty);
      const medalRank = { None: 0, Bronze: 1, Silver: 2, Gold: 3, 'Solstice Crown': 4 };
      if (medalRank[medal] > medalRank[save.bestMedal]) save.bestMedal = medal;
      if (save.bestRank === null || out.rank < save.bestRank) save.bestRank = out.rank;
      if (save.bestTimeSec === null || out.timeSec < save.bestTimeSec) {
        save.bestTimeSec = Number(out.timeSec.toFixed(1));
        save.bestGhost = out.ghostSamples;
      }

      document.getElementById('v-badge')!.textContent = out.rank === 1 ? '★ SOLSTICE CHAMPION! ★' : '★ BEACON IGNITED! ★';
      document.getElementById('v-title')!.textContent = out.rank === 1 ? '1st Place Victory!' : `Finished ${ordinal(out.rank)}!`;
      document.getElementById('v-sub')!.textContent =
        out.rank === 1
          ? `Outran all 3 Rivals & survived the Act III Avalanche (${out.difficulty === 'hardcore' ? 'Hardcore' : 'Story'})!`
          : 'You reached the Great Yule Beacon — grab cliff-line boosts & upgrade skis to claim 1st!';
      document.getElementById('v-rank')!.textContent = `${ordinal(out.rank)} / 4`;
      document.getElementById('v-medal')!.textContent = medal;
      document.getElementById('v-time')!.textContent = `${out.timeSec.toFixed(1)}s`;
      document.getElementById('v-bells')!.textContent = `+${out.bells}`;
      document.getElementById('v-new-goals')!.innerHTML = newlyCompleted.length
        ? `🏆 Unlocked: ${newlyCompleted.join(' · ')}`
        : '';

      lastShareSummary = `🏔️ Nordic Dash 2.0 (${out.difficulty === 'hardcore' ? 'Frostbite Hardcore' : 'Solstice Story'}) — Finished ${ordinal(out.rank)}/4 in ${out.timeSec.toFixed(1)}s | Medal: ${medal} | 🔔 ${out.bells} Bells! Play in browser: https://sourav15mukherjee.github.io/nordic-dash/`;
    } else {
      document.getElementById('go-reason')!.textContent = out.reason;
      document.getElementById('go-dist')!.textContent = `${out.distanceM}m`;
      document.getElementById('go-bells')!.textContent = `+${out.bells}`;
    }

    writeSave(save);
    renderSaveUI();
  };

  const updateHud = (s: HudSnapshot): void => {
    hRank.textContent = `${ordinal(s.rank)} / 4`;
    hSpeed.textContent = `${s.speedKmh} km/h`;
    const gTxt = s.gradePct >= 0 ? `▼ ${s.gradePct}%` : `▲ ${Math.abs(s.gradePct)}%`;
    hGrade.textContent = gTxt;
    hGrade.style.color = s.gradePct < -3 ? '#ff9b70' : s.gradePct > 10 ? '#34e89e' : '#ffffff';
    hBells.textContent = String(s.bells);
    hLives.textContent = '♥'.repeat(Math.max(0, s.lives)) + '♡'.repeat(Math.max(0, s.maxLives - s.lives));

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

    if (s.avalancheGapM !== null && s.mode === 'playing') {
      avalancheBadge.classList.remove('hidden');
      hAvalGap.textContent = `${s.avalancheGapM}m`;
    } else {
      avalancheBadge.classList.add('hidden');
    }

    hZone.textContent = s.onViaduct ? `⚔ Sky-Viaduct · Act ${s.act}` : actNames[s.act];
    hDist.textContent = `${s.distanceM} / ${s.totalM}m`;
    hProgBar.style.width = `${(s.progress * 100).toFixed(1)}%`;
    rivalDotsEl.innerHTML = s.rivalProgress
      .map((r) => `<span class="rival-dot" title="${r.name}" style="left:${(r.progress * 100).toFixed(1)}%;background:${r.colorHex};"></span>`)
      .join('');
    btnCam.textContent = s.camView === '3p' ? 'Cam: 3rd (V)' : 'Cam: 1st (V)';

    frostVignette.classList.toggle('overdrive', s.overdrive);
    frostVignette.classList.toggle('cold', !s.overdrive && (s.flame < 28 || s.act === 3));
    speedLines.classList.toggle('active', s.mode === 'playing' && (s.speedKmh > 105 || s.overdrive || s.activeRide === 'rocket_sled'));

    if (s.mode !== lastMode) {
      lastMode = s.mode;
      pauseEl.classList.toggle('hidden', s.mode !== 'paused');
      gameOverEl.classList.toggle('hidden', s.mode !== 'gameover');
      victoryEl.classList.toggle('hidden', s.mode !== 'victory');
      titleEl.classList.toggle('hidden', s.mode !== 'title');
      const showPlayHud = s.mode === 'playing' || s.mode === 'paused';
      hudEl.style.display = showPlayHud ? 'flex' : 'none';
      progHudEl.style.display = showPlayHud ? 'block' : 'none';
    }
  };

  const controller = new FreeCarveController(
    world,
    bram,
    rivals,
    herds,
    rides,
    ghost,
    avalanche,
    camera,
    particles,
    audio,
    showPopup,
    showStoryBeat,
    updateHud,
    handleRunEnd
  );

  const launchRun = (): void => {
    controller.configureLoadout(save.difficulty, getGearDef(save.equippedGear), save.bestGhost);
    controller.startRun();
  };

  renderSaveUI();

  // Difficulty & Modal Buttons
  document.getElementById('diff-story')!.addEventListener('click', () => {
    save.difficulty = 'story'; writeSave(save); renderSaveUI();
  });
  document.getElementById('diff-hardcore')!.addEventListener('click', () => {
    save.difficulty = 'hardcore'; writeSave(save); renderSaveUI();
  });
  document.getElementById('btn-goals')!.addEventListener('click', () => goalsEl.classList.remove('hidden'));
  document.getElementById('btn-goals-close')!.addEventListener('click', () => goalsEl.classList.add('hidden'));

  document.getElementById('btn-start')!.addEventListener('click', launchRun);
  document.getElementById('btn-replay')!.addEventListener('click', launchRun);
  document.getElementById('btn-go-retry')!.addEventListener('click', launchRun);
  document.getElementById('btn-pause-retry')!.addEventListener('click', launchRun);
  document.getElementById('btn-resume')!.addEventListener('click', () => controller.resume());
  document.getElementById('btn-pause')!.addEventListener('click', () => {
    if (controller.mode === 'playing') controller.mode = 'paused';
    else if (controller.mode === 'paused') controller.mode = 'playing';
  });
  const backToTitle = () => { renderSaveUI(); controller.returnToTitle(); };
  document.getElementById('btn-pause-title')!.addEventListener('click', backToTitle);
  document.getElementById('btn-go-title')!.addEventListener('click', backToTitle);
  document.getElementById('btn-v-title')!.addEventListener('click', backToTitle);

  document.getElementById('btn-copy-score')!.addEventListener('click', () => {
    if (lastShareSummary && navigator.clipboard) {
      navigator.clipboard.writeText(lastShareSummary).then(() => showPopup('📋 COPIED RUN SUMMARY!', '#34e89e')).catch(() => {});
    }
  });

  btnCam.addEventListener('click', () => controller.toggleCamera());
  document.getElementById('btn-mute')!.addEventListener('click', (e) => {
    audio.init();
    (e.currentTarget as HTMLButtonElement).textContent = audio.toggleMute() ? '🔇' : '🔊';
  });

  // URL query param support for deterministic QA & X gameplay video capture (?s=455&autopilot=1)
  const params = new URLSearchParams(window.location.search);
  const qS = params.get('s');
  const qAuto = params.get('autopilot') === '1';
  if (qAuto) controller.autopilot = true;
  if (qS !== null && !Number.isNaN(Number(qS))) {
    launchRun();
    controller.teleportToS(Number(qS));
  } else if (qAuto) {
    launchRun();
  }

  (window as unknown as Record<string, unknown>).__nordicDebug = {
    teleportToS: (s: number) => controller.teleportToS(s),
    setAutopilot: (v: boolean) => { controller.autopilot = v; },
    getState: () => ({
      mode: controller.mode,
      s: Math.round(controller.currentS),
      lives: controller.lives,
      flame: Math.round(controller.flame),
      rank: controller.rank,
      speed: Number(controller.speed.toFixed(1)),
      totalLength: Math.round(world.spline.totalLength)
    })
  };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    pipeline.resize(window.innerWidth, window.innerHeight);
  });

  loaderEl.classList.add('hidden');
  if (qS === null && !qAuto) {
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
