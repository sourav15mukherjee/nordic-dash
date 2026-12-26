import * as THREE from 'three';
import { AssetManager } from './AssetManager';

interface Puff {
  sprite: THREE.Sprite;
  active: boolean;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
}

interface Shard {
  mesh: THREE.Mesh;
  active: boolean;
  vel: THREE.Vector3;
  life: number;
}

/**
 * Zero-GC pooled particle system anchored dynamically around Bram's world position
 * across the entire 2.8km fjord descent.
 */
export class ParticlePool {
  private snowGeo: THREE.BufferGeometry;
  private snowCount = 950;
  private snowOffsets: Float32Array;
  private puffs: Puff[] = [];
  private puffCursor = 0;
  private shards: Shard[] = [];
  private shardCursor = 0;

  constructor(scene: THREE.Scene) {
    const softPuff = AssetManager.makeCanvasTex(64, 64, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.45, 'rgba(235,246,255,0.48)');
      g.addColorStop(1, 'rgba(220,238,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });

    // Player-wrapped local snowfall volume
    this.snowOffsets = new Float32Array(this.snowCount * 3);
    for (let i = 0; i < this.snowCount; i++) {
      this.snowOffsets[i * 3] = (Math.random() - 0.5) * 84;
      this.snowOffsets[i * 3 + 1] = (Math.random() - 0.25) * 38;
      this.snowOffsets[i * 3 + 2] = (Math.random() - 0.5) * 84;
    }
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.snowCount * 3), 3));
    const snowPoints = new THREE.Points(
      this.snowGeo,
      new THREE.PointsMaterial({
        map: softPuff,
        color: 0xffffff,
        size: 0.48,
        transparent: true,
        opacity: 0.78,
        depthWrite: false
      })
    );
    snowPoints.frustumCulled = false;
    scene.add(snowPoints);

    // Snow drift roostertail & landing puffs
    for (let i = 0; i < 80; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: softPuff, color: 0xeef6ff, transparent: true, opacity: 0, depthWrite: false })
      );
      s.visible = false;
      scene.add(s);
      this.puffs.push({ sprite: s, active: false, vel: new THREE.Vector3(), life: 0, maxLife: 0.65, baseScale: 0.8 });
    }

    // Sparks / Yule Bell pickup bursts (fine crisp shards)
    const shardGeo = new THREE.DodecahedronGeometry(0.065);
    for (let i = 0; i < 96; i++) {
      const m = new THREE.Mesh(shardGeo, new THREE.MeshBasicMaterial({ color: 0xffd978 }));
      m.visible = false;
      scene.add(m);
      this.shards.push({ mesh: m, active: false, vel: new THREE.Vector3(), life: 0 });
    }
  }

  spawnPuff(pos: THREE.Vector3, vel: THREE.Vector3, scale = 0.9, colorHex = 0xeef6ff): void {
    const p = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % this.puffs.length;
    p.active = true;
    p.life = 0.62;
    p.maxLife = 0.62;
    p.baseScale = scale;
    p.vel.copy(vel);
    p.sprite.position.copy(pos);
    p.sprite.scale.setScalar(scale);
    p.sprite.material.color.setHex(colorHex);
    p.sprite.material.opacity = 0.5;
    p.sprite.visible = true;
  }

  spawnBurst(pos: THREE.Vector3, colorHex: number, count = 12, speed = 8): void {
    for (let i = 0; i < count; i++) {
      const b = this.shards[this.shardCursor];
      this.shardCursor = (this.shardCursor + 1) % this.shards.length;
      b.active = true;
      b.life = 0.48 + Math.random() * 0.34;
      b.mesh.position.copy(pos);
      (b.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      b.mesh.scale.setScalar(1);
      b.mesh.visible = true;
      b.vel.set(
        (Math.random() - 0.5) * speed * 1.4,
        2.5 + Math.random() * speed * 0.9,
        (Math.random() - 0.5) * speed * 1.4
      );
    }
  }

  update(dt: number, elapsed: number, centerPos: THREE.Vector3): void {
    const posArr = this.snowGeo.attributes.position.array as Float32Array;
    const windX = Math.sin(elapsed * 0.38) * 3.2;
    const windZ = Math.cos(elapsed * 0.25) * 2.1;

    for (let i = 0; i < this.snowCount; i++) {
      const i3 = i * 3;
      this.snowOffsets[i3] += windX * dt;
      this.snowOffsets[i3 + 1] -= (2.8 + (i % 5) * 0.45) * dt;
      this.snowOffsets[i3 + 2] += windZ * dt;

      if (this.snowOffsets[i3 + 1] < -10) this.snowOffsets[i3 + 1] = 28;
      if (this.snowOffsets[i3] > 42) this.snowOffsets[i3] = -42;
      if (this.snowOffsets[i3] < -42) this.snowOffsets[i3] = 42;
      if (this.snowOffsets[i3 + 2] > 42) this.snowOffsets[i3 + 2] = -42;
      if (this.snowOffsets[i3 + 2] < -42) this.snowOffsets[i3 + 2] = 42;

      posArr[i3] = centerPos.x + this.snowOffsets[i3];
      posArr[i3 + 1] = centerPos.y + this.snowOffsets[i3 + 1];
      posArr[i3 + 2] = centerPos.z + this.snowOffsets[i3 + 2];
    }
    this.snowGeo.attributes.position.needsUpdate = true;

    for (const p of this.puffs) {
      if (!p.active) continue;
      p.life -= dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      const prog = 1 - p.life / p.maxLife;
      p.sprite.scale.setScalar(p.baseScale * (1 + prog * 1.9));
      p.sprite.material.opacity = Math.max(0, (1 - prog) * 0.48);
      if (p.life <= 0) { p.active = false; p.sprite.visible = false; }
    }

    for (const b of this.shards) {
      if (!b.active) continue;
      b.life -= dt;
      b.vel.y -= 18 * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      b.mesh.rotation.x += dt * 7;
      b.mesh.rotation.y += dt * 5;
      b.mesh.scale.setScalar(Math.max(0.01, b.life * 1.5));
      if (b.life <= 0) { b.active = false; b.mesh.visible = false; }
    }
  }
}
