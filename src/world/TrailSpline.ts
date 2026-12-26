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
  cliffSide: -1 | 1; // +1 means right side drops to fjord chasm; -1 means left side
}

export interface ViaductSpan {
  id: number;
  startS: number;
  endS: number;
  startIdx: number;
  endIdx: number;
}

export interface NearestResult {
  frame: TrailFrame;
  lateral: number; // signed distance along frame.right
  distSq: number;
}

export const WORLD_SIZE = 2600;
export const WORLD_HALF = WORLD_SIZE / 2;

/**
 * Generates a dramatic ~2.8km continuous mountain descent spline winding along
 * the rim of the Geirangerfjord DEM, featuring sweeping S-berms, steep fast chutes,
 * crest rollers, and 3 open-chasm Dwarven Sky-Viaduct spans.
 */
export class TrailSpline {
  public readonly curve: THREE.CatmullRomCurve3;
  public readonly frames: TrailFrame[] = [];
  public readonly viaducts: ViaductSpan[] = [];
  public readonly totalLength: number;
  public readonly numSamples = 720;

  constructor() {
    // Carefully sculpted descent (~2.8km arc length) inside [-980, 980]
    // Flows generally toward -Z (north) while curving East/West along the fjord rim.
    // Right (+X) or Left (-X) alternates facing the sheer fjord chasm.
    const waypoints: THREE.Vector3[] = [
      new THREE.Vector3(-420, 262,  920),
      new THREE.Vector3(-390, 250,  760),
      new THREE.Vector3(-320, 236,  610),
      new THREE.Vector3(-250, 224,  470), // Viaduct 1 entry
      new THREE.Vector3(-190, 214,  310), // Viaduct 1 span over chasm!
      new THREE.Vector3(-150, 200,  160),
      new THREE.Vector3(-210, 184,   20),
      new THREE.Vector3(-270, 166, -120), // Fast S-berm chute
      new THREE.Vector3(-190, 150, -250),
      new THREE.Vector3( -60, 138, -330), // Viaduct 2 entry
      new THREE.Vector3(  95, 128, -370), // Viaduct 2 huge chasm span!
      new THREE.Vector3( 235, 114, -440),
      new THREE.Vector3( 310,  98, -580),
      new THREE.Vector3( 270,  86, -730), // Viaduct 3 entry
      new THREE.Vector3( 195,  76, -860), // Viaduct 3 final bridge!
      new THREE.Vector3( 110,  64, -970),
      new THREE.Vector3(  30,  55, -1060),
      new THREE.Vector3( -20,  50, -1140) // Great Yule Beacon Overlook
    ];

    this.curve = new THREE.CatmullRomCurve3(waypoints, false, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();

    // 3 dramatic viaduct ranges defined as normalized spline t values
    const viaductRanges: [number, number][] = [
      [0.16, 0.24],
      [0.50, 0.585],
      [0.74, 0.82]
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

      // Horizontal right vector
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      if (right.lengthSq() < 0.001) right.set(1, 0, 0);

      // Estimate horizontal curvature for gentle outer banking on S-turns
      const tPrev = i > 1 ? pts[i - 1].clone().sub(pts[i - 2]).normalize() : tangent;
      const tNext = i < this.numSamples - 2 ? pts[i + 2].clone().sub(pts[i + 1]).normalize() : tangent;
      const turnDot = tNext.clone().sub(tPrev).dot(right);
      const bank = THREE.MathUtils.clamp(-turnDot * 1.4, -0.14, 0.14);

      let viaductId = -1;
      for (let v = 0; v < viaductRanges.length; v++) {
        if (t >= viaductRanges[v][0] && t <= viaductRanges[v][1]) {
          viaductId = v;
          break;
        }
      }
      const isViaduct = viaductId >= 0;

      // Subtle ridge jump crests on non-viaduct chutes
      if (!isViaduct) {
        const crest1 = Math.exp(-Math.pow((t - 0.34) * 38, 2)) * 2.6;
        const crest2 = Math.exp(-Math.pow((t - 0.65) * 42, 2)) * 2.9;
        const crest3 = Math.exp(-Math.pow((t - 0.89) * 36, 2)) * 2.2;
        pos.y += crest1 + crest2 + crest3;
      }

      // Slightly narrower on Sky-Viaducts for authentic vertigo
      const halfWidth = isViaduct ? 5.2 : 6.4 - Math.sin(t * Math.PI * 5) * 0.7;

      // Right side faces the dramatic fjord overlook on first half, flips near final ridge
      const cliffSide: -1 | 1 = t < 0.60 ? 1 : -1;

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
        cliffSide
      });
    }

    // Recompute exact tangents/normals after adding crest rollers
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

    // Build ViaductSpan summary metadata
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
        this.viaducts.push({
          id: v,
          startIdx,
          endIdx,
          startS: this.frames[startIdx].s,
          endS: this.frames[endIdx].s
        });
      }
    }
  }

  /** Fast local search around hintIdx, falling back to full scan if off-course */
  findNearest(x: number, z: number, hintIdx = -1): NearestResult {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIdx >= 0 && hintIdx < this.frames.length) {
      const lo = Math.max(0, hintIdx - 28);
      const hi = Math.min(this.frames.length - 1, hintIdx + 28);
      for (let i = lo; i <= hi; i++) {
        const p = this.frames[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
      // If far from hint, do full search
      if (bestDistSq > 1600) {
        bestDistSq = Infinity;
        for (let i = 0; i < this.frames.length; i++) {
          const p = this.frames[i].pos;
          const dx = x - p.x;
          const dz = z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < this.frames.length; i++) {
        const p = this.frames[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }

    const frame = this.frames[bestIdx];
    const rx = x - frame.pos.x;
    const rz = z - frame.pos.z;
    const lateral = rx * frame.right.x + rz * frame.right.z;
    return { frame, lateral, distSq: bestDistSq };
  }
}
