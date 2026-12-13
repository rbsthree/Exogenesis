/**
 * Procedural textures for the space layer. Planet maps are sampled on the unit sphere
 * (3D noise), so equirectangular seams and pole pinching disappear.
 */

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 144665) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function noise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c000 = hash3(xi, yi, zi, seed), c100 = hash3(xi + 1, yi, zi, seed);
  const c010 = hash3(xi, yi + 1, zi, seed), c110 = hash3(xi + 1, yi + 1, zi, seed);
  const c001 = hash3(xi, yi, zi + 1, seed), c101 = hash3(xi + 1, yi, zi + 1, seed);
  const c011 = hash3(xi, yi + 1, zi + 1, seed), c111 = hash3(xi + 1, yi + 1, zi + 1, seed);
  return l(l(l(c000, c100, u), l(c010, c110, u), v), l(l(c001, c101, u), l(c011, c111, u), v), w);
}

export function fbm3(x: number, y: number, z: number, seed: number, oct = 5): number {
  let a = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) { sum += a * noise3(x * f, y * f, z * f, seed + i * 17); norm += a; a *= 0.5; f *= 2.03; }
  return sum / norm;
}

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ss = (e0: number, e1: number, x: number) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export type PlanetKind = 'veyrath' | 'ignaros' | 'seren';

export interface PlanetMaps { map: HTMLCanvasElement; emissive: HTMLCanvasElement; clouds?: HTMLCanvasElement }

/** Equirectangular colour + emissive (+ cloud) maps for a body. */
export function planetMaps(kind: PlanetKind, W = 768, H = 384): PlanetMaps {
  const map = document.createElement('canvas'); map.width = W; map.height = H;
  const em = document.createElement('canvas'); em.width = W; em.height = H;
  const mg = map.getContext('2d')!, eg = em.getContext('2d')!;
  const mi = mg.createImageData(W, H), ei = eg.createImageData(W, H);
  let cl: HTMLCanvasElement | undefined, ci: ImageData | undefined, cg: CanvasRenderingContext2D | undefined;
  if (kind === 'veyrath') { cl = document.createElement('canvas'); cl.width = W; cl.height = H; cg = cl.getContext('2d')!; ci = cg.createImageData(W, H); }
  for (let j = 0; j < H; j++) {
    const lat = (0.5 - (j + 0.5) / H) * Math.PI;
    const cy = Math.sin(lat), cr = Math.cos(lat);
    for (let i = 0; i < W; i++) {
      const lon = ((i + 0.5) / W) * Math.PI * 2;
      const x = Math.cos(lon) * cr, z = Math.sin(lon) * cr, y = cy;
      let c: RGB, e: RGB = [0, 0, 0];
      const k = (j * W + i) * 4;
      if (kind === 'veyrath') {
        const h = fbm3(x * 2.2 + 5, y * 2.2, z * 2.2, 11, 6);
        const m = fbm3(x * 3.1, y * 3.1 + 9, z * 3.1, 23, 5);
        const fine = fbm3(x * 14, y * 14, z * 14, 3, 3);
        // basins of Lumen water, mossy lowlands, lavender mineral uplands, dark plateaus
        c = mix([78, 74, 102], [32, 64, 63], ss(0.45, 0.6, m));
        c = mix(c, [104, 98, 128], ss(0.55, 0.7, h) * (1 - ss(0.5, 0.6, m)) * 0.8);
        c = mix(c, [44, 42, 60], ss(0.66, 0.74, h));
        const water = ss(0.4, 0.37, h);
        c = mix(c, [10, 52, 66], water);
        c = mix(c, [60, 180, 176], ss(0.37, 0.4, h) * ss(0.42, 0.4, h) * 0.7); // luminous shorelines
        const ice = ss(0.78, 0.92, Math.abs(y) + (fine - 0.5) * 0.2);
        c = mix(c, [210, 220, 236], ice);
        const shade = 0.82 + fine * 0.36;
        c = [c[0] * shade, c[1] * shade, c[2] * shade];
        // crystal fields glow on the night side
        const crystal = ss(0.7, 0.78, fbm3(x * 9, y * 9, z * 9, 41, 3)) * (1 - water) * (1 - ice);
        e = [60 * crystal + 30 * water * 0.3, 230 * crystal + 70 * water * 0.3, 220 * crystal + 70 * water * 0.3];
        // clouds
        const cn = fbm3(x * 3 + 2, y * 6, z * 3, 77, 6);
        const band = 0.5 + 0.5 * Math.sin(y * 9 + cn * 4);
        const ca = ss(0.5, 0.72, cn * 0.8 + band * 0.25);
        ci!.data[k] = 236; ci!.data[k + 1] = 236; ci!.data[k + 2] = 250; ci!.data[k + 3] = ca * 235;
      } else if (kind === 'ignaros') {
        const h = fbm3(x * 2.5, y * 2.5, z * 2.5, 5, 6);
        const r = 1 - Math.abs(fbm3(x * 5, y * 5, z * 5, 61, 5) - 0.5) * 2; // ridged → crack network
        const fine = fbm3(x * 16, y * 16, z * 16, 9, 3);
        c = mix([22, 16, 18], [64, 40, 34], ss(0.4, 0.7, h));
        c = mix(c, [110, 96, 92], ss(0.72, 0.8, h) * 0.5);
        const lava = ss(0.86, 0.95, r) * (1 - ss(0.68, 0.76, h)) + ss(0.36, 0.3, h);
        c = mix(c, [255, 110, 30], Math.min(1, lava));
        const shade = 0.75 + fine * 0.5;
        c = [c[0] * shade, c[1] * shade, c[2] * shade];
        e = [255 * Math.min(1, lava), 120 * Math.min(1, lava) * Math.min(1, lava), 30 * lava];
      } else {
        // Seren: grey regolith with suspiciously regular hexagonal craters
        const fine = fbm3(x * 10, y * 10, z * 10, 13, 4);
        const g = 120 + fine * 70;
        c = [g, g * 0.97, g * 1.04];
        const hx = Math.sin(lon * 18) * Math.sin(lat * 18 + Math.PI / 2);
        const crater = ss(0.92, 0.98, Math.abs(hx));
        c = mix(c, [70, 68, 80], crater * 0.6);
        const rim = ss(0.86, 0.9, Math.abs(hx)) * (1 - crater);
        c = mix(c, [190, 188, 200], rim * 0.5);
        e = [120 * crater * 0.15, 240 * crater * 0.15, 235 * crater * 0.15];
      }
      mi.data[k] = c[0]; mi.data[k + 1] = c[1]; mi.data[k + 2] = c[2]; mi.data[k + 3] = 255;
      ei.data[k] = e[0]; ei.data[k + 1] = e[1]; ei.data[k + 2] = e[2]; ei.data[k + 3] = 255;
    }
  }
  mg.putImageData(mi, 0, 0); eg.putImageData(ei, 0, 0);
  if (cg && ci) cg.putImageData(ci, 0, 0);
  return { map, emissive: em, clouds: cl };
}

