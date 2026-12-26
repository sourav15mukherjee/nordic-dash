import * as THREE from 'three';
import { sampleTrailCrossSection, type TrailSpline } from '../world/TrailSpline';

export type DifficultyMode = 'story' | 'hardcore';
export type GearId = 'starter' | 'ember' | 'glacier' | 'aurora';

export interface GearDef {
  id: GearId;
  name: string;
  cost: number;
  desc: string;
  driftBonus: number;
  speedBonus: number;
  flameDrainMult: number;
  overdriveDur: number;
}

export const GEAR_CATALOG: GearDef[] = [
  {
    id: 'starter',
    name: 'Nordic Trail Skis',
    cost: 0,
    desc: 'Balanced alpine carving & control',
    driftBonus: 1.0,
    speedBonus: 1.0,
    flameDrainMult: 1.0,
    overdriveDur: 7.0
  },
  {
    id: 'ember',
    name: 'Ember Carvers',
    cost: 25,
    desc: '+35% faster Drift Boost & slower Flame drain',
    driftBonus: 1.35,
    speedBonus: 1.03,
    flameDrainMult: 0.82,
    overdriveDur: 7.5
  },
  {
    id: 'glacier',
    name: 'Glacier Runners',
    cost: 50,
    desc: '+12% plunge top speed & sharper edge bite',
    driftBonus: 1.15,
    speedBonus: 1.12,
    flameDrainMult: 0.92,
    overdriveDur: 7.5
  },
  {
    id: 'aurora',
    name: 'Solstice Aurora Gear',
    cost: 80,
    desc: 'Longer Aurora Overdrive & starts at 100% Flame',
    driftBonus: 1.25,
    speedBonus: 1.08,
    flameDrainMult: 0.78,
    overdriveDur: 10.0
  }
];

export interface GoalDef {
  id: string;
  title: string;
  desc: string;
  rewardBells: number;
}

export const GOALS_CATALOG: GoalDef[] = [
  { id: 'finish', title: 'Beacon Lighter', desc: 'Reach & ignite the Great Yule Beacon', rewardBells: 15 },
  { id: 'win_1st', title: 'Solstice Champion', desc: 'Finish 1st Place ahead of all 3 Rivals', rewardBells: 25 },
  { id: 'flawless', title: 'Flawless Carve', desc: 'Complete the descent with 0 crashes & 0 falls', rewardBells: 35 },
  { id: 'gates_3', title: 'Daredevil Skimmer', desc: 'Hit 3+ Cliff-Edge Boost Gates in one run', rewardBells: 20 },
  { id: 'rides_2', title: 'Master of Rides', desc: 'Use 2+ Nordic Rides in a single run', rewardBells: 20 },
  { id: 'hardcore_win', title: 'Frostbite Legend', desc: 'Win 1st Place on Frostbite Hardcore mode', rewardBells: 50 }
];

export interface GhostSample {
  t: number;
  s: number;
  lat: number;
  y: number;
}

export interface SaveData {
  version: number;
  bellBank: number;
  bestTimeSec: number | null;
  bestRank: number | null;
  bestMedal: 'None' | 'Bronze' | 'Silver' | 'Gold' | 'Solstice Crown';
  totalRuns: number;
  wins: number;
  unlockedGear: GearId[];
  equippedGear: GearId;
  difficulty: DifficultyMode;
  completedGoals: string[];
  bestGhost: GhostSample[];
}

const STORAGE_KEY = 'nordic_dash_v2_save';

const DEFAULT_SAVE: SaveData = {
  version: 2,
  bellBank: 0,
  bestTimeSec: null,
  bestRank: null,
  bestMedal: 'None',
  totalRuns: 0,
  wins: 0,
  unlockedGear: ['starter'],
  equippedGear: 'starter',
  difficulty: 'story',
  completedGoals: [],
  bestGhost: []
};

export function loadSave(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAVE, unlockedGear: ['starter'], completedGoals: [], bestGhost: [] };
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      ...DEFAULT_SAVE,
      ...parsed,
      unlockedGear: Array.isArray(parsed.unlockedGear) && parsed.unlockedGear.length > 0 ? parsed.unlockedGear : ['starter'],
      completedGoals: Array.isArray(parsed.completedGoals) ? parsed.completedGoals : [],
      bestGhost: Array.isArray(parsed.bestGhost) ? parsed.bestGhost : []
    };
  } catch {
    return { ...DEFAULT_SAVE, unlockedGear: ['starter'], completedGoals: [], bestGhost: [] };
  }
}

