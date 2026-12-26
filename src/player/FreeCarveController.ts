import * as THREE from 'three';
import type { AudioEngine } from '../engine/AudioEngine';
import type { ParticlePool } from '../engine/ParticlePool';
import type { FjordWorld } from '../world/FjordWorld';
import type { BramRig } from './BramRig';

export type GameMode = 'title' | 'playing' | 'paused' | 'victory';
export type CameraView = '3p' | '1p';

export interface HudSnapshot {
  mode: GameMode;
  speedKmh: number;
  distanceM: number;
  totalM: number;
  progress: number;
  bells: number;
  flame: number; // 0..100
  driftTier: 0 | 1 | 2;
  overdrive: boolean;
  cliffSkim: boolean;
  onViaduct: boolean;
  rescues: number;
  cleanLandings: number;
  timeSec: number;
  camView: CameraView;
}

/**
 * Free-Carve Downhill Mountain Trail Physics Controller:
 * - Zero 3-lane rails: continuous carving along the real Geirangerfjord DEM & Sky-Viaducts
 * - Real downhill slope acceleration + counter-steer 2-tier Snow Drift Boost
 * - Jump + mid-air slope pitching (W/S) for Clean Landing +25% Speed Surges
 * - Belt-Lantern Flame loop stoked by Cliff-Skimming, drifting, Clean Landings & Yule Bells
 * - Real gravity freefall off unguarded cliffs with Rope-Bell Checkpoint Rescue!
 */
export class FreeCarveController {
  public pos = new THREE.Vector3();
  public heading = 0; // radians (forward = (-sin(h), 0, -cos(h)))
  public speed = 0;
  public vy = 0;
  public airborne = false;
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
  public onViaduct = false;

  public mode: GameMode = 'title';
  public camView: CameraView = '3p';
  public bells = 0;
  public rescues = 0;
  public cleanLandings = 0;
  public elapsedRun = 0;
  public currentS = 0;

  private nearestIdx = 0;
  private lastSafeIdx = 0;
  private jumpBuffer = 0;
  private steerVisual = 0;
  private camShake = 0;
  private camLandDip = 0;
  private keys = new Set<string>();
  private touchSteer = 0;
  private puffAccum = 0;
  private skimPopupCd = 0;

