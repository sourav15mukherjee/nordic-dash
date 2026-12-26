import * as THREE from 'three';

export interface TrailFrame {
  index: number;
  s: number;
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  normal: THREE.Vector3;
  halfWidth: number;
  bank: number;
  isViaduct: boolean;
  viaductId: number;
  gorgeFactor: number; // 0 at abutments/trail, smooth cosine ramp to 1 in viaduct center
  cliffSide: -1 | 1;   // CONSTANT +1: right overlooks fjord chasm, left rises into mountains
}

export interface ViaductSpan {
  id: number;
  startS: number;
  endS: number;
  startIdx: number;
  endIdx: number;
}

export interface InterpolatedFrame {
  s: number;
  index: number;
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  normal: THREE.Vector3;
  halfWidth: number;
  bank: number;
  isViaduct: boolean;
  viaductId: number;
  gorgeFactor: number;
  cliffSide: 1;
}

export interface ClosestPointResult {
  frame: InterpolatedFrame;
  nearestIdx: number;
  lateral: number; // signed distance along frame.right (+ = fjord right, - = mountain left)
  distSq: number;
}

export const WORLD_SIZE = 2600;
export const WORLD_HALF = WORLD_SIZE / 2;

/** Deterministic parapet rule shared by ViaductMegastructures & FreeCarveController */
export function hasViaductParapet(localIdx: number, side: -1 | 1): boolean {
  if (localIdx < 2) return true; // Solid abutment walls at entry
  if (side < 0) return (localIdx % 6 !== 3 && localIdx % 6 !== 4);
  return (localIdx % 7 !== 3 && localIdx % 7 !== 4);
}

/**
 * Computes the analytical cross-section height offset of the sculpted trail ribbon
 * relative to the spline center pos.y + bank tilt. Shared by both the TrailRibbon mesh
 * and the physics engine so skis sit flush on the snow to the millimeter!
 */
export function sampleTrailCrossSection(lateral: number, halfWidth: number): number {
  const absLat = Math.abs(lateral);
  const norm = absLat / halfWidth;

  // Base roadbed sits slightly above terrain baseline (+0.12m) with subtle twin runner ruts
  if (norm <= 0.78) {
    const rutL = Math.exp(-Math.pow((lateral + 0.52) / 0.28, 2)) * 0.04;
    const rutR = Math.exp(-Math.pow((lateral - 0.52) / 0.28, 2)) * 0.04;
    const crown = (1 - norm * norm) * 0.05;
    return 0.12 + crown - rutL - rutR;
  }

  // Uphill LEFT snow-berm (-halfWidth - 1.5 .. -halfWidth * 0.78)
  if (lateral < 0) {
    const t = THREE.MathUtils.clamp((absLat - halfWidth * 0.78) / (halfWidth * 0.22 + 1.4), 0, 1);
    const bermRise = Math.sin(t * Math.PI * 0.72) * 1.05;
    return 0.12 + bermRise;
  }

  // Cliffside RIGHT shoulder lip (+halfWidth * 0.78 .. +halfWidth + 0.65)
  const t = THREE.MathUtils.clamp((absLat - halfWidth * 0.78) / (halfWidth * 0.22 + 0.65), 0, 1);
  return 0.12 + Math.sin(t * Math.PI) * 0.14 - Math.pow(t, 2.2) * 0.35;
}

/**
 * Generates a tear-free ~2.5km continuous mountain descent spline along the
 * rim of Geirangerfjord. `cliffSide` is CONSTANT (+1 = right overlooks the
 * deep turquoise fjord water; left rises organically into snowy mountains).
 */
export class TrailSpline {
  public readonly curve: THREE.CatmullRomCurve3;
  public readonly frames: TrailFrame[] = [];
  public readonly viaducts: ViaductSpan[] = [];
  public readonly totalLength: number;
  public readonly numSamples = 720;

