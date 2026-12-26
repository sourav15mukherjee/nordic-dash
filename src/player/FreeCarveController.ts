import * as THREE from 'three';
import type { AudioEngine } from '../engine/AudioEngine';
import type { ParticlePool } from '../engine/ParticlePool';
import {
  type AvalancheWall,
  type DifficultyMode,
  type GearDef,
  getGearDef,
  type GhostRacer,
  type GhostSample
} from '../game/Progression';
import type { FjordWorld } from '../world/FjordWorld';
import type { ReindeerHerds } from '../world/ReindeerHerds';
import type { RidePickups, RideType } from '../world/RidePickups';
import type { RivalCouriers } from '../world/RivalCouriers';
import { hasViaductParapet, sampleTrailCrossSection } from '../world/TrailSpline';
import type { BramRig } from './BramRig';

export type GameMode = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';
export type CameraView = '3p' | '1p';

export interface RunOutcome {
  won: boolean;
  reason: string;
  rank: number;
  timeSec: number;
  bells: number;
  cleanLandings: number;
  crashes: number;
  rescues: number;
  gatesHit: number;
  ridesUsed: number;
  difficulty: DifficultyMode;
  distanceM: number;
  ghostSamples: GhostSample[];
}

export interface HudSnapshot {
  mode: GameMode;
  speedKmh: number;
  distanceM: number;
  totalM: number;
  progress: number;
  bells: number;
  flame: number;
  lives: number;
  maxLives: number;
  driftTier: 0 | 1 | 2;
  overdrive: boolean;
  cliffSkim: boolean;
  onViaduct: boolean;
  rescues: number;
  cleanLandings: number;
  crashes: number;
  gatesHit: number;
  timeSec: number;
  camView: CameraView;
  rank: number;
  drafting: boolean;
  act: 1 | 2 | 3;
  gradePct: number;
  activeRide: RideType;
  rideName: string;
  rideTimer: number;
  ridesUsed: number;
  rivalsOvertaken: number;
  avalancheGapM: number | null;
  gameOverReason: string;
  difficulty: DifficultyMode;
  rivalProgress: { name: string; colorHex: string; progress: number }[];
}

/**
 * Grounded, Physical Free-Carve Downhill Controller:
 * - Follows exact analytical TrailRibbon / Sky-Viaduct surface with spring-damper suspension
 *   (ZERO twitchy falling or DEM triangle-crease bouncing!)
 * - Banked uphill snow-berm & rock-wall scrape deflection (NEVER climbs mountains!)
 * - Solid viaduct stone parapet collisions synchronized with hasViaductParapet()
 * - Physical snow-tumble crash wipeout on obstacles, trees, or high-angle wall slams
 * - Real off-cliff gravity drops only at unguarded right cliff edge or open viaduct gaps
 */
export class FreeCarveController {
  public pos = new THREE.Vector3();
  public heading = 0;
  public speed = 0;
  public vy = 0;
  public airborne = false;
  public airTime = 0;
  public pitch = 0;
  public drifting = false;
  public driftCharge = 0;
  public driftTier: 0 | 1 | 2 = 0;
  public boostTimer = 0;
  public flame = 82;
  public overdriveTimer = 0;
  public cliffSkim = false;
  public fallingIntoChasm = false;
  public shieldTimer = 0;
  public crashTimer = 0;
  public onViaduct = false;

  public mode: GameMode = 'title';
  public camView: CameraView = '3p';
  public autopilot = false;
  public bells = 0;
  public rescues = 0;
  public cleanLandings = 0;
  public crashes = 0;
  public gatesHit = 0;
  public lives = 3;
  public maxLives = 3;
  public difficulty: DifficultyMode = 'story';
  public gear: GearDef = getGearDef('starter');
  public gameOverReason = '';
  public elapsedRun = 0;
  public currentS = 0;
  public rank = 4;
  public drafting = false;
  public currentAct: 1 | 2 | 3 = 1;
  public gradePct = 0;
  public activeRide: RideType = 'none';
  public rideName = '';
  public rideTimer = 0;
  public ridesUsed = 0;
  public rivalsOvertaken = 0;
  private rivalProgress: { name: string; colorHex: string; progress: number }[] = [];
  private recordedGhost: GhostSample[] = [];
  private ghostRecordAccum = 0;
  private runFinishedReported = false;

  private nearestIdx = 0;
  private lastSafeIdx = 0;
  private jumpBuffer = 0;
  private steerVisual = 0;
  private suspY = 0;
  private suspVel = 0;
  private camShake = 0;
  private camRoll = 0;
  private keys = new Set<string>();
  private touchSteer = 0;
  private puffAccum = 0;
  private skimPopupCd = 0;
  private crestLaunchCd = 0;
  private draftPopupCd = 0;
  private firedStory = new Set<string>();