  constructor(
    private world: FjordWorld,
    private bram: BramRig,
    private camera: THREE.PerspectiveCamera,
    private particles: ParticlePool,
    private audio: AudioEngine,
    private onPopup: (text: string, color: string) => void,
    private onHud: (snap: HudSnapshot) => void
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
    if (e.code === 'Space' && this.mode === 'playing') {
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

  startRun(): void {
    this.audio.init();
    this.resetToStart();
    this.mode = 'playing';
    this.speed = 18;
    this.bram.fpRig.visible = this.camView === '1p';
    this.audio.startAmbient(() => this.mode === 'playing');
    this.onPopup('✦ LIGHT THE GREAT YULE BEACON! ✦', '#ffd978');
  }

  resetToStart(): void {
    const f = this.world.spline.frames[4];
    this.pos.copy(f.pos);
    this.heading = Math.atan2(-f.tangent.x, -f.tangent.z);
    this.speed = 0;
    this.vy = 0;
    this.airborne = false;
    this.pitch = 0;
    this.drifting = false;
    this.driftCharge = 0;
    this.driftTier = 0;
    this.boostTimer = 0;
    this.flame = 85;
    this.overdriveTimer = 0;
    this.cliffSkim = false;
    this.fallingIntoChasm = false;
    this.shieldTimer = 0;
    this.nearestIdx = f.index;
    this.lastSafeIdx = f.index;
    this.currentS = f.s;
    this.bells = 0;
    this.rescues = 0;
    this.cleanLandings = 0;
    this.elapsedRun = 0;

    // Reset collectible bells
    for (const b of this.world.props.bells) {
      b.collected = false;
      b.mesh.visible = true;
    }
    this.bram.root.position.copy(this.pos);
    this.bram.root.rotation.set(0, this.heading, 0);
  }

  private doJump(): void {
    this.airborne = true;
    this.vy = 14.2 + this.speed * 0.14;
    this.jumpBuffer = 0;
    this.audio.playJump();
  }

  private triggerBoost(power: number, label: string, color: string): void {
    this.boostTimer = Math.max(this.boostTimer, power);
    this.speed = Math.min(48, this.speed + 7.5 + power * 2.2);
    this.camShake = 0.28;
    this.flame = Math.min(100, this.flame + 14);
    this.audio.playBoost();
    this.onPopup(label, color);
    this.particles.spawnBurst(this.pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0x7de2ff, 14, 7);
  }

  private stokeFlame(amount: number): void {
    if (this.overdriveTimer > 0) return;
    this.flame = Math.min(100, this.flame + amount);
    if (this.flame >= 100) {
      this.overdriveTimer = 7.0;
      this.speed = Math.min(50, this.speed + 8);
      this.audio.playFanfare();
      this.onPopup('✦ AURORA OVERDRIVE! ✦', '#34e89e');
      this.particles.spawnBurst(this.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x34e89e, 24, 9);
    }
  }

  update(dt: number, elapsed: number): void {
    // Animate collectible Yule Bells
    for (const b of this.world.props.bells) {
      if (b.collected) continue;
      b.mesh.rotation.y = elapsed * 2.1 + b.pos.z * 0.05;
      b.mesh.rotation.z = Math.sin(elapsed * 4.2 + b.pos.x) * 0.18;
    }

    if (this.mode === 'title') {
      // Hero scenic overlook shot showing Bram, the sheer fjord cliff & colossal Sky-Viaducts!
      const f = this.world.spline.frames[4];
      const sway = Math.sin(elapsed * 0.35) * 2.4;
      this.camera.position.set(
        f.pos.x - f.tangent.x * 9.5 + f.right.x * (3.2 + sway),
        f.pos.y + 4.4,
        f.pos.z - f.tangent.z * 9.5 + f.right.z * (3.2 + sway)
      );
      this.camera.lookAt(
        f.pos.x + f.tangent.x * 48 + f.right.x * 6,
        f.pos.y - 4.5,
        f.pos.z + f.tangent.z * 48 + f.right.z * 6
      );
      this.bram.root.position.copy(f.pos);
      this.bram.root.rotation.set(0, this.heading, 0);
      this.bram.fpRig.visible = false;
      this.bram.update(elapsed, 6, 0, false, false, 0, 0.85, false);
      this.audio.updateContinuous(0.15, false, false, false);
      this.emitHud();
      return;
    }

    if (this.mode === 'paused' || this.mode === 'victory') {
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

    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const steerInput = (left ? -1 : 0) + (right ? 1 : 0) || this.touchSteer;
    const driftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || (!this.airborne && this.keys.has('KeyS'));
    const brakeHeld = !this.airborne && (this.keys.has('KeyS') || this.keys.has('ArrowDown')) && steerInput === 0;
    const tuckHeld = !this.airborne && (this.keys.has('KeyW') || this.keys.has('ArrowUp'));

    this.steerVisual = THREE.MathUtils.lerp(this.steerVisual, steerInput, dt * 10);

    // Steering & 2-Tier Counter-Steer Drift Boost!
    const wasDrifting = this.drifting;
    this.drifting = !this.airborne && !this.fallingIntoChasm && driftHeld && Math.abs(steerInput) > 0.1 && this.speed > 14;
    if (this.drifting) {
      this.heading -= steerInput * 1.65 * dt;
      this.driftCharge = Math.min(2.2, this.driftCharge + dt);
      this.driftTier = this.driftCharge > 1.35 ? 2 : this.driftCharge > 0.55 ? 1 : 0;
      this.stokeFlame(dt * 9);
    } else {
      if (wasDrifting && this.driftTier > 0) {
        if (this.driftTier === 2) this.triggerBoost(1.8, '⚡ GOLD DRIFT BOOST!', '#ffd978');
        else this.triggerBoost(1.1, '✦ DRIFT BOOST!', '#7de2ff');
      }
      this.driftCharge = 0;
      this.driftTier = 0;
      this.heading -= steerInput * 1.25 * dt;
    }

    // Forward vector on XZ plane
    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);

    // Surface query beneath Bram
    const surf = this.world.sampleSurface(this.pos.x, this.pos.z, this.nearestIdx);
    this.nearestIdx = surf.nearestFrameIndex;
    this.onViaduct = surf.isViaduct;
    this.currentS = this.world.spline.frames[this.nearestIdx].s;

    // Gentle auto-guidance nudge so the player feels connected to the mountain corridor (still fully free-carve!)
    const f = this.world.spline.frames[this.nearestIdx];
    if (surf.onTrail && !this.fallingIntoChasm) {
      this.lastSafeIdx = Math.max(0, this.nearestIdx - 6);
      const trackYaw = Math.atan2(-f.tangent.x, -f.tangent.z);
      let yawDiff = trackYaw - this.heading;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      this.heading += yawDiff * Math.min(1, dt * (this.drifting ? 0.55 : 0.95));
    }

    // Real Downhill Slope Gravity Acceleration!
    const slopeTanY = -(surf.normal.x * fwdX + surf.normal.z * fwdZ);
    const downhillAccel = slopeTanY * 26.0;
    const baseCruise = tuckHeld ? 36 : (brakeHeld ? 14 : 28);
    const overdriveBonus = this.overdriveTimer > 0 ? 11 : 0;
    const targetMinSpeed = this.boostTimer > 0 ? 40 : (19 + overdriveBonus);

    this.speed += (downhillAccel + (baseCruise - this.speed) * 0.45) * dt;
    if (this.speed < targetMinSpeed && !brakeHeld && !this.fallingIntoChasm) {
      this.speed = THREE.MathUtils.lerp(this.speed, targetMinSpeed, dt * 1.4);
    }
    this.speed = THREE.MathUtils.clamp(this.speed, 10, 50);

    // Move horizontally
    this.pos.x += fwdX * this.speed * dt;
    this.pos.z += fwdZ * this.speed * dt;

    // Re-sample ground height at new XZ
    const nextSurf = this.world.sampleSurface(this.pos.x, this.pos.z, this.nearestIdx);

    // Detect off-viaduct sheer drop!
    if (f.isViaduct && !nextSurf.isViaduct && Math.abs(nextSurf.lateral) > f.halfWidth + 0.8) {
      this.fallingIntoChasm = true;
      this.airborne = true;
    }

    // Jump Ramp Kickers!
    if (!this.airborne && !this.fallingIntoChasm) {
      for (const r of this.world.props.ramps) {
        const dx = this.pos.x - r.pos.x;
        const dz = this.pos.z - r.pos.z;
        if (dx * dx + dz * dz < 10.5) {
          const along = dx * r.tangent.x + dz * r.tangent.z;
          const across = Math.abs(dx * r.right.x + dz * r.right.z);
          if (along > -1.8 && along < 2.2 && across < r.halfWidth) {
            this.airborne = true;
            this.vy = 18.5 + this.speed * 0.16;
            this.audio.playBoost();
            this.onPopup('🚀 BIG AIR!', '#7de2ff');
          }
        }
      }
    }

    // Vertical Physics & Slope-Matched Landings
    if (this.airborne || this.fallingIntoChasm) {
      this.vy -= 30.0 * dt;
      this.pos.y += this.vy * dt;

      // Mid-air pitch control (W/S or Up/Down)
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.pitch = Math.min(0.45, this.pitch + dt * 2.2);
      else if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.pitch = Math.max(-0.5, this.pitch - dt * 2.2);
      else this.pitch = THREE.MathUtils.lerp(this.pitch, Math.atan2(this.vy, this.speed) * 0.6, dt * 3);

      // Rope-Bell Rescue if Bram plunges > 24m below trail!
      if (this.pos.y < f.pos.y - 24 || this.pos.y < 2) {
        this.rescueToSafeAnchor();
      } else if (!this.fallingIntoChasm && this.pos.y <= nextSurf.height) {
        const slopePitch = Math.atan2(slopeTanY, 1.0);
        const pitchErr = Math.abs(this.pitch - slopePitch);
        this.pos.y = nextSurf.height;
        this.vy = 0;
        this.airborne = false;
        this.camLandDip = -0.55;
        this.particles.spawnPuff(this.pos.clone(), new THREE.Vector3(0, 1.2, 0), 1.8);
        if (pitchErr < 0.28) {
          this.cleanLandings++;
          this.stokeFlame(16);
          this.speed = Math.min(50, this.speed + 6.5);
          this.audio.playCleanLand();
          this.onPopup('✦ CLEAN LANDING +25%!', '#34e89e');
        }
        if (this.jumpBuffer > 0) this.doJump();
      }
    } else {
      // Smoothly hug real DEM slope & launch off sudden steep drop-offs!
      const drop = this.pos.y - nextSurf.height;
      if (drop > 2.2) {
        this.airborne = true;
      } else {
        this.pos.y = nextSurf.height;
        this.vy = 0;
        this.pitch = slopeTanY * 0.65;
      }
    }

    // Cliff-Skimming Danger = Fuel!
    this.cliffSkim = !this.airborne && !this.fallingIntoChasm && nextSurf.cliffDist < 1.55;
    if (this.cliffSkim) {
      this.stokeFlame(dt * 24);
      if (this.skimPopupCd <= 0) {
        this.skimPopupCd = 1.6;
        this.onPopup('🔥 CLIFF SKIM!', '#ffaa44');
        this.particles.spawnBurst(this.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 0xffaa44, 6, 6);
      }
    }

    // Lantern Flame Drain & Aurora Overdrive Countdown
    if (this.overdriveTimer > 0) {
      this.overdriveTimer -= dt;
      this.flame = Math.max(0, (this.overdriveTimer / 7.0) * 100);
      if (this.overdriveTimer <= 0) this.flame = 55;
    } else {
      this.flame = Math.max(8, this.flame - dt * 2.5);
    }

    // Collect Yule Bells (magnetized lightly as Bram carves past)
    for (const b of this.world.props.bells) {
      if (b.collected) continue;
      const d2 = this.pos.distanceToSquared(b.pos);
      if (d2 < 11.5) {
        b.collected = true;
        b.mesh.visible = false;
        this.bells++;
        this.stokeFlame(7);
        this.audio.playBell(this.bells);
        this.particles.spawnBurst(b.pos, 0xffd978, 8, 7);
      }
    }

    // Snow Roostertail Spray during carving / drifting
    this.puffAccum += dt;
    const rate = this.drifting ? 0.028 : 0.068;
    if (!this.airborne && this.puffAccum >= rate) {
      this.puffAccum = 0;
      const back = this.pos.clone().add(new THREE.Vector3(-fwdX * 0.9, 0.15, -fwdZ * 0.9));
      const sprayVel = new THREE.Vector3(-fwdX * 3 + (Math.random() - 0.5) * 2.5, 1.4 + Math.random() * 1.4, -fwdZ * 3);
      this.particles.spawnPuff(back, sprayVel, this.drifting ? 1.55 : 0.85, this.driftTier === 2 ? 0xffdf99 : 0xeef6ff);
    }

    // Check Finish — Great Yule Beacon Ignition!
    if (this.currentS >= this.world.spline.totalLength - 26) {
      this.mode = 'victory';
      this.world.viaducts.beaconLight.intensity = 65;
      (this.world.viaducts.beaconBeam.material as THREE.MeshBasicMaterial).opacity = 0.65;
      this.audio.playFanfare();
      this.onPopup('★ GREAT YULE BEACON LIT! ★', '#34e89e');
      this.particles.spawnBurst(this.world.viaducts.beaconPos.clone().add(new THREE.Vector3(0, 26, 0)), 0xffd978, 42, 18);
    }

    // Update Bram Rig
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
      this.shieldTimer > 0
    );

    // Update Camera (3rd-Person Low Dynamic Chase OR 1st-Person GoPro Tomte POV!)
    this.camLandDip = THREE.MathUtils.lerp(this.camLandDip, 0, dt * 8);
    if (this.camShake > 0) this.camShake = Math.max(0, this.camShake - dt * 1.6);
    const speedNorm = THREE.MathUtils.clamp((this.speed - 14) / 34, 0, 1);
    const targetFov = (this.camView === '1p' ? 76 : 62) + speedNorm * 14 + (this.boostTimer > 0 ? 5 : 0);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, dt * 4);
    this.camera.updateProjectionMatrix();

    if (this.camView === '1p') {
      this.camera.position.set(this.pos.x, this.pos.y + 1.82 + this.camLandDip * 0.4, this.pos.z);
      this.camera.lookAt(this.pos.x + fwdX * 32, this.pos.y + 1.55 + this.pitch * 12, this.pos.z + fwdZ * 32);
      this.camera.rotation.z = THREE.MathUtils.lerp(this.camera.rotation.z, -this.steerVisual * 0.08, dt * 8);
    } else {
      const camBack = 7.4 + speedNorm * 1.3;
      const desiredCam = new THREE.Vector3(
        this.pos.x - fwdX * camBack,
        this.pos.y + 3.45 + this.camLandDip,
        this.pos.z - fwdZ * camBack
      );
      this.camera.position.lerp(desiredCam, Math.min(1, dt * 8.5));
      if (this.camShake > 0) {
        this.camera.position.x += (Math.random() - 0.5) * this.camShake * 0.4;
        this.camera.position.y += (Math.random() - 0.5) * this.camShake * 0.35;
      }
      this.camera.lookAt(this.pos.x + fwdX * 26, this.pos.y + 1.65, this.pos.z + fwdZ * 26);
      this.camera.rotation.z = THREE.MathUtils.lerp(this.camera.rotation.z, -this.steerVisual * 0.045, dt * 8);
    }

    this.audio.updateContinuous(speedNorm, this.drifting, this.cliffSkim, this.fallingIntoChasm);
    this.emitHud();
  }