export function writeSave(data: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function getGearDef(id: GearId): GearDef {
  return GEAR_CATALOG.find((g) => g.id === id) ?? GEAR_CATALOG[0];
}

export function computeMedal(rank: number, timeSec: number, difficulty: DifficultyMode): SaveData['bestMedal'] {
  if (rank === 1 && (difficulty === 'hardcore' || timeSec < 84)) return 'Solstice Crown';
  if (rank === 1) return 'Gold';
  if (rank === 2) return 'Silver';
  return 'Bronze';
}

/**
 * Translucent Golden Ghost Racer replaying the player's Personal Best run!
 */
export class GhostRacer {
  public readonly mesh = new THREE.Group();
  private samples: GhostSample[] = [];
  private readonly spline: TrailSpline;

  constructor(scene: THREE.Scene, spline: TrailSpline) {
    this.spline = spline;

    const ghostMat = new THREE.MeshStandardMaterial({
      color: 0xffe488,
      emissive: 0xffb833,
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0.42,
      roughness: 0.25,
      depthWrite: false
    });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.72, 6, 12), ghostMat);
    body.position.y = 0.95;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), ghostMat);
    head.position.y = 1.62;
    const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), ghostMat);
    crown.position.y = 2.45;
    this.mesh.add(body, head, crown);
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  setSamples(samples: GhostSample[]): void {
    this.samples = samples;
    this.mesh.visible = samples.length >= 2;
  }

  update(runTime: number, active: boolean): void {
    if (!active || this.samples.length < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;

    let idx = 0;
    while (idx < this.samples.length - 2 && this.samples[idx + 1].t < runTime) {
      idx++;
    }
    const a = this.samples[idx];
    const b = this.samples[idx + 1];
    const span = Math.max(0.001, b.t - a.t);
    const alpha = THREE.MathUtils.clamp((runTime - a.t) / span, 0, 1);

    const s = a.s + (b.s - a.s) * alpha;
    const lat = a.lat + (b.lat - a.lat) * alpha;
    const y = a.y + (b.y - a.y) * alpha;

    const f = this.spline.sampleAtArcLength(s);
    const groundY = f.isViaduct ? f.pos.y + 0.12 : f.pos.y + sampleTrailCrossSection(lat, f.halfWidth);
    this.mesh.position.set(
      f.pos.x + f.right.x * lat,
      Math.max(groundY, y),
      f.pos.z + f.right.z * lat
    );
    this.mesh.rotation.y = Math.atan2(-f.tangent.x, -f.tangent.z);
  }
}

/**
 * Act III Avalanche Chase Wall — rolls down behind Bram in the final 500m!
 * Getting overtaken triggers a dramatic Game Over!
 */
export class AvalancheWall {
  public readonly group = new THREE.Group();
  public active = false;
  public s = 0;
  private readonly puffs: THREE.Mesh[] = [];
  private readonly spline: TrailSpline;

  constructor(scene: THREE.Scene, spline: TrailSpline) {
    this.spline = spline;

    const snowWallMat = new THREE.MeshStandardMaterial({
      color: 0xe6f2ff,
      emissive: 0x3a648a,
      emissiveIntensity: 0.35,
      roughness: 0.92,
      transparent: true,
      opacity: 0.92
    });

    for (let i = 0; i < 14; i++) {
      const r = 3.2 + (i % 4) * 1.4;
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), snowWallMat);
      const xOff = (i - 6.5) * 2.4;
      const yOff = 2.6 + (i % 3) * 2.2;
      const zOff = (i % 2) * 2.1;
      m.position.set(xOff, yOff, zOff);
      this.group.add(m);
      this.puffs.push(m);
    }

    this.group.visible = false;
    scene.add(this.group);
  }

  reset(): void {
    this.active = false;
    this.s = 0;
    this.group.visible = false;
  }

  triggerAt(startS: number): void {
    if (this.active) return;
    this.active = true;
    this.s = Math.max(0, startS);
    this.group.visible = true;
  }

  update(dt: number, elapsed: number, difficulty: DifficultyMode): void {
    if (!this.active) return;
    const speed = difficulty === 'hardcore' ? 27.5 : 23.5;
    this.s = Math.min(this.spline.totalLength - 20, this.s + speed * dt);

    const f = this.spline.sampleAtArcLength(this.s);
    this.group.position.copy(f.pos);
    this.group.rotation.y = Math.atan2(-f.tangent.x, -f.tangent.z);

    for (let i = 0; i < this.puffs.length; i++) {
      const p = this.puffs[i];
      p.rotation.x = elapsed * 2.8 + i;
      p.rotation.z = elapsed * 1.9 - i * 0.5;
      p.position.y = 2.6 + (i % 3) * 2.2 + Math.sin(elapsed * 6 + i) * 0.65;
    }
  }
}