  constructor(
    private world: FjordWorld,
    private bram: BramRig,
    private rivals: RivalCouriers,
    private herds: ReindeerHerds,
    private rides: RidePickups,
    private ghost: GhostRacer,
    private avalanche: AvalancheWall,
    private camera: THREE.PerspectiveCamera,
    private particles: ParticlePool,
    private audio: AudioEngine,
    private onPopup: (text: string, color: string) => void,
    private onStory: (actTitle: string, line: string) => void,
    private onHud: (snap: HudSnapshot) => void,
    private onRunEnd: (outcome: RunOutcome) => void
  ) {
    this.camera.add(this.bram.fpRig);
    this.resetToStart();

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('touchstart', this.onTouchMove, { passive: true });
    window.addEventListener('touchmove', this.onTouchMove, { passive: true });
    window.addEventListener('touchend', () => { this.touchSteer = 0; }, { passive: true });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
    this.keys.add(e.code);
    if (e.code === 'KeyV') this.toggleCamera();
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (this.mode === 'playing') this.mode = 'paused';
      else if (this.mode === 'paused') this.mode = 'playing';
    }
    if (e.code === 'KeyR' && (this.mode === 'playing' || this.mode === 'paused' || this.mode === 'gameover')) {
      this.startRun();
    }
    if (e.code === 'Space' && this.mode === 'playing' && this.crashTimer <= 0) {
      if (!this.airborne && !this.fallingIntoChasm) this.doJump();
      else this.jumpBuffer = 0.14;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onTouchMove = (e: TouchEvent): void => {
    const xNorm = (e.touches[0].clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    this.touchSteer = Math.abs(xNorm) > 0.12 ? Math.sign(xNorm) * Math.min(1, Math.abs(xNorm) * 1.4) : 0;
  };

  toggleCamera(): void {
    this.camView = this.camView === '3p' ? '1p' : '3p';
    this.bram.root.visible = this.camView === '3p';
    this.bram.fpRig.visible = this.camView === '1p' && this.mode === 'playing';
  }

  /** Deterministic QA helper to inspect any point along the 2.5km descent */
  teleportToS(s: number): void {
    const f = this.world.spline.sampleAtArcLength(s);
    const yOff = f.isViaduct ? 0.12 : sampleTrailCrossSection(0, f.halfWidth);
    this.pos.set(f.pos.x, f.pos.y + yOff, f.pos.z);
    this.heading = Math.atan2(-f.tangent.x, -f.tangent.z);
    this.vy = 0;
    this.airborne = false;
    this.airTime = 0;
    this.fallingIntoChasm = false;
    this.crashTimer = 0;
    this.nearestIdx = f.index;
    this.lastSafeIdx = Math.max(0, f.index - 4);
    this.currentS = f.s;
    this.suspY = 0;
    this.suspVel = 0;
    this.camRoll = 0;
    this.speed = Math.max(this.speed, 22);
    this.bram.root.position.copy(this.pos);
    this.bram.root.rotation.set(0, this.heading, 0);
    // Snap chase camera cleanly behind Bram so lerp doesn't fly through terrain!
    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    this.camera.up.set(0, 1, 0);
    this.camera.position.set(this.pos.x - fwdX * 8.0, this.pos.y + 3.6, this.pos.z - fwdZ * 8.0);
    this.camera.lookAt(this.pos.x + fwdX * 28, this.pos.y + 1.55, this.pos.z + fwdZ * 28);
  }

  configureLoadout(difficulty: DifficultyMode, gear: GearDef, bestGhost: GhostSample[]): void {
    this.difficulty = difficulty;
    this.gear = gear;
    this.ghost.setSamples(bestGhost);
  }

  resume(): void {
    if (this.mode === 'paused') this.mode = 'playing';
  }

  returnToTitle(): void {
    this.resetToStart();
    this.mode = 'title';
  }

  startRun(): void {
    this.audio.init();
    this.resetToStart();
    this.mode = 'playing';
    this.speed = 19;
    this.bram.fpRig.visible = this.camView === '1p';
    this.audio.startAmbient(() => this.mode === 'playing');
    this.onPopup('✦ LIGHT THE GREAT YULE BEACON! ✦', '#ffd978');
    this.firedStory.add('act1');
    this.onStory(
      'ACT I · SUNLIT TIMBERLINE',
      this.difficulty === 'hardcore'
        ? 'FROSTBITE HARDCORE: 1 Life, relentless rivals! Keep your Lantern alive and outrun the storm!'
        : 'The Solstice Bell tolls soon! Outrun the 3 rival couriers and relight the Great Yule Beacon.'
    );
  }

  resetToStart(): void {
    const f = this.world.spline.frames[4];
    const startY = f.pos.y + sampleTrailCrossSection(0, f.halfWidth);
    this.pos.set(f.pos.x, startY, f.pos.z);
    this.heading = Math.atan2(-f.tangent.x, -f.tangent.z);
    this.speed = 0;
    this.vy = 0;
    this.airborne = false;
    this.airTime = 0;
    this.pitch = 0;
    this.drifting = false;
    this.driftCharge = 0;
    this.driftTier = 0;
    this.boostTimer = 0;
    this.flame = this.gear.id === 'aurora' ? 100 : 88;
    this.maxLives = this.difficulty === 'hardcore' ? 1 : 3;
    this.lives = this.maxLives;
    this.gameOverReason = '';
    this.overdriveTimer = 0;
    this.cliffSkim = false;
    this.fallingIntoChasm = false;
    this.shieldTimer = 0;
    this.crashTimer = 0;
    this.suspY = 0;
    this.suspVel = 0;
    this.camRoll = 0;
    this.nearestIdx = f.index;
    this.lastSafeIdx = f.index;
    this.currentS = f.s;
    this.bells = 0;
    this.rescues = 0;
    this.cleanLandings = 0;
    this.crashes = 0;
    this.gatesHit = 0;
    this.elapsedRun = 0;
    this.rank = 4;
    this.drafting = false;
    this.currentAct = 1;
    this.gradePct = 0;
    this.activeRide = 'none';
    this.rideName = '';
    this.rideTimer = 0;
    this.ridesUsed = 0;
    this.rivalsOvertaken = 0;
    this.crestLaunchCd = 0;
    this.draftPopupCd = 0;
    this.recordedGhost = [];
    this.ghostRecordAccum = 0;
    this.runFinishedReported = false;
    this.firedStory.clear();

    for (const b of this.world.props.bells) { b.collected = false; b.mesh.visible = true; }
    for (const o of this.world.props.obstacles) { o.smashed = false; o.mesh.visible = true; }
    for (const g of this.world.props.boostGates) { g.triggered = false; }
    this.rivals.reset();
    this.herds.reset();
    this.rides.reset();
    this.avalanche.reset();
    this.bram.root.position.copy(this.pos);
    this.bram.root.rotation.set(0, this.heading, 0);
  }

  private doJump(): void {
    this.airborne = true;
    this.airTime = 0;
    const mountBonus = this.activeRide === 'reindeer_mount' ? 1.35 : (this.activeRide === 'glider_cloak' ? 1.15 : 1.0);
    this.vy = (13.8 + this.speed * 0.12) * mountBonus;
    this.jumpBuffer = 0;
    this.suspVel = 2.0;
    this.audio.playJump();
  }

  private triggerCrash(reason: string): void {
    if (this.crashTimer > 0 || this.shieldTimer > 0 || this.mode !== 'playing') return;
    this.crashTimer = 1.3;
    this.crashes++;
    this.drifting = false;
    this.driftCharge = 0;
    this.driftTier = 0;
    this.camShake = 0.72;
    const flamePenalty = this.difficulty === 'hardcore' ? 34 : 24;
    this.flame = Math.max(0, this.flame - flamePenalty);
    this.audio.playFelt(45, 0.09, 0.6);
    this.onPopup(`💥 ${reason} (-${flamePenalty}% FLAME)`, '#ff7676');
    this.particles.spawnBurst(this.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xffffff, 22, 9);
    if (this.flame <= 0) {
      this.triggerGameOver('LANTERN EXTINGUISHED — FROZEN ON THE RIDGE');
    }
  }

  private triggerGameOver(reason: string): void {
    if (this.mode !== 'playing') return;
    this.mode = 'gameover';
    this.gameOverReason = reason;
    this.audio.playFelt(38, 0.14, 0.8);
    this.reportRunEnd(false, reason);
  }

  private reportRunEnd(won: boolean, reason: string): void {
    if (this.runFinishedReported) return;
    this.runFinishedReported = true;
    this.onRunEnd({
      won,
      reason,
      rank: this.rank,
      timeSec: this.elapsedRun,
      bells: this.bells,
      cleanLandings: this.cleanLandings,
      crashes: this.crashes,
      rescues: this.rescues,
      gatesHit: this.gatesHit,
      ridesUsed: this.ridesUsed,
      difficulty: this.difficulty,
      distanceM: Math.round(this.currentS),
      ghostSamples: this.recordedGhost
    });
  }

  private triggerBoost(power: number, label: string, color: string): void {
    this.boostTimer = Math.max(this.boostTimer, power);
    this.speed = Math.min(46, this.speed + 6.5 + power * 2.0);
    this.camShake = 0.25;
    this.flame = Math.min(100, this.flame + 14);
    this.audio.playBoost();
    this.onPopup(label, color);
    this.particles.spawnBurst(this.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x7de2ff, 12, 6);
  }

  private stokeFlame(amount: number): void {
    if (this.overdriveTimer > 0) return;
    this.flame = Math.min(100, this.flame + amount);
    if (this.flame >= 100) {
      this.overdriveTimer = this.gear.overdriveDur;
      this.speed = Math.min(54, this.speed + 7);
      this.audio.playFanfare();
      this.onPopup('✦ AURORA OVERDRIVE! ✦', '#34e89e');
      this.particles.spawnBurst(this.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x34e89e, 18, 7);
    }
  }

  update(dt: number, elapsed: number): void {
    for (const b of this.world.props.bells) {
      if (b.collected) continue;
      b.mesh.rotation.y = elapsed * 2.1 + b.pos.z * 0.05;
      b.mesh.rotation.z = Math.sin(elapsed * 4.2 + b.pos.x) * 0.18;
    }

    if (this.mode === 'title') {
      const f = this.world.spline.frames[4];
      const sway = Math.sin(elapsed * 0.35) * 1.8;
      this.camera.up.set(0, 1, 0);
      this.camera.position.set(
        f.pos.x - f.tangent.x * 8.5 + f.right.x * (2.6 + sway),
        f.pos.y + 4.1,
        f.pos.z - f.tangent.z * 8.5 + f.right.z * (2.6 + sway)
      );
      this.camera.lookAt(
        f.pos.x + f.tangent.x * 52 + f.right.x * 8,
        f.pos.y - 3.5,
        f.pos.z + f.tangent.z * 52 + f.right.z * 8
      );
      this.bram.root.position.copy(this.pos);
      this.bram.root.rotation.set(0, this.heading, 0);
      this.bram.fpRig.visible = false;
      this.bram.update(elapsed, 6, 0, false, false, 0, 0.85, false, 0, false, 0);
      this.audio.updateContinuous(0.15, false, false, false);
      this.emitHud();
      return;
    }

    if (this.mode === 'paused' || this.mode === 'victory' || this.mode === 'gameover') {
      this.audio.updateContinuous(0.1, false, false, false);
      if (this.mode === 'victory') {
        const bp = this.world.viaducts.beaconPos;
        const ang = elapsed * 0.35;
        this.camera.position.set(bp.x + Math.sin(ang) * 32, bp.y + 18, bp.z + Math.cos(ang) * 32);
        this.camera.lookAt(bp.x, bp.y + 16, bp.z);
        this.bram.fpRig.visible = false;
      }
      this.emitHud();
      return;
    }

    // --- ACTIVE PLAYING ---
    this.elapsedRun += dt;
    if (this.jumpBuffer > 0) this.jumpBuffer -= dt;
    if (this.shieldTimer > 0) this.shieldTimer -= dt;
    if (this.boostTimer > 0) this.boostTimer -= dt;
    if (this.skimPopupCd > 0) this.skimPopupCd -= dt;
    if (this.crestLaunchCd > 0) this.crestLaunchCd -= dt;
    if (this.draftPopupCd > 0) this.draftPopupCd -= dt;

    if (this.rideTimer > 0) {
      this.rideTimer -= dt;
      if (this.rideTimer <= 0) {
        this.activeRide = 'none';
        this.rideName = '';
        this.onPopup('✦ BACK ON NORDIC SKIS', '#c8e4ff');
      }
    }

    // 3-Act Story Chronicle Beats
    this.checkStoryBeats();

    // Suspension spring-damper recovery
    const springF = -this.suspY * 140 - this.suspVel * 16;
    this.suspVel += springF * dt;
    this.suspY = THREE.MathUtils.clamp(this.suspY + this.suspVel * dt, -0.45, 0.25);

    // Handle active Crash Wipeout state!
    if (this.crashTimer > 0) {
      this.crashTimer -= dt;
      this.speed = Math.max(0, this.speed - 22 * dt);
      const fwdX = -Math.sin(this.heading);
      const fwdZ = -Math.cos(this.heading);
      this.pos.x += fwdX * this.speed * dt;
      this.pos.z += fwdZ * this.speed * dt;
      const cs = this.world.sampleSurface(this.pos.x, this.pos.z, this.nearestIdx);
      this.nearestIdx = cs.nearestFrameIndex;
      if (cs.onTrail) this.pos.y = cs.height;

      const prog = 1 - Math.max(0, this.crashTimer) / 1.3;
      this.bram.root.position.copy(this.pos);
      this.bram.root.rotation.set(0, this.heading, 0);
      this.bram.update(elapsed, this.speed, 0, false, false, 0, this.flame / 100, false, 0, false, prog);
      this.particles.spawnPuff(this.pos.clone().add(new THREE.Vector3(0, 0.25, 0)), new THREE.Vector3(0, 1.4, 0), 1.3);

      // Stand back up cleanly centered on trail when crash finishes!
      if (this.crashTimer <= 0) {
        const fSafe = this.world.spline.frames[this.nearestIdx];
        const yOff = fSafe.isViaduct ? 0.12 : sampleTrailCrossSection(0, fSafe.halfWidth);
        this.pos.set(fSafe.pos.x, fSafe.pos.y + yOff, fSafe.pos.z);
        this.heading = Math.atan2(-fSafe.tangent.x, -fSafe.tangent.z);
        this.speed = 16;
        this.shieldTimer = 2.0;
      }
      this.updateCamera(dt, fwdX, fwdZ);
      this.audio.updateContinuous(0.1, false, false, false);
      this.emitHud();
      return;
    }

    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    let steerInput = (left ? -1 : 0) + (right ? 1 : 0) || this.touchSteer;
    let driftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || (!this.airborne && this.keys.has('KeyS'));
    const brakeHeld = !this.airborne && (this.keys.has('KeyS') || this.keys.has('ArrowDown')) && steerInput === 0;
    let tuckHeld = !this.airborne && (this.keys.has('KeyW') || this.keys.has('ArrowUp'));

    // Optional cinematic autopilot (?autopilot=1) for recording smooth X gameplay trailers
    if (this.autopilot) {
      const fAhead = this.world.spline.sampleAtArcLength(this.currentS + 22);
      const targetLat = Math.sin(this.currentS * 0.015) * 2.2;
      const aimX = fAhead.pos.x + fAhead.right.x * targetLat;
      const aimZ = fAhead.pos.z + fAhead.right.z * targetLat;
      const desiredYaw = Math.atan2(-(aimX - this.pos.x), -(aimZ - this.pos.z));
      let diff = desiredYaw - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      steerInput = THREE.MathUtils.clamp(-diff * 2.2, -1, 1);
      driftHeld = Math.abs(diff) > 0.22;
      tuckHeld = Math.abs(diff) < 0.14;
    }

    this.steerVisual = THREE.MathUtils.lerp(this.steerVisual, steerInput, dt * 10);

    // Carving & 2-Tier Counter-Steer Drift Boost (Rocket Sled has wider, heavier steering!)
    const steerScale = this.activeRide === 'rocket_sled' ? 0.78 : (this.activeRide === 'reindeer_mount' ? 1.12 : 1.0);
    const wasDrifting = this.drifting;
    this.drifting = !this.airborne && !this.fallingIntoChasm && driftHeld && Math.abs(steerInput) > 0.1 && this.speed > 13;
    if (this.drifting) {
      this.heading -= steerInput * 1.55 * steerScale * dt;
      this.driftCharge = Math.min(2.2, this.driftCharge + dt * this.gear.driftBonus);
      this.driftTier = this.driftCharge > 1.35 ? 2 : this.driftCharge > 0.55 ? 1 : 0;
      this.stokeFlame(dt * 9);
    } else {
      if (wasDrifting && this.driftTier > 0) {
        if (this.driftTier === 2) this.triggerBoost(1.75, '⚡ GOLD DRIFT BOOST!', '#ffd978');
        else this.triggerBoost(1.05, '✦ DRIFT BOOST!', '#7de2ff');
      }
      this.driftCharge = 0;
      this.driftTier = 0;
      this.heading -= steerInput * 1.18 * steerScale * dt;
    }

    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);

    const surf = this.world.sampleSurface(this.pos.x, this.pos.z, this.nearestIdx);
    this.nearestIdx = surf.nearestFrameIndex;
    this.onViaduct = surf.isViaduct;
    this.currentS = surf.s;
    this.currentAct = surf.act;
    this.gradePct = Math.round(surf.grade * 100);

    // Smooth downhill curve flow assist on the trail
    if (surf.onTrail && !this.fallingIntoChasm) {
      this.lastSafeIdx = Math.max(0, this.nearestIdx - 6);
      const trackYaw = Math.atan2(-surf.tangent.x, -surf.tangent.z);
      let yawDiff = trackYaw - this.heading;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      this.heading += yawDiff * Math.min(1, dt * (this.drifting ? 0.55 : 0.95));
    }

    // Authentic Alpine Slope-Momentum Physics (steep plunges accelerate, uphill crests drain!)
    const slopeTanY = surf.grade; // + = downhill plunge, - = uphill climb
    let downhillAccel = slopeTanY >= 0 ? slopeTanY * 42.0 : slopeTanY * 38.0;
    if (slopeTanY < 0 && (this.activeRide === 'reindeer_mount' || this.activeRide === 'rocket_sled')) {
      downhillAccel *= 0.12; // Reindeer & Rocket Sled power right up steep climbs!
    }
    downhillAccel = THREE.MathUtils.clamp(downhillAccel, -16, 24);

    const rideSpeedBonus = this.activeRide === 'rocket_sled' ? 12 : (this.activeRide === 'reindeer_mount' ? 4 : 0);
    const draftBonus = this.drafting ? 5.5 : 0;
    const baseCruise = ((tuckHeld ? 35 : (brakeHeld ? 13 : 26)) + rideSpeedBonus + draftBonus) * this.gear.speedBonus;
    const overdriveBonus = this.overdriveTimer > 0 ? 10 : 0;
    const minSpeed = this.boostTimer > 0 ? 38 : (14 + overdriveBonus + (this.activeRide === 'rocket_sled' ? 14 : 0));
    const maxSpeed = (this.activeRide === 'rocket_sled' ? 56 : 50) * this.gear.speedBonus;

    this.speed += (downhillAccel + (baseCruise - this.speed) * 0.46) * dt;
    if (this.speed < minSpeed && !brakeHeld && !this.fallingIntoChasm) {
      this.speed = THREE.MathUtils.lerp(this.speed, minSpeed, dt * 1.4);
    }
    this.speed = THREE.MathUtils.clamp(this.speed, 10, maxSpeed);

    // Move horizontally
    const stepX = -Math.sin(this.heading) * this.speed * dt;
    const stepZ = -Math.cos(this.heading) * this.speed * dt;
    this.pos.x += stepX;
    this.pos.z += stepZ;

    const nextSurf = this.world.sampleSurface(this.pos.x, this.pos.z, this.nearestIdx);
    const trackYaw = Math.atan2(-nextSurf.tangent.x, -nextSurf.tangent.z);
    let impactYaw = this.heading - trackYaw;
    while (impactYaw > Math.PI) impactYaw -= Math.PI * 2;
    while (impactYaw < -Math.PI) impactYaw += Math.PI * 2;

    // --- PHYSICAL BOUNDARIES: NO CLIMBING MOUNTAINS & SOLID PARAPETS! ---
    if (nextSurf.isViaduct || (this.world.spline.frames[nextSurf.nearestFrameIndex].isViaduct && Math.abs(nextSurf.lateral) < nextSurf.halfWidth + 2.5)) {
      for (const side of [-1, 1] as const) {
        const edge = nextSurf.halfWidth - 0.25;
        if (side * nextSurf.lateral > edge) {
          if (hasViaductParapet(nextSurf.localIdx, side)) {
            // Solid stone parapet wall scrape & deflect!
            const fNow = this.world.spline.sampleAtArcLength(nextSurf.s);
            this.pos.x = fNow.pos.x + fNow.right.x * side * edge;
            this.pos.z = fNow.pos.z + fNow.right.z * side * edge;
            this.heading = trackYaw + side * 0.08;
            this.speed *= 0.88;
            this.camShake = Math.max(this.camShake, 0.22);
            this.particles.spawnBurst(this.pos.clone().add(new THREE.Vector3(0, 0.7, 0)), 0xffcf70, 4, 5);
          } else if (Math.abs(nextSurf.lateral) > nextSurf.halfWidth + 0.55) {
            // Open crumbled viaduct gap -> real chasm drop!
            this.fallingIntoChasm = true;
            this.airborne = true;
          }
        }
      }
    } else {
      // Non-viaduct LEFT uphill snow-berm & mountain rock wall!
      if (nextSurf.lateral < -nextSurf.halfWidth * 0.78) {
        const fNow = this.world.spline.sampleAtArcLength(nextSurf.s);
        // Banked snow-berm gently steers Bram back onto the trail!
        this.heading -= 1.35 * dt;
        const maxLeft = -nextSurf.halfWidth - 1.35;
        if (nextSurf.lateral < maxLeft) {
          if (Math.abs(impactYaw) > 0.62 && this.speed > 20) {
            this.pos.x = fNow.pos.x + fNow.right.x * (maxLeft + 0.5);
            this.pos.z = fNow.pos.z + fNow.right.z * (maxLeft + 0.5);
            this.triggerCrash('CRASHED INTO CLIFF!');
          } else {
            // Smooth wall-scrape deflection parallel to trail
            this.pos.x = fNow.pos.x + fNow.right.x * maxLeft;
            this.pos.z = fNow.pos.z + fNow.right.z * maxLeft;
            this.heading = trackYaw - 0.06;
            this.speed *= 0.84;
            this.particles.spawnPuff(this.pos.clone(), new THREE.Vector3(0, 1.5, 0), 1.35);
          }
        }
      } else if (nextSurf.lateral > nextSurf.halfWidth + 0.85) {
        // Sheer RIGHT Geirangerfjord cliff drop-off!
        this.fallingIntoChasm = true;
        this.airborne = true;
      }
    }

    // Re-query surface after boundary clamps
    const finalSurf = this.world.sampleSurface(this.pos.x, this.pos.z, this.nearestIdx);

    // Jump Ramp Kickers
    if (!this.airborne && !this.fallingIntoChasm) {
      for (const r of this.world.props.ramps) {
        const dx = this.pos.x - r.pos.x;
        const dz = this.pos.z - r.pos.z;
        if (dx * dx + dz * dz < 10.5) {
          const along = dx * r.tangent.x + dz * r.tangent.z;
          const across = Math.abs(dx * r.right.x + dz * r.right.z);
          if (along > -1.8 && along < 2.2 && across < r.halfWidth) {
            this.airborne = true;
            this.airTime = 0;
            this.vy = 18.2 + this.speed * 0.14;
            this.audio.playBoost();
            this.onPopup('🚀 BIG AIR!', '#7de2ff');
          }
        }
      }
    }

    // Natural Hilltop Crest Launch! (high speed over a convex ridge launches into real airtime!)
    if (!this.airborne && !this.fallingIntoChasm && !finalSurf.isViaduct && this.crestLaunchCd <= 0) {
      if (finalSurf.crestCurve > 0.055 && this.speed > 26) {
        this.airborne = true;
        this.airTime = 0;
        this.crestLaunchCd = 2.4;
        const gliderLift = this.activeRide === 'glider_cloak' ? 1.3 : 1.0;
        this.vy = (8.8 + this.speed * 0.14) * gliderLift;
        this.audio.playJump();
        this.onPopup('⛰ CREST AIR!', '#88e8ff');
      }
    }

    // Grounded Spring-Damper vs. Real Airborne Freefall (Para-Cloak Glider lowers gravity!)
    if (this.airborne || this.fallingIntoChasm) {
      this.airTime += dt;
      const isGliding = this.activeRide === 'glider_cloak' && !this.fallingIntoChasm;
      this.vy -= (isGliding ? 9.5 : 29.0) * dt;
      if (isGliding && this.vy < -4.5) this.vy = -4.5;
      this.pos.y += this.vy * dt;

      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.pitch = Math.min(0.45, this.pitch + dt * 2.2);
      else if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.pitch = Math.max(-0.5, this.pitch - dt * 2.2);
      else this.pitch = THREE.MathUtils.lerp(this.pitch, Math.atan2(this.vy, this.speed) * 0.6, dt * 3);

      const trailRefY = this.world.spline.frames[this.nearestIdx].pos.y;
      if (this.pos.y < trailRefY - 26 || this.pos.y < 6) {
        this.rescueToSafeAnchor();
      } else if (!this.fallingIntoChasm && this.airTime > 0.12 && this.vy < 0 && this.pos.y <= finalSurf.height) {
        const slopePitch = Math.atan2(slopeTanY, 1.0);
        const pitchErr = Math.abs(this.pitch - slopePitch);
        this.pos.y = finalSurf.height;
        this.vy = 0;
        this.airborne = false;
        this.suspVel = -5.5; // Crisp knee-compression landing dip!
        this.particles.spawnPuff(this.pos.clone(), new THREE.Vector3(0, 1.1, 0), 1.7);
        if (pitchErr < 0.30) {
          this.cleanLandings++;
          this.stokeFlame(16);
          this.speed = Math.min(48, this.speed + 6.0);
          this.audio.playCleanLand();
          this.onPopup('✦ CLEAN LANDING +25%!', '#34e89e');
        }
        if (this.jumpBuffer > 0) this.doJump();
      }
    } else {
      // Locked smoothly onto exact analytical trail/viaduct surface (ZERO twitchy bounces!)
      this.pos.y = finalSurf.height;
      this.vy = 0;
      this.pitch = slopeTanY * 0.62;
    }

    // --- Trail Obstacle & Forest Tree Collisions ---
    const clearance = this.pos.y - finalSurf.height;
    for (const obs of this.world.props.obstacles) {
      if (obs.smashed) continue;
      const dx = this.pos.x - obs.pos.x;
      const dz = this.pos.z - obs.pos.z;
      if (dx * dx + dz * dz > 16) continue;
      const along = Math.abs(dx * obs.tangent.x + dz * obs.tangent.z);
      const across = Math.abs(dx * obs.right.x + dz * obs.right.z);
      if (along < obs.halfLen + 0.45 && across < obs.halfWidth + 0.35) {
        if (obs.kind === 'log' && clearance > 0.58) continue; // Clean jump over fallen log!
        const canSmash =
          (this.overdriveTimer > 0 || this.activeRide === 'rocket_sled' || this.activeRide === 'reindeer_mount') &&
          obs.kind !== 'boulder';
        if (canSmash) {
          obs.smashed = true; obs.mesh.visible = false;
          this.bells += 3; this.camShake = 0.25;
          this.audio.playBell(this.bells);
          this.onPopup(this.overdriveTimer > 0 ? '✦ +3 OVERDRIVE SMASH!' : '💥 +3 RIDE SMASH!', '#34e89e');
          this.particles.spawnBurst(obs.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x34e89e, 14, 7);
          continue;
        }
        obs.smashed = obs.kind !== 'boulder';
        if (obs.smashed) obs.mesh.visible = false;
        this.triggerCrash(obs.kind === 'log' ? 'CLIPPED A PINE LOG!' : obs.kind === 'boulder' ? 'HIT A BOULDER!' : 'SMASHED CRATES!');
        break;
      }
    }

    // Nearby tree trunk colliders
    for (const tr of this.world.props.treeColliders) {
      const dx = this.pos.x - tr.x;
      const dz = this.pos.z - tr.z;
      const rSum = tr.radius + 0.45;
      if (dx * dx + dz * dz < rSum * rSum) {
        this.triggerCrash('HIT A SPRUCE TREE!');
        break;
      }
    }

    // Cliff-Skimming fuel reward
    this.cliffSkim = !this.airborne && !this.fallingIntoChasm && finalSurf.cliffDist < 1.5;
    if (this.cliffSkim) {
      this.stokeFlame(dt * 22);
      if (this.skimPopupCd <= 0) {
        this.skimPopupCd = 1.6;
        this.onPopup('🔥 CLIFF SKIM!', '#ffaa44');
        this.particles.spawnBurst(this.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 0xffaa44, 5, 5);
      }
    }

    // Lantern Flame drain & Overdrive countdown (hitting 0% = REAL GAME OVER!)
    if (this.overdriveTimer > 0) {
      this.overdriveTimer -= dt;
      this.flame = Math.max(0, (this.overdriveTimer / this.gear.overdriveDur) * 100);
      if (this.overdriveTimer <= 0) this.flame = 52;
    } else {
      const baseDrain = (this.difficulty === 'hardcore' ? 4.6 : 3.3) * this.gear.flameDrainMult;
      const blizzardDrain = this.currentAct === 3 ? 1.2 : 0;
      this.flame = Math.max(0, this.flame - dt * (baseDrain + blizzardDrain));
      if (this.flame <= 0) {
        this.triggerGameOver('LANTERN EXTINGUISHED — FROZEN IN THE FJORD');
        this.emitHud();
        return;
      }
    }

    // Collect Yule Bells
    for (const b of this.world.props.bells) {
      if (b.collected) continue;
      if (this.pos.distanceToSquared(b.pos) < 12.0) {
        b.collected = true; b.mesh.visible = false;
        this.bells++; this.stokeFlame(7);
        this.audio.playBell(this.bells);
        this.particles.spawnBurst(b.pos, 0xffd978, 6, 5);
      }
    }

    // Risk-Reward Cliff-Edge Boost Gates
    for (const gate of this.world.props.boostGates) {
      if (gate.triggered) continue;
      if (this.pos.distanceToSquared(gate.pos) < 12.5) {
        gate.triggered = true;
        this.gatesHit++;
        this.bells += 3;
        this.stokeFlame(18);
        this.triggerBoost(1.65, gate.label, '#34e89e');
        this.audio.playBell(this.bells);
      }
    }

    // Risk-Reward Nordic Ride Pickups
    const pickedRide = this.rides.update(elapsed, this.pos);
    if (pickedRide) {
      this.activeRide = pickedRide.type;
      this.rideName = pickedRide.name;
      this.rideTimer = pickedRide.duration;
      this.ridesUsed++;
      this.stokeFlame(16);
      this.audio.playFanfare();
      this.onPopup(`✦ ${pickedRide.name}: ${pickedRide.tagline}`, pickedRide.colorHex);
      this.particles.spawnBurst(pickedRide.pos, 0xffd978, 18, 9);
    }

    // AI Rival Couriers (Rank, Slipstream Drafting, Overtake Callouts & Banter!)
    const rivalRes = this.rivals.update(dt, elapsed, this.pos, this.currentS, this.mode === 'playing', this.difficulty);
    this.rank = rivalRes.rank;
    this.drafting = rivalRes.drafting;
    this.rivalProgress = rivalRes.rivalProgress;
    if (this.drafting) {
      this.stokeFlame(dt * 14);
      if (this.draftPopupCd <= 0) {
        this.draftPopupCd = 2.2;
        this.onPopup('💨 SLIPSTREAM DRAFT!', '#7de2ff');
      }
    }
    if (rivalRes.overtakenName) {
      this.rivalsOvertaken++;
      this.stokeFlame(14);
      this.audio.playCleanLand();
      this.onPopup(`⚔ OVERTOOK ${rivalRes.overtakenName.toUpperCase()}!`, '#ffd978');
      if (rivalRes.overtakenBanter) {
        this.onStory('RIVAL BANTER', rivalRes.overtakenBanter);
      }
    }

    // Personal Best Ghost Racer & sample recording
    this.ghost.update(this.elapsedRun, this.mode === 'playing');
    this.ghostRecordAccum += dt;
    if (this.ghostRecordAccum >= 0.28) {
      this.ghostRecordAccum = 0;
      this.recordedGhost.push({
        t: Number(this.elapsedRun.toFixed(2)),
        s: Number(this.currentS.toFixed(1)),
        lat: Number(finalSurf.lateral.toFixed(2)),
        y: Number(this.pos.y.toFixed(2))
      });
    }

    // Act III Avalanche Chase Finale (triggers in final ~520m!)
    if (this.currentS > this.world.spline.totalLength - 540 && !this.avalanche.active) {
      this.avalanche.triggerAt(this.currentS - 55);
      this.camShake = Math.max(this.camShake, 0.55);
      this.onStory('⚠ AVALANCHE UNLEASHED!', 'The glacier shelf collapsed behind you — DO NOT STALL! Outrun the wall of snow to the Beacon!');
    }
    if (this.avalanche.active) {
      this.avalanche.update(dt, elapsed, this.difficulty);
      if (this.avalanche.s >= this.currentS - 3.0) {
        this.triggerGameOver('BURIED BY THE ACT III AVALANCHE');
        this.emitHud();
        return;
      }
    }

    // Boids Arctic Reindeer Herds
    const herdRes = this.herds.update(dt, elapsed, this.pos, this.currentS, (x, z) => this.world.sampleTerrainHeight(x, z));
    if (herdRes.grazed) {
      this.stokeFlame(12);
      this.bells += 2;
      this.audio.playBell(this.bells);
      this.onPopup('🦌 HERD WEAVE! +12 FLAME', '#ffd978');
    }
    if (herdRes.collided && this.activeRide !== 'reindeer_mount' && this.overdriveTimer <= 0) {
      this.triggerCrash('BUMPED A REINDEER!');
    }

    // Snow roostertail spray
    this.puffAccum += dt;
    const rate = this.drifting ? 0.03 : 0.072;
    if (!this.airborne && this.puffAccum >= rate) {
      this.puffAccum = 0;
      const back = this.pos.clone().add(new THREE.Vector3(-fwdX * 0.9, 0.15, -fwdZ * 0.9));
      const sprayVel = new THREE.Vector3(-fwdX * 2.8 + (Math.random() - 0.5) * 2.2, 1.3 + Math.random() * 1.2, -fwdZ * 2.8);
      this.particles.spawnPuff(back, sprayVel, this.drifting ? 1.45 : 0.8, this.driftTier === 2 ? 0xffdf99 : 0xeef6ff);
    }

    // Great Yule Beacon Ignition!
    if (this.currentS >= this.world.spline.totalLength - 26) {
      this.mode = 'victory';
      this.world.viaducts.beaconLight.intensity = 65;
      (this.world.viaducts.beaconBeam.material as THREE.MeshBasicMaterial).opacity = 0.65;
      this.audio.playFanfare();
      this.onPopup('★ GREAT YULE BEACON LIT! ★', '#34e89e');
      this.particles.spawnBurst(this.world.viaducts.beaconPos.clone().add(new THREE.Vector3(0, 26, 0)), 0xffd978, 36, 16);
      this.reportRunEnd(true, 'GREAT YULE BEACON IGNITED');
    }

    // Update articulated Bram rig
    this.bram.root.position.copy(this.pos);
    this.bram.root.rotation.set(0, this.heading, 0);
    this.bram.update(
      elapsed,
      this.speed,
      this.steerVisual,
      this.drifting,
      this.airborne,
      this.pitch,
      this.flame / 100,
      this.shieldTimer > 0,
      this.suspY,
      tuckHeld,
      0,
      this.activeRide
    );

    this.updateCamera(dt, fwdX, fwdZ);
    const speedNorm = THREE.MathUtils.clamp((this.speed - 14) / 34, 0, 1);
    this.audio.updateContinuous(speedNorm, this.drifting, this.cliffSkim, this.fallingIntoChasm);
    this.emitHud();
  }

  private updateCamera(dt: number, fwdX: number, fwdZ: number): void {
    if (this.camShake > 0) this.camShake = Math.max(0, this.camShake - dt * 1.8);
    const speedNorm = THREE.MathUtils.clamp((this.speed - 14) / 34, 0, 1);
    const targetFov = (this.camView === '1p' ? 76 : 62) + speedNorm * 13 + (this.boostTimer > 0 ? 5 : 0);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, dt * 4);
    this.camera.updateProjectionMatrix();

    this.camera.up.set(0, 1, 0);
    if (this.camView === '1p') {
      this.camRoll = THREE.MathUtils.lerp(this.camRoll, -this.steerVisual * 0.075, dt * 8);
      this.camera.position.set(this.pos.x, this.pos.y + 1.82 + this.suspY * 0.45, this.pos.z);
      this.camera.lookAt(this.pos.x + fwdX * 32, this.pos.y + 1.5 + this.pitch * 12, this.pos.z + fwdZ * 32);
      this.camera.rotateZ(this.camRoll);
    } else {
      const camBack = 7.4 + speedNorm * 1.2;
      const desired = new THREE.Vector3(
        this.pos.x - fwdX * camBack,
        this.pos.y + 3.45 + this.suspY * 0.5,
        this.pos.z - fwdZ * camBack
      );
      this.camera.position.lerp(desired, Math.min(1, dt * 9));
      if (this.camShake > 0) {
        this.camera.position.x += (Math.random() - 0.5) * this.camShake * 0.45;
        this.camera.position.y += (Math.random() - 0.5) * this.camShake * 0.35;
      }
      this.camRoll = THREE.MathUtils.lerp(this.camRoll, -this.steerVisual * 0.045, dt * 8);
      this.camera.lookAt(this.pos.x + fwdX * 28, this.pos.y + 1.55, this.pos.z + fwdZ * 28);
      this.camera.rotateZ(this.camRoll);
    }
  }

