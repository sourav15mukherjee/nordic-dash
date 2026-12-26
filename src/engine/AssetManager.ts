import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

export interface PBRSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

export interface DEMData {
  size: number;
  heights: Float32Array;
  minH: number;
  maxH: number;
}

export interface LoadedAssets {
  envMap: THREE.Texture;
  hdriTex: THREE.Texture;
  dem: DEMData;
  pbr: {
    snow: PBRSet;
    rock: PBRSet;
    trail: PBRSet;
    stone: PBRSet;
    wood: PBRSet;
  };
}

export class AssetManager {
  private texLoader = new THREE.TextureLoader();
  private rgbeLoader = new RGBELoader();
  private pmrem: THREE.PMREMGenerator;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
  }

  private async loadTex(url: string, isColor: boolean, repeat = 1): Promise<THREE.Texture> {
    const tex = await this.texLoader.loadAsync(url);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private async loadPBRSet(slot: string, repeat = 1): Promise<PBRSet> {
    const base = `./assets/textures/${slot}`;
    const [map, normalMap, roughnessMap] = await Promise.all([
      this.loadTex(`${base}_diff.jpg`, true, repeat),
      this.loadTex(`${base}_nor.jpg`, false, repeat),
      this.loadTex(`${base}_rough.jpg`, false, repeat)
    ]);
    return { map, normalMap, roughnessMap };
  }

  private loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load DEM tile: ${url}`));
      img.src = url;
    });
  }

  private async loadDEM(): Promise<DEMData> {
    const [t00, t10, t01, t11] = await Promise.all([
      this.loadImage('./assets/dem/tile_0_0.png'),
      this.loadImage('./assets/dem/tile_1_0.png'),
      this.loadImage('./assets/dem/tile_0_1.png'),
      this.loadImage('./assets/dem/tile_1_1.png')
    ]);

    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(t00, 0, 0, 256, 256);
    ctx.drawImage(t10, 256, 0, 256, 256);
    ctx.drawImage(t01, 0, 256, 256, 256);
    ctx.drawImage(t11, 256, 256, 256, 256);

    const data = ctx.getImageData(0, 0, size, size).data;
    const heights = new Float32Array(size * size);
    let minH = Infinity;
    let maxH = -Infinity;

    for (let i = 0; i < size * size; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      // Mapzen Terrarium encoding
      const h = (r * 256 + g + b / 256) - 32768;
      heights[i] = h;
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }

    return { size, heights, minH, maxH };
  }

  static sampleDEMBilinear(dem: DEMData, u: number, v: number): number {
    const s = dem.size;
    const cu = Math.max(0, Math.min(1, u)) * (s - 1);
    const cv = Math.max(0, Math.min(1, v)) * (s - 1);
    const x0 = Math.floor(cu);
    const y0 = Math.floor(cv);
    const x1 = Math.min(s - 1, x0 + 1);
    const y1 = Math.min(s - 1, y0 + 1);
    const fx = cu - x0;
    const fy = cv - y0;

    const h00 = dem.heights[y0 * s + x0];
    const h10 = dem.heights[y0 * s + x1];
    const h01 = dem.heights[y1 * s + x0];
    const h11 = dem.heights[y1 * s + x1];

    const h0 = h00 + (h10 - h00) * fx;
    const h1 = h01 + (h11 - h01) * fx;
    return h0 + (h1 - h0) * fy;
  }

  async loadAll(onProgress?: (label: string, pct: number) => void): Promise<LoadedAssets> {
    onProgress?.('Decoding Geirangerfjord DEM tiles…', 15);
    const demPromise = this.loadDEM();

    onProgress?.('Loading polar HDR environment…', 35);
    const hdriPromise = this.rgbeLoader.loadAsync('./assets/hdri/arctic_sky_1k.hdr');

    onProgress?.('Loading photoscanned PBR textures…', 60);
    const pbrPromise = Promise.all([
      this.loadPBRSet('snow', 1),
      this.loadPBRSet('rock', 1),
      this.loadPBRSet('trail', 1),
      this.loadPBRSet('stone', 2),
      this.loadPBRSet('wood', 1)
    ]);

    const [dem, hdriTex, [snow, rock, trail, stone, wood]] = await Promise.all([
      demPromise,
      hdriPromise,
      pbrPromise
    ]);

    onProgress?.('Baking IBL lighting cubemap…', 90);
    hdriTex.mapping = THREE.EquirectangularReflectionMapping;
    const envMap = this.pmrem.fromEquirectangular(hdriTex).texture;

    onProgress?.('Ready!', 100);
    return {
      envMap,
      hdriTex,
      dem,
      pbr: { snow, rock, trail, stone, wood }
    };
  }

  static makeCanvasTex(
    w: number,
    h: number,
    drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    repeatX = 1,
    repeatY = 1,
    isColor = true
  ): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    drawFn(ctx, w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = 4;
    if (repeatX > 1 || repeatY > 1) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
    }
    return tex;
  }

  dispose(): void {
    this.pmrem.dispose();
  }
}
