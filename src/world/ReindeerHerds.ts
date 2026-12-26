import * as THREE from 'three';
import { sampleTrailCrossSection, type TrailSpline } from './TrailSpline';

interface ReindeerBoid {
  mesh: THREE.Group;
  legs: THREE.Mesh[];
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  herdIdx: number;
  grazed: boolean;
  phase: number;
}

export interface HerdUpdateResult {
  grazed: boolean;
  collided: boolean;
}

/**
 * Dynamic Boids Arctic Reindeer Herds roaming across Acts 1, 2 & 3:
 * - True Boids rules: separation + alignment + cohesion + trail-crossing patrol + gentle player flee
 * - Risk-Reward: Close grazing weave awards Lantern Flame; head-on impact knocks Bram down
 *   unless riding the Arctic Reindeer Mount or in Overdrive!
 */
export class ReindeerHerds {
  private readonly boids: ReindeerBoid[] = [];
  private readonly herdCenters: { baseS: number; dir: number; phaseOffset: number }[] = [
    { baseS: 330, dir: 1, phaseOffset: 0.0 },
    { baseS: 1020, dir: -1, phaseOffset: 2.1 },
    { baseS: 1850, dir: 1, phaseOffset: 4.3 }
  ];
  private readonly spline: TrailSpline;