  private rescueToSafeAnchor(): void {
    this.lives--;
    if (this.lives <= 0) {
      this.triggerGameOver('FELL INTO THE GEIRANGERFJORD CHASM');
      return;
    }
    const safe = this.world.spline.frames[Math.max(0, this.lastSafeIdx)];
    const yOff = safe.isViaduct ? 0.12 : sampleTrailCrossSection(0, safe.halfWidth);
    this.pos.set(safe.pos.x, safe.pos.y + yOff + 0.6, safe.pos.z);
    this.heading = Math.atan2(-safe.tangent.x, -safe.tangent.z);
    this.vy = 0;
    this.speed = 18;
    this.airborne = false;
    this.airTime = 0;
    this.fallingIntoChasm = false;
    this.shieldTimer = 2.0;
    this.flame = Math.max(15, this.flame - 18);
    this.rescues++;
    this.audio.playRescue();
    this.onPopup(`🪝 ROPE-BELL RESCUE! (${this.lives} ${this.lives === 1 ? 'LIFE' : 'LIVES'} LEFT)`, '#ffd978');
    this.particles.spawnBurst(this.pos, 0xffd978, 16, 7);
  }

  private checkStoryBeats(): void {
    const fire = (key: string, title: string, line: string) => {
      if (this.firedStory.has(key)) return;
      this.firedStory.add(key);
      this.onStory(title, line);
    };
    if (this.currentS > 8) {
      fire('act1', 'ACT I · SUNLIT TIMBERLINE', 'The Solstice Bell tolls soon! Outrun the rival couriers and relight the Great Yule Beacon.');
    }
    if (this.currentS > 720) {
      fire('act2', 'ACT II · SHATTERED VIADUCTS', 'Twilight falls across the Dwarven sky-bridges. Skim the fjord rim & weave past wild reindeer herds!');
    }
    if (this.currentS > 1360) {
      fire('plunge', 'THE GLACIER PLUNGE', 'Steep ice chute ahead! Carry every knot of speed into the Summit Ridge climb.');
    }
    if (this.currentS > 1680) {
      fire('act3', 'ACT III · BLIZZARD SWITCHBACKS', 'The polar storm erupts! Freya is sprinting for the Beacon — hold your line under the aurora!');
    }
    if (this.currentS > this.world.spline.totalLength - 320) {
      fire('final', 'FINAL SPRINT · GREAT YULE BEACON', '300 meters to the Beacon Plaza! Launch off the final Yule Crest to claim the Solstice Crown!');
    }
  }