  private rescueToSafeAnchor(): void {
    const safe = this.world.spline.frames[Math.max(0, this.lastSafeIdx)];
    this.pos.copy(safe.pos).add(new THREE.Vector3(0, 1.5, 0));
    this.heading = Math.atan2(-safe.tangent.x, -safe.tangent.z);
    this.vy = 0;
    this.speed = 18;
    this.airborne = false;
    this.fallingIntoChasm = false;
    this.shieldTimer = 2.0;
    this.rescues++;
    this.audio.playRescue();
    this.onPopup('🪝 ROPE-BELL RESCUE!', '#ffd978');
    this.particles.spawnBurst(this.pos, 0xffd978, 16, 7);
  }

  private emitHud(): void {
    this.onHud({
      mode: this.mode,
      speedKmh: Math.round(this.speed * 2.85),
      distanceM: Math.round(this.currentS),
      totalM: Math.round(this.world.spline.totalLength),
      progress: Math.min(1, this.currentS / Math.max(1, this.world.spline.totalLength)),
      bells: this.bells,
      flame: Math.round(this.flame),
      driftTier: this.driftTier,
      overdrive: this.overdriveTimer > 0,
      cliffSkim: this.cliffSkim,
      onViaduct: this.onViaduct,
      rescues: this.rescues,
      cleanLandings: this.cleanLandings,
      timeSec: this.elapsedRun,
      camView: this.camView
    });
  }
}