  constructor() {
    const waypoints: THREE.Vector3[] = [
      new THREE.Vector3(-520, 255,  980),
      new THREE.Vector3(-460, 242,  800),
      new THREE.Vector3(-370, 228,  630),
      new THREE.Vector3(-290, 214,  460), // Viaduct 1
      new THREE.Vector3(-220, 202,  290), // Viaduct 1
      new THREE.Vector3(-190, 188,  110),
      new THREE.Vector3(-230, 172,  -60),
      new THREE.Vector3(-220, 156, -230),
      new THREE.Vector3(-130, 142, -380), // Viaduct 2
      new THREE.Vector3( -20, 130, -520), // Viaduct 2
      new THREE.Vector3(  70, 114, -670),
      new THREE.Vector3( 110,  98, -820), // Viaduct 3
      new THREE.Vector3(  85,  84, -960), // Viaduct 3
      new THREE.Vector3(  30,  68,-1080),
      new THREE.Vector3( -20,  56,-1180)  // Great Yule Beacon
    ];

    this.curve = new THREE.CatmullRomCurve3(waypoints, false, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();

    const viaductRanges: [number, number][] = [
      [0.20, 0.285],
      [0.52, 0.605],
      [0.75, 0.835]
    ];

    const up = new THREE.Vector3(0, 1, 0);
    const pts = this.curve.getSpacedPoints(this.numSamples - 1);

    for (let i = 0; i < this.numSamples; i++) {
      const t = i / (this.numSamples - 1);
      const s = t * this.totalLength;
      const pos = pts[i].clone();

      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(this.numSamples - 1, i + 1)];
      const tangent = next.clone().sub(prev).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      if (right.lengthSq() < 0.001) right.set(1, 0, 0);

      // Gentle banking on turns
      const tPrev = i > 1 ? pts[i - 1].clone().sub(pts[i - 2]).normalize() : tangent;
      const tNext = i < this.numSamples - 2 ? pts[i + 2].clone().sub(pts[i + 1]).normalize() : tangent;
      const turnDot = tNext.clone().sub(tPrev).dot(right);
      const bank = THREE.MathUtils.clamp(-turnDot * 1.15, -0.10, 0.10);

      let viaductId = -1;
      for (let v = 0; v < viaductRanges.length; v++) {
        if (t >= viaductRanges[v][0] && t <= viaductRanges[v][1]) {
          viaductId = v;
          break;
        }
      }
      const isViaduct = viaductId >= 0;

      // Subtle smooth rollers only on non-viaduct chutes
      if (!isViaduct) {
        const crest1 = Math.exp(-Math.pow((t - 0.37) * 34, 2)) * 2.1;
        const crest2 = Math.exp(-Math.pow((t - 0.67) * 38, 2)) * 2.2;
        const crest3 = Math.exp(-Math.pow((t - 0.90) * 34, 2)) * 1.8;
        pos.y += crest1 + crest2 + crest3;
      }

      const halfWidth = isViaduct ? 5.2 : 6.1;

      const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
      if (normal.y < 0) normal.negate();

      this.frames.push({
        index: i,
        s,
        pos,
        tangent,
        right,
        normal,
        halfWidth,
        bank,
        isViaduct,
        viaductId,
        gorgeFactor: 0,
        cliffSide: 1 // CONSTANT across entire descent!
      });
    }

    // Recompute exact smooth tangents & normals after adding crest rollers
    for (let i = 0; i < this.numSamples; i++) {
      const prev = this.frames[Math.max(0, i - 1)].pos;
      const next = this.frames[Math.min(this.numSamples - 1, i + 1)].pos;
      const tan = next.clone().sub(prev).normalize();
      const right = new THREE.Vector3().crossVectors(tan, up).normalize();
      const norm = new THREE.Vector3().crossVectors(right, tan).normalize();
      if (norm.y < 0) norm.negate();
      this.frames[i].tangent.copy(tan);
      this.frames[i].right.copy(right);
      this.frames[i].normal.copy(norm);
    }

    // Build ViaductSpan metadata & compute smooth cosine gorgeFactor ramps (35m abutments!)
    for (let v = 0; v < viaductRanges.length; v++) {
      let startIdx = -1;
      let endIdx = -1;
      for (const f of this.frames) {
        if (f.viaductId === v) {
          if (startIdx < 0) startIdx = f.index;
          endIdx = f.index;
        }
      }
      if (startIdx >= 0 && endIdx > startIdx) {
        const startS = this.frames[startIdx].s;
        const endS = this.frames[endIdx].s;
        this.viaducts.push({ id: v, startIdx, endIdx, startS, endS });

        const rampLen = 40; // smooth 40m transition at both ends -> zero cliff tearing!
        for (let i = startIdx; i <= endIdx; i++) {
          const fs = this.frames[i].s;
          const rIn = THREE.MathUtils.clamp((fs - startS) / rampLen, 0, 1);
          const rOut = THREE.MathUtils.clamp((endS - fs) / rampLen, 0, 1);
          const edge = Math.min(rIn, rOut);
          this.frames[i].gorgeFactor = 0.5 - 0.5 * Math.cos(edge * Math.PI);
        }
      }
    }
  }