  private emitHud(): void {
    const avalancheGapM = this.avalanche.active ? Math.max(0, Math.round(this.currentS - this.avalanche.s)) : null;
    this.onHud({
      mode: this.mode,
      speedKmh: Math.round(this.speed * 2.85),
      distanceM: Math.round(this.currentS),
      totalM: Math.round(this.world.spline.totalLength),
      progress: Math.min(1, this.currentS / Math.max(1, this.world.spline.totalLength)),
      bells: this.bells,
      flame: Math.round(this.flame),
      lives: this.lives,
      maxLives: this.maxLives,
      driftTier: this.driftTier,
      overdrive: this.overdriveTimer > 0,
      cliffSkim: this.cliffSkim,
      onViaduct: this.onViaduct,
      rescues: this.rescues,
      cleanLandings: this.cleanLandings,
      crashes: this.crashes,
      gatesHit: this.gatesHit,
      timeSec: this.elapsedRun,
      camView: this.camView,
      rank: this.rank,
      drafting: this.drafting,
      act: this.currentAct,
      gradePct: this.gradePct,
      activeRide: this.activeRide,
      rideName: this.rideName,
      rideTimer: this.rideTimer,
      ridesUsed: this.ridesUsed,
      rivalsOvertaken: this.rivalsOvertaken,
      avalancheGapM,
      gameOverReason: this.gameOverReason,
      difficulty: this.difficulty,
      rivalProgress: this.rivalProgress
    });
  }
}