  constructor(scene: THREE.Scene, spline: TrailSpline) {
    this.spline = spline;

    const coatMat = new THREE.MeshStandardMaterial({ color: 0x6f5542, roughness: 0.88 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0xded6ca, roughness: 0.92 });
    const antlerMat = new THREE.MeshStandardMaterial({ color: 0xcab99c, roughness: 0.72 });
    const hoofMat = new THREE.MeshStandardMaterial({ color: 0x261d17, roughness: 0.85 });

    for (let h = 0; h < this.herdCenters.length; h++) {
      const hc = this.herdCenters[h];
      const f = spline.sampleAtArcLength(hc.baseS);
      for (let k = 0; k < 6; k++) {
        const g = new THREE.Group();

        // Sculpted Reindeer Body
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 0.95, 6, 12), coatMat);
        body.rotation.x = Math.PI / 2;
        body.position.set(0, 1.05, 0);
        body.castShadow = true;

        const chest = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 10), bellyMat);
        chest.position.set(0, 1.06, -0.45);

        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.68, 8), coatMat);
        neck.position.set(0, 1.48, -0.62);
        neck.rotation.x = 0.48;

        const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.46), coatMat);
        head.position.set(0, 1.76, -0.84);

        // Branched Antlers
        const antL = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 0.72, 6), antlerMat);
        antL.position.set(-0.22, 2.08, -0.78);
        antL.rotation.set(-0.2, 0, 0.42);
        const antR = antL.clone();
        antR.position.x = 0.22;
        antR.rotation.z = -0.42;

        // 4 Articulated Legs
        const legGeo = new THREE.CylinderGeometry(0.06, 0.045, 0.96, 6);
        legGeo.translate(0, -0.48, 0);
        const legPos: [number, number, number][] = [
          [-0.2, 0.96, -0.42],
          [0.2, 0.96, -0.42],
          [-0.2, 0.96, 0.42],
          [0.2, 0.96, 0.42]
        ];
        const legs: THREE.Mesh[] = [];
        for (const [lx, ly, lz] of legPos) {
          const l = new THREE.Mesh(legGeo, hoofMat);
          l.position.set(lx, ly, lz);
          g.add(l);
          legs.push(l);
        }

        g.add(body, chest, neck, head, antL, antR);
        scene.add(g);

        const latOff = -8 + k * 2.8;
        const sOff = (k % 3 - 1) * 4.5;
        const fStart = spline.sampleAtArcLength(hc.baseS + sOff);
        const pos = new THREE.Vector3(
          fStart.pos.x + fStart.right.x * latOff,
          fStart.pos.y + 0.2,
          fStart.pos.z + fStart.right.z * latOff
        );

        this.boids.push({
          mesh: g,
          legs,
          pos,
          vel: f.right.clone().multiplyScalar(hc.dir * 5.2),
          herdIdx: h,
          grazed: false,
          phase: k * 1.15 + h * 2.0
        });
      }
    }
  }

  reset(): void {
    for (const b of this.boids) b.grazed = false;
  }

  update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    playerS: number,
    sampleHeight: (x: number, z: number) => number
  ): HerdUpdateResult {
    let grazed = false;
    let collided = false;

    for (let i = 0; i < this.boids.length; i++) {
      const b = this.boids[i];
      const hc = this.herdCenters[b.herdIdx];

      // Skip heavy boids math when herd is far away (> 280m along trail)
      if (Math.abs(playerS - hc.baseS) > 280) {
        b.mesh.visible = false;
        continue;
      }
      b.mesh.visible = true;

      // Patrol target sweeps gently back and forth across the trail
      const fCenter = this.spline.sampleAtArcLength(hc.baseS);
      const sweepLat = Math.sin(elapsed * 0.42 + hc.phaseOffset) * (fCenter.halfWidth + 5.5);
      const goalX = fCenter.pos.x + fCenter.right.x * sweepLat;
      const goalZ = fCenter.pos.z + fCenter.right.z * sweepLat;

      let sepX = 0, sepZ = 0;
      let aliX = 0, aliZ = 0;
      let cohX = 0, cohZ = 0;
      let neighbors = 0;

      for (let j = 0; j < this.boids.length; j++) {
        if (i === j || this.boids[j].herdIdx !== b.herdIdx) continue;
        const other = this.boids[j];
        const dx = b.pos.x - other.pos.x;
        const dz = b.pos.z - other.pos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < 64 && dSq > 0.01) {
          neighbors++;
          aliX += other.vel.x;
          aliZ += other.vel.z;
          cohX += other.pos.x;
          cohZ += other.pos.z;
          if (dSq < 9.5) {
            const inv = 1 / Math.sqrt(dSq);
            sepX += dx * inv * (3.2 - Math.sqrt(dSq));
            sepZ += dz * inv * (3.2 - Math.sqrt(dSq));
          }
        }
      }

      let accX = (goalX - b.pos.x) * 0.45 + sepX * 2.6;
      let accZ = (goalZ - b.pos.z) * 0.45 + sepZ * 2.6;
      if (neighbors > 0) {
        accX += (aliX / neighbors - b.vel.x) * 0.5 + (cohX / neighbors - b.pos.x) * 0.25;
        accZ += (aliZ / neighbors - b.vel.z) * 0.5 + (cohZ / neighbors - b.pos.z) * 0.25;
      }

      // Gentle flee impulse if Bram blasts right beside them
      const pdx = b.pos.x - playerPos.x;
      const pdz = b.pos.z - playerPos.z;
      const pDistSq = pdx * pdx + pdz * pdz;
      if (pDistSq < 120 && pDistSq > 0.1) {
        const pd = Math.sqrt(pDistSq);
        accX += (pdx / pd) * 6.5;
        accZ += (pdz / pd) * 6.5;
      }

      b.vel.x += accX * dt;
      b.vel.z += accZ * dt;
      const spd = Math.hypot(b.vel.x, b.vel.z);
      if (spd > 7.8) {
        b.vel.x = (b.vel.x / spd) * 7.8;
        b.vel.z = (b.vel.z / spd) * 7.8;
      } else if (spd < 2.4 && spd > 0.01) {
        b.vel.x = (b.vel.x / spd) * 2.4;
        b.vel.z = (b.vel.z / spd) * 2.4;
      }

      b.pos.x += b.vel.x * dt;
      b.pos.z += b.vel.z * dt;

      // Snap cleanly to trail or terrain surface
      const near = this.spline.findClosestPoint(b.pos.x, b.pos.z, fCenter.index);
      if (Math.abs(near.lateral) <= near.frame.halfWidth + 1.4 && !near.frame.isViaduct) {
        b.pos.y = near.frame.pos.y + sampleTrailCrossSection(near.lateral, near.frame.halfWidth);
      } else {
        b.pos.y = sampleHeight(b.pos.x, b.pos.z);
      }

      b.mesh.position.copy(b.pos);
      if (spd > 0.2) {
        b.mesh.rotation.y = Math.atan2(-b.vel.x, -b.vel.z);
      }

      // Galloping leg animation
      const gWave = elapsed * (5.5 + spd * 0.9) + b.phase;
      b.legs[0].rotation.x = Math.sin(gWave) * 0.65;
      b.legs[1].rotation.x = Math.sin(gWave + 0.4) * 0.65;
      b.legs[2].rotation.x = -Math.sin(gWave) * 0.65;
      b.legs[3].rotation.x = -Math.sin(gWave + 0.4) * 0.65;

      // Player graze / collision check
      const pdy = Math.abs(playerPos.y - b.pos.y);
      if (pdy < 1.8) {
        if (pDistSq < 1.95) {
          collided = true;
        } else if (!b.grazed && pDistSq < 18.0) {
          b.grazed = true;
          grazed = true;
        }
      }
    }

    return { grazed, collided };
  }
}