/** Deep-field nebula for the sky sphere: Nadir's violet dust lanes and a teal glow. */
export function nebulaTexture(W = 1024, H = 512): HTMLCanvasElement {
  const lowW = 384, lowH = 192;
  const low = document.createElement('canvas'); low.width = lowW; low.height = lowH;
  const lg = low.getContext('2d')!;
  const img = lg.createImageData(lowW, lowH);
  for (let j = 0; j < lowH; j++) {
    const lat = (0.5 - (j + 0.5) / lowH) * Math.PI;
    for (let i = 0; i < lowW; i++) {
      const lon = ((i + 0.5) / lowW) * Math.PI * 2;
      const x = Math.cos(lon) * Math.cos(lat), y = Math.sin(lat), z = Math.sin(lon) * Math.cos(lat);
      // galactic band tilted across the sky
      const band = Math.exp(-((y * 0.9 + x * 0.35) ** 2) * 9);
      const n = fbm3(x * 2.4, y * 2.4, z * 2.4, 101, 6);
      const n2 = fbm3(x * 4.5 + 3, y * 4.5, z * 4.5, 202, 5);
      const dust = ss(0.45, 0.75, n) * (0.35 + band);
      const lane = ss(0.55, 0.62, n2) * band;
      let r = 6 + 70 * dust + 30 * band, g = 4 + 26 * dust + 30 * band * n2, b = 14 + 90 * dust + 40 * band;
      // teal emission pocket
      const teal = ss(0.62, 0.8, fbm3(x * 3 + 7, y * 3, z * 3, 303, 4)) * (0.4 + band);
      r += 10 * teal; g += 70 * teal; b += 70 * teal;
      r *= 1 - lane * 0.7; g *= 1 - lane * 0.7; b *= 1 - lane * 0.6;
      const k = (j * lowW + i) * 4;
      img.data[k] = Math.min(255, r); img.data[k + 1] = Math.min(255, g); img.data[k + 2] = Math.min(255, b); img.data[k + 3] = 255;
    }
  }
  lg.putImageData(img, 0, 0);
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const og = out.getContext('2d')!;
  og.imageSmoothingQuality = 'high';
  og.drawImage(low, 0, 0, W, H);
  // faint distant galaxies
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * W, y = H * 0.15 + Math.random() * H * 0.7, r = 2 + Math.random() * 6;
    const gr = og.createRadialGradient(x, y, 0, x, y, r * 2);
    gr.addColorStop(0, 'rgba(255,240,230,0.35)'); gr.addColorStop(1, 'rgba(180,160,255,0)');
    og.fillStyle = gr; og.save(); og.translate(x, y); og.scale(1.8, 0.7); og.rotate(Math.random()); og.translate(-x, -y);
    og.fillRect(x - r * 2, y - r * 2, r * 4, r * 4); og.restore();
  }
  return out;
}

export function glowTexture(inner: string, outer: string, size = 128): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, inner); gr.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.55)')); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return c;
}

/** Seamlessly tiling grey detail noise, used to break up planet maps seen up close. */
export function detailTexture(N = 256): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, img = g.createImageData(N, N);
  const lattice = (x: number, y: number, P: number, seed: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const h = (a: number, b: number) => hash3(((a % P) + P) % P, ((b % P) + P) % P, 0, seed);
    const a = h(xi, yi), b = h(xi + 1, yi), cc = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v;
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let sum = 0, amp = 0.5, norm = 0;
    for (let o = 0, P = 8; o < 5; o++, P *= 2) { sum += amp * lattice((i / N) * P, (j / N) * P, P, 70 + o); norm += amp; amp *= 0.55; }
    const val = Math.max(0, Math.min(255, (sum / norm) * 255));
    const k = (j * N + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = val; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}
