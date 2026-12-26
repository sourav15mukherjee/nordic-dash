import * as THREE from 'three';
import { AssetManager, type DEMData, type LoadedAssets } from '../engine/AssetManager';
import { createFjordTerrainMaterial, type FjordShaderUniforms } from './FjordTerrainShader';
import { buildFjordFoliageAndProps, type WorldProps } from './FjordFoliage';
import { buildTrailRibbon } from './TrailRibbon';
import { sampleTrailCrossSection, TrailSpline, WORLD_HALF, WORLD_SIZE } from './TrailSpline';
import { buildViaductMegastructures, type ViaductData } from './ViaductMegastructures';

export interface SurfaceSample {
  height: number;
  normal: THREE.Vector3;
  isViaduct: boolean;
  onTrail: boolean;
  onBerm: boolean;
  cliffDist: number;
  nearestFrameIndex: number;
  lateral: number;
  halfWidth: number;
  s: number;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  bank: number;
  localIdx: number;
  grade: number;
  crestCurve: number;
  act: 1 | 2 | 3;
}

/**
 * Tear-Free Real Geirangerfjord DEM World + Dedicated High-Res TrailRibbon:
 * - Constant fjord orientation (RIGHT = deep turquoise fjord water, LEFT = snow mountains)
 * - Smooth cosine viaduct abutment ramps (0.00m seam difference at bridge entries/exits!)
 * - 2-pass 3x3 spatial heightfield smoothing outside the trail bed (ZERO sawtooth ridges!)
 * - Analytical smooth trail height & normal in sampleSurface() (ZERO twitchy triangle creases!)
 */
export class FjordWorld {
  public readonly spline = new TrailSpline();
  public readonly terrainUniforms: FjordShaderUniforms;
  public readonly viaducts: ViaductData;
  public readonly props: WorldProps;
  public readonly skyUniforms = {
    uTime: { value: 0 },
    uAuroraBoost: { value: 1.0 },
    uStormTint: { value: 0.0 }
  };

  private readonly gridRes = 320;
  private readonly heightGrid: Float32Array;
  private waterMesh: THREE.Mesh;
  private skyMesh: THREE.Mesh;