  /** Smoothly interpolated frame at any continuous arc-length `s` */
  sampleAtArcLength(s: number): InterpolatedFrame {
    const clamped = THREE.MathUtils.clamp(s, 0, this.totalLength);
    const fFloat = (clamped / this.totalLength) * (this.frames.length - 1);
    const i0 = Math.floor(fFloat);
    const i1 = Math.min(this.frames.length - 1, i0 + 1);
    const alpha = fFloat - i0;
    const a = this.frames[i0];
    const b = this.frames[i1];

    const pos = a.pos.clone().lerp(b.pos, alpha);
    const tangent = a.tangent.clone().lerp(b.tangent, alpha).normalize();
    const right = a.right.clone().lerp(b.right, alpha).normalize();
    const normal = a.normal.clone().lerp(b.normal, alpha).normalize();
    const halfWidth = a.halfWidth + (b.halfWidth - a.halfWidth) * alpha;
    const bank = a.bank + (b.bank - a.bank) * alpha;
    const gorgeFactor = a.gorgeFactor + (b.gorgeFactor - a.gorgeFactor) * alpha;
    const ref = alpha < 0.5 ? a : b;

    return {
      s: clamped,
      index: ref.index,
      pos,
      tangent,
      right,
      normal,
      halfWidth,
      bank,
      isViaduct: ref.isViaduct,
      viaductId: ref.viaductId,
      gorgeFactor,
      cliffSide: 1
    };
  }

  /** Continuous polyline segment projection (no discrete Voronoi steps!) */
  findClosestPoint(x: number, z: number, hintIdx = -1): ClosestPointResult {
    let lo = 0;
    let hi = this.frames.length - 2;
    if (hintIdx >= 0 && hintIdx < this.frames.length) {
      lo = Math.max(0, hintIdx - 28);
      hi = Math.min(this.frames.length - 2, hintIdx + 28);
    }

    const search = (start: number, end: number) => {
      let bestDistSq = Infinity;
      let bestSeg = start;
      let bestT = 0;
      for (let i = start; i <= end; i++) {
        const a = this.frames[i].pos;
        const b = this.frames[i + 1].pos;
        const abx = b.x - a.x;
        const abz = b.z - a.z;
        const lenSq = abx * abx + abz * abz;
        const t = lenSq > 1e-6 ? THREE.MathUtils.clamp(((x - a.x) * abx + (z - a.z) * abz) / lenSq, 0, 1) : 0;
        const px = a.x + abx * t;
        const pz = a.z + abz * t;
        const dx = x - px;
        const dz = z - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestSeg = i;
          bestT = t;
        }
      }
      return { bestDistSq, bestSeg, bestT };
    };

    let res = search(lo, hi);
    if (hintIdx >= 0 && res.bestDistSq > 1600) {
      res = search(0, this.frames.length - 2);
    }

    const fA = this.frames[res.bestSeg];
    const fB = this.frames[res.bestSeg + 1];
    const s = fA.s + (fB.s - fA.s) * res.bestT;
    const frame = this.sampleAtArcLength(s);
    const lateral = (x - frame.pos.x) * frame.right.x + (z - frame.pos.z) * frame.right.z;
    return {
      frame,
      nearestIdx: frame.index,
      lateral,
      distSq: res.bestDistSq
    };
  }
}