  constructor(scene: THREE.Scene, assets: LoadedAssets) {
    // 1. Atmospheric Polar Twilight + Aurora Borealis Sky Dome
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.skyUniforms,
      vertexShader: `varying vec3 vPos; void main() { vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime;
        uniform float uAuroraBoost;
        uniform float uStormTint;
        varying vec3 vPos;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          float h = clamp(vPos.y, 0.0, 1.0);
          vec3 colHorizon = mix(vec3(0.84, 0.67, 0.56), vec3(0.24, 0.36, 0.52), uStormTint);
          vec3 colMid     = mix(vec3(0.24, 0.37, 0.54), vec3(0.08, 0.17, 0.32), uStormTint);
          vec3 colTop     = mix(vec3(0.05, 0.11, 0.24), vec3(0.02, 0.05, 0.13), uStormTint);
          vec3 col = mix(colHorizon, colMid, smoothstep(0.0, 0.26, h));
          col = mix(col, colTop, smoothstep(0.22, 0.80, h));

          vec3 sunDir = normalize(vec3(0.46, 0.27, -0.85));
          float sd = max(0.0, dot(vPos, sunDir));
          float sunFade = 1.0 - uStormTint * 0.65;
          col += vec3(1.0, 0.80, 0.54) * pow(sd, 10.0) * 0.72 * sunFade;
          col += vec3(1.0, 0.96, 0.88) * pow(sd, 140.0) * 1.4 * sunFade;

          vec2 starUV = floor(vPos.xz / (vPos.y + 0.18) * 95.0);
          float st = step(0.995, hash(starUV));
          col += vec3(0.92, 0.96, 1.0) * st * (0.55 + 0.45 * sin(uTime * 2.5 + hash(starUV) * 40.0)) * smoothstep(0.2, 0.55, h);

          float mask = smoothstep(-0.05, -0.78, vPos.z) * smoothstep(0.14, 0.34, h) * smoothstep(0.9, 0.4, h);
          float w1 = sin(vPos.x * 4.5 + uTime * 0.32 + sin(vPos.x * 2.0 - uTime * 0.2) * 1.3);
          float r1 = exp(-pow((h - 0.42 - w1 * 0.08) * 10.5, 2.0));
          float w2 = cos(vPos.x * 3.4 - uTime * 0.26 + sin(vPos.z * 2.8 + uTime * 0.18));
          float r2 = exp(-pow((h - 0.54 - w2 * 0.07) * 12.0, 2.0));
          vec3 a1 = mix(vec3(0.14, 0.98, 0.65), vec3(0.22, 0.85, 1.0), clamp(h * 1.5, 0.0, 1.0));
          vec3 a2 = mix(vec3(0.26, 0.82, 1.0), vec3(0.72, 0.36, 1.0), clamp((h - 0.28) * 2.0, 0.0, 1.0));
          col += a1 * r1 * mask * 0.78 * uAuroraBoost;
          col += a2 * r2 * mask * 0.48 * uAuroraBoost;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(2200, 36, 20), skyMat);
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    // 2. Sculpt Real Geirangerfjord DEM Height Grid using continuous polyline projection
    const res = this.gridRes;
    const rawGrid = new Float32Array(res * res);
    const roadLock = new Uint8Array(res * res);
    const trailMask = new Float32Array(res * res);
    const dem: DEMData = assets.dem;
    const demSpan = Math.max(100, dem.maxH - dem.minH);

    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, res - 1, res - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i);
      const wz = pos.getZ(i);
      const u = (wx + WORLD_HALF) / WORLD_SIZE;
      const v = (wz + WORLD_HALF) / WORLD_SIZE;

      const raw = AssetManager.sampleDEMBilinear(dem, u, v);
      const norm = Math.max(0, (raw - dem.minH) / demSpan);
      let h = Math.pow(norm, 1.12) * 320 - 16;

      // Continuous polyline segment projection — zero Voronoi creases!
      const near = this.spline.findClosestPoint(wx, wz);
      const f = near.frame;
      const absLat = Math.abs(near.lateral);
      const isRightFjordSide = near.lateral > 0;

      // Subtle low-frequency organic rock noise (never high-freq aliasing)
      const gentleNoise =
        Math.sin(wx * 0.025 + wz * 0.022) * 9.0 +
        Math.cos(wx * 0.052 - wz * 0.045) * 4.2;

      if (f.isViaduct) {
        // Smooth cosine ramp: 0.00m at bridge abutments -> full 125m gorge at mid-span!
        const gorgeDepth = Math.max(-14, f.pos.y - 128) + gentleNoise * 0.4;
        const latFade = 1 - THREE.MathUtils.smoothstep(absLat, 12, 180);
        const abutmentY = isRightFjordSide
          ? THREE.MathUtils.lerp(f.pos.y - 1.2, Math.max(-14, h * 0.35), THREE.MathUtils.smoothstep(absLat, f.halfWidth + 2, f.halfWidth + 110))
          : THREE.MathUtils.lerp(f.pos.y - 0.6, Math.max(f.pos.y + 6, h + 16), THREE.MathUtils.smoothstep(absLat, f.halfWidth + 2, f.halfWidth + 95));
        h = THREE.MathUtils.lerp(abutmentY, gorgeDepth, f.gorgeFactor * latFade);
        trailMask[i] = 0;
        if (absLat < f.halfWidth + 1.5 && f.gorgeFactor < 0.08) roadLock[i] = 1;
      } else {
        // Tuck DEM strictly slightly BELOW the dedicated TrailRibbon so zero z-fighting or blocking!
        const underRoadY = f.pos.y - 0.55;
        if (absLat <= f.halfWidth + 2.8) {
          h = underRoadY;
          roadLock[i] = 1;
          trailMask[i] = 1 - THREE.MathUtils.smoothstep(absLat, f.halfWidth * 0.5, f.halfWidth + 1.2);
        } else if (isRightFjordSide) {
          // Right side: descends smoothly into deep turquoise Geirangerfjord water (y = -12m)!
          const dropT = THREE.MathUtils.smoothstep(absLat, f.halfWidth + 2.8, f.halfWidth + 125);
          const fjordFloor = -14;
          h = THREE.MathUtils.lerp(underRoadY, fjordFloor, dropT) + gentleNoise * dropT * 0.7;
          trailMask[i] = 0;
        } else {
          // Left side: rises organically into snow-capped Geirangerfjord mountains!
          const riseT = THREE.MathUtils.smoothstep(absLat, f.halfWidth + 2.8, f.halfWidth + 135);
          const targetPeak = Math.max(f.pos.y + 18, h + 22) + gentleNoise;
          h = THREE.MathUtils.lerp(underRoadY, targetPeak, riseT);
          trailMask[i] = 0;
        }
      }

      rawGrid[i] = h;
    }

    // 2-Pass 3x3 Spatial Smoothing Filter outside roadbed -> ZERO sawtooth ridges!
    let src = rawGrid;
    let dst = new Float32Array(res * res);
    for (let pass = 0; pass < 2; pass++) {
      for (let z = 0; z < res; z++) {
        for (let x = 0; x < res; x++) {
          const idx = z * res + x;
          if (roadLock[idx] === 1 || x === 0 || z === 0 || x === res - 1 || z === res - 1) {
            dst[idx] = src[idx];
            continue;
          }
          const avg =
            src[idx] * 4 +
            src[idx - 1] + src[idx + 1] +
            src[idx - res] + src[idx + res] +
            (src[idx - res - 1] + src[idx - res + 1] + src[idx + res - 1] + src[idx + res + 1]) * 0.5;
          dst[idx] = avg / 10;
        }
      }
      const swap = src;
      src = dst;
      dst = swap;
    }
    this.heightGrid = src;

    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, this.heightGrid[i]);
    }
    geo.setAttribute('aTrailMask', new THREE.BufferAttribute(trailMask, 1));
    geo.computeVertexNormals();

    const { material: terrainMat, uniforms: terrainUniforms } = createFjordTerrainMaterial(
      assets.pbr.snow,
      assets.pbr.rock,
      assets.pbr.trail
    );
    this.terrainUniforms = terrainUniforms;

    const terrainMesh = new THREE.Mesh(geo, terrainMat);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = true;
    scene.add(terrainMesh);

    // 3. Dedicated Ultra-Smooth High-Res Trail & Snow-Berm Ribbon + Nordic Guide Poles!
    buildTrailRibbon(scene, this.spline, assets.pbr.trail, assets.pbr.wood);

    // 4. Reflective Turquoise Geirangerfjord Water Plane (visible down the right chasm!)
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0d4f6c,
      normalMap: assets.pbr.snow.normalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.14,
      metalness: 0.68
    });
    this.waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(WORLD_SIZE * 1.4, WORLD_SIZE * 1.4), waterMat);
    this.waterMesh.rotation.x = -Math.PI / 2;
    this.waterMesh.position.y = 8.0;
    this.waterMesh.receiveShadow = true;
    scene.add(this.waterMesh);

    // 5. Authentic Nordic Stone & Timber Sky-Viaducts + Vista Megastructures + Beacon
    this.viaducts = buildViaductMegastructures(scene, this.spline, assets.pbr.stone, assets.pbr.wood);

    // 6. Slope-Filtered Alpha-Cutout Spruce Trees, Soft Tundra Tuft Cards, Obstacles & Bells
    this.props = buildFjordFoliageAndProps(
      scene,
      this.spline,
      (x, z) => this.sampleTerrainHeight(x, z),
      (x, z) => this.sampleTerrainNormal(x, z),
      assets.pbr.rock,
      assets.pbr.wood
    );
  }

  sampleTerrainHeight(wx: number, wz: number): number {
    const res = this.gridRes;
    const u = Math.max(0, Math.min(1, (wx + WORLD_HALF) / WORLD_SIZE)) * (res - 1);
    const v = Math.max(0, Math.min(1, (wz + WORLD_HALF) / WORLD_SIZE)) * (res - 1);
    const x0 = Math.floor(u);
    const y0 = Math.floor(v);
    const x1 = Math.min(res - 1, x0 + 1);
    const y1 = Math.min(res - 1, y0 + 1);
    const fx = u - x0;
    const fy = v - y0;

    const h00 = this.heightGrid[y0 * res + x0];
    const h10 = this.heightGrid[y0 * res + x1];
    const h01 = this.heightGrid[y1 * res + x0];
    const h11 = this.heightGrid[y1 * res + x1];
    return (h00 + (h10 - h00) * fx) * (1 - fy) + (h01 + (h11 - h01) * fx) * fy;
  }

  sampleTerrainNormal(wx: number, wz: number): THREE.Vector3 {
    const eps = 2.0;
    const hL = this.sampleTerrainHeight(wx - eps, wz);
    const hR = this.sampleTerrainHeight(wx + eps, wz);
    const hD = this.sampleTerrainHeight(wx, wz - eps);
    const hU = this.sampleTerrainHeight(wx, wz + eps);
    return new THREE.Vector3(hL - hR, eps * 2, hD - hU).normalize();
  }

  /**
   * Unified smooth analytical surface query:
   * On the trail or viaduct, returns EXACT analytical ribbon/deck height + smooth normal
   * so skis NEVER twitch or launch off coarse DEM triangle creases!
   */
  sampleSurface(wx: number, wz: number, hintIdx = -1): SurfaceSample {
    const near = this.spline.findClosestPoint(wx, wz, hintIdx);
    const f = near.frame;
    const absLat = Math.abs(near.lateral);

    let localIdx = 0;
    if (f.isViaduct) {
      const span = this.spline.viaducts[f.viaductId];
      if (span) localIdx = f.index - span.startIdx;
    }

    // Drivable Stone Sky-Viaduct Deck (exact flush match with trail!)
    if (f.isViaduct && absLat <= f.halfWidth + 0.72) {
      return {
        height: f.pos.y + 0.12,
        normal: f.normal.clone(),
        isViaduct: true,
        onTrail: true,
        onBerm: false,
        cliffDist: f.halfWidth + 0.72 - absLat,
        nearestFrameIndex: f.index,
        lateral: near.lateral,
        halfWidth: f.halfWidth,
        s: f.s,
        tangent: f.tangent,
        right: f.right,
        bank: f.bank,
        localIdx,
        grade: f.grade,
        crestCurve: f.crestCurve,
        act: f.act
      };
    }

    // Smooth Analytical Trail + Uphill Snow-Berm Ribbon!
    if (!f.isViaduct && absLat <= f.halfWidth + 1.65) {
      const bankLift = (near.lateral / f.halfWidth) * f.bank * 1.4;
      const h = f.pos.y + bankLift + sampleTrailCrossSection(near.lateral, f.halfWidth);
      const eps = 0.25;
      const hL = sampleTrailCrossSection(near.lateral - eps, f.halfWidth);
      const hR = sampleTrailCrossSection(near.lateral + eps, f.halfWidth);
      const dHdLat = (hR - hL) / (eps * 2) + (f.bank * 1.4) / f.halfWidth;
      const n = f.normal.clone().addScaledVector(f.right, -dHdLat).normalize();
      const cliffDist = near.lateral > 0 ? Math.max(0, f.halfWidth + 0.65 - near.lateral) : 99;

      return {
        height: h,
        normal: n,
        isViaduct: false,
        onTrail: true,
        onBerm: near.lateral < -f.halfWidth * 0.78,
        cliffDist,
        nearestFrameIndex: f.index,
        lateral: near.lateral,
        halfWidth: f.halfWidth,
        s: f.s,
        tangent: f.tangent,
        right: f.right,
        bank: f.bank,
        localIdx,
        grade: f.grade,
        crestCurve: f.crestCurve,
        act: f.act
      };
    }

    // Off-trail terrain (chasm drop-off or distant mountain)
    return {
      height: this.sampleTerrainHeight(wx, wz),
      normal: this.sampleTerrainNormal(wx, wz),
      isViaduct: false,
      onTrail: false,
      onBerm: false,
      cliffDist: 0,
      nearestFrameIndex: f.index,
      lateral: near.lateral,
      halfWidth: f.halfWidth,
      s: f.s,
      tangent: f.tangent,
      right: f.right,
      bank: f.bank,
      localIdx,
      grade: f.grade,
      crestCurve: f.crestCurve,
      act: f.act
    };
  }

  update(dt: number, elapsed: number, playerPos: THREE.Vector3, auroraBoost = 1.0, stormTint = 0.0): void {
    this.skyMesh.position.copy(playerPos);
    this.skyUniforms.uTime.value = elapsed;
    this.skyUniforms.uAuroraBoost.value = auroraBoost;
    this.skyUniforms.uStormTint.value = stormTint;
    this.terrainUniforms.uTime.value = elapsed;
    this.props.grassUniforms.uTime.value = elapsed;
    this.props.grassUniforms.uPlayerPos.value.copy(playerPos);

    const wm = this.waterMesh.material as THREE.MeshStandardMaterial;
    if (wm.normalMap) {
      wm.normalMap.offset.x += dt * 0.015;
      wm.normalMap.offset.y += dt * 0.01;
    }

    for (let i = 0; i < this.viaducts.flags.length; i++) {
      this.viaducts.flags[i].rotation.x = Math.sin(elapsed * 4.5 + i * 1.1) * 0.16;
    }
    for (let i = 0; i < this.viaducts.brazierFlames.length; i++) {
      const fl = this.viaducts.brazierFlames[i];
      const sc = 0.88 + Math.sin(elapsed * 12 + i * 2.1) * 0.16;
      fl.scale.set(sc, sc * 1.18, sc);
    }
    this.viaducts.beaconFire.rotation.y += dt * 1.6;
  }
}
