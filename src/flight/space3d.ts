import * as THREE from 'three';
import { BODIES, BODY_BY_ID, type AsteroidDef, POIS, poiPos, shoalAsteroids } from '../data/system';
import type { Mods } from '../render/ship2d';
import { ENTRY_TIME, type FlightState } from './physics';
import { buildShip, type ShipMesh } from './shipmesh';
import { detailTexture, glowTexture, nebulaTexture, type PlanetKind, planetMaps } from './textures';

export interface SpaceView {
  f: FlightState;
  t: number;
  dt: number;
  scanner: boolean;
  /** Asteroid index currently being mined. */
  mining: number | null;
  mined: Record<number, number>;
  reducedMotion: boolean;
  /** Seconds since entering space from the atmosphere (for the reveal shot). */
  sinceOrbit: number;
  /** POI currently being interfaced with (channel beam). */
  channel: string | null;
}

// the sun sits over the hemisphere the ship climbs out of, so the first view of Veyrath is in daylight
const SUN_DIR = new THREE.Vector3(0.25, 0.38, -0.9).normalize();

const atmoVert = `varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz);
  vW = normalize((modelMatrix * vec4(normal,0.0)).xyz); gl_Position = projectionMatrix * mv; }`;
const atmoFrag = `uniform vec3 color; uniform vec3 sunDir; uniform float power; uniform float strength; uniform float back;
  varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main(){ float f = back > 0.5 ? pow(max(0.0, 0.72 - dot(vN, vV)), power) : pow(1.0 - max(dot(vN, vV), 0.0), power);
  float lit = 0.15 + 0.85 * smoothstep(-0.35, 0.6, dot(vW, sunDir));
  float a = f * strength * lit; gl_FragColor = vec4(color * a, a); }`;

interface BodyObj { mesh: THREE.Mesh; clouds?: THREE.Mesh; id: string }

export class SpaceScene {
  renderer: THREE.WebGLRenderer | null = null;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, 1, 0.1, 30000);
  ready = false;
  asteroids: AsteroidDef[] = shoalAsteroids();
  private ship: ShipMesh | null = null;
  private shipKey = '';
  private glowTex!: THREE.Texture;
  private bodies: BodyObj[] = [];
  private astMesh: THREE.InstancedMesh[] = [];
  private astIndex: [number, number][] = []; // asteroid → [mesh, instance]
  private poiObjs = new Map<string, THREE.Object3D>();
  private dust!: THREE.Points;
  private exhaust!: THREE.Points;
  private exhaustData: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number }[] = [];
  private exhaustHead = 0;
  private beam!: THREE.Line;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private sunLight!: THREE.DirectionalLight;
  private fill!: THREE.DirectionalLight;
  private streaks!: THREE.LineSegments;

  constructor(private canvas: HTMLCanvasElement) {}

  /** Heavy one-time setup (textures, geometry). */
  init(quality: 'low' | 'high') {
    if (this.ready) return;
    let r: THREE.WebGLRenderer;
    try {
      r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: quality === 'high', powerPreference: 'high-performance' });
    } catch { return; }
    this.renderer = r;
    r.setPixelRatio(quality === 'high' ? Math.min(2, window.devicePixelRatio || 1) : 1);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.15;
    r.outputColorSpace = THREE.SRGBColorSpace;
    const sc = this.scene;
    this.glowTex = new THREE.CanvasTexture(glowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)'));

    // sky
    const neb = new THREE.CanvasTexture(nebulaTexture());
    neb.colorSpace = THREE.SRGBColorSpace;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(20000, 48, 24), new THREE.MeshBasicMaterial({ map: neb, side: THREE.BackSide, depthWrite: false }));
    sky.renderOrder = -10;
    sc.add(sky);
    const starGeo = new THREE.BufferGeometry();
    const N = 5000, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, rr = Math.sqrt(1 - u * u);
      pos.set([Math.cos(a) * rr * 18000, u * 18000, Math.sin(a) * rr * 18000], i * 3);
      const k = Math.random();
      const c = k < 0.2 ? [0.7, 0.8, 1] : k < 0.35 ? [1, 0.85, 0.7] : k < 0.42 ? [0.6, 1, 0.95] : [1, 1, 1];
      const b = 0.4 + Math.random() ** 3 * 1.6;
      col.set([c[0] * b, c[1] * b, c[2] * b], i * 3);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    sc.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false })));

    // sun
    this.sunLight = new THREE.DirectionalLight(0xfff2e0, 2.6);
    this.sunLight.position.copy(SUN_DIR).multiplyScalar(1000);
    sc.add(this.sunLight);
    sc.add(new THREE.AmbientLight(0x2a2850, 0.55));
    sc.add(new THREE.HemisphereLight(0x5060a0, 0x101018, 0.35));
    // soft key light riding with the camera so the hull never goes flat black when it faces away from the sun
    this.fill = new THREE.DirectionalLight(0xc8d4ff, 0.7);
    sc.add(this.fill, this.fill.target);
    const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xfff0d8, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sunSprite.position.copy(SUN_DIR).multiplyScalar(15000); sunSprite.scale.set(2600, 2600, 1);
    sc.add(sunSprite);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffb070, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    halo.position.copy(sunSprite.position); halo.scale.set(9000, 9000, 1);
    sc.add(halo);

    // bodies
    const detail = new THREE.CanvasTexture(detailTexture());
    detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
    detail.anisotropy = r.capabilities.getMaxAnisotropy();
    for (const b of BODIES) {
      const maps = planetMaps(b.id as PlanetKind, quality === 'high' ? 768 : 512, quality === 'high' ? 384 : 256);
      const map = new THREE.CanvasTexture(maps.map); map.colorSpace = THREE.SRGBColorSpace;
      const em = new THREE.CanvasTexture(maps.emissive); em.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: em, emissive: 0xffffff, emissiveIntensity: b.id === 'ignaros' ? 1.4 : 0.55, roughness: 0.9, metalness: 0 });
      // fine detail so the surface stays textured when the camera skims low over it
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.detailMap = { value: detail };
        sh.fragmentShader = 'uniform sampler2D detailMap;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
          float dA = texture2D(detailMap, vMapUv * vec2(24.0, 12.0)).r;
          float dB = texture2D(detailMap, vMapUv * vec2(96.0, 48.0)).r;
          diffuseColor.rgb *= 0.72 + 0.4 * dA + 0.22 * (dB - 0.5);`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance *= 0.55 + 0.9 * texture2D(detailMap, vMapUv * vec2(48.0, 24.0)).r;`);
      };
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(b.radius, 96, 64), mat);
      mesh.position.set(b.x, 0, b.z);
      mesh.rotation.z = b.id === 'veyrath' ? 0.35 : 0.1;
      sc.add(mesh);
      const obj: BodyObj = { mesh, id: b.id };
      if (maps.clouds) {
        const ct = new THREE.CanvasTexture(maps.clouds); ct.colorSpace = THREE.SRGBColorSpace;
        obj.clouds = new THREE.Mesh(new THREE.SphereGeometry(b.radius * 1.012, 96, 64), new THREE.MeshStandardMaterial({ map: ct, transparent: true, depthWrite: false, roughness: 1 }));
        obj.clouds.position.copy(mesh.position); obj.clouds.rotation.z = mesh.rotation.z;
        sc.add(obj.clouds);
      }
      if (b.kind === 'planet') {
        const color = new THREE.Color(b.atmosphere);
        for (const [scale, back, power, strength] of [[1.09, 1, 4.5, 1.5], [1.012, 0, 3.0, 0.75]] as const) {
          const atmo = new THREE.Mesh(new THREE.SphereGeometry(b.radius * scale, 64, 48), new THREE.ShaderMaterial({
            vertexShader: atmoVert, fragmentShader: atmoFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
            side: back ? THREE.BackSide : THREE.FrontSide,
            uniforms: { color: { value: color }, sunDir: { value: SUN_DIR }, power: { value: power }, strength: { value: strength }, back: { value: back } },
          }));
          atmo.position.copy(mesh.position);
          sc.add(atmo);
        }
      }
      this.bodies.push(obj);
    }

    // asteroids
    const rockGeo = (seed: number) => {
      const geo = new THREE.IcosahedronGeometry(1, 2);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const n = Math.sin(x * 3.1 + seed) * Math.sin(y * 2.7 + seed * 2) * Math.sin(z * 3.3 + seed * 3);
        const k = 0.78 + 0.35 * n + 0.12 * Math.sin(x * 9 + y * 7);
        p.setXYZ(i, x * k, y * k * 0.8, z * k);
      }
      geo.computeVertexNormals();
      return geo;
    };
    const ferMat = new THREE.MeshStandardMaterial({ color: 0x8a6a58, roughness: 0.95, flatShading: true });
    const lumMat = new THREE.MeshStandardMaterial({ color: 0x3a4a5a, emissive: 0x3ce8dc, emissiveIntensity: 0.45, roughness: 0.6, flatShading: true });
    const counts = [0, 0];
    for (const a of this.asteroids) counts[a.res === 'crystal' ? 1 : 0]++;
    this.astMesh = [new THREE.InstancedMesh(rockGeo(1.7), ferMat, counts[0]), new THREE.InstancedMesh(rockGeo(4.2), lumMat, counts[1])];
    const ci = [0, 0];
    this.asteroids.forEach((a) => { const m = a.res === 'crystal' ? 1 : 0; this.astIndex.push([m, ci[m]++]); });
    for (const m of this.astMesh) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); sc.add(m); }

    // points of interest
    const warden = new THREE.Group();
    const gold = new THREE.MeshStandardMaterial({ color: 0xd8b060, metalness: 0.9, roughness: 0.25, emissive: 0x4a3008, emissiveIntensity: 0.6 });
    warden.add(new THREE.Mesh(new THREE.OctahedronGeometry(2.4, 0), gold));
    const ringMat = new THREE.MeshStandardMaterial({ color: 0xf2cf7a, emissive: 0xf2cf7a, emissiveIntensity: 0.8, metalness: 0.6, roughness: 0.3 });
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.12, 8, 64), ringMat); r1.name = 'r1';
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(5.4, 0.08, 8, 64), ringMat); r2.name = 'r2';
    warden.add(r1, r2);
    const wg = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xf2cf7a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.7 }));
    wg.scale.set(14, 14, 1); warden.add(wg);
    sc.add(warden); this.poiObjs.set('warden', warden);

    const derelict = buildShip({ frame: 'skiff', engine: 'chem', tank: 'tankS', cargo: 'cargoS' }, this.glowTex, { weathered: true }).group;
    derelict.scale.setScalar(2.4);
    const blink = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff4a30, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    blink.name = 'blink'; blink.position.set(0.5, 0.9, 0); blink.scale.set(1.2, 1.2, 1); derelict.add(blink);
    const kp = POIS.find((p) => p.id === 'kestrel')!;
    derelict.position.set(kp.x, 2, kp.z);
    sc.add(derelict); this.poiObjs.set('kestrel', derelict);

    const echo = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { time: { value: 0 } },
      vertexShader: atmoVert,
      fragmentShader: `uniform float time; varying vec3 vN; varying vec3 vV; varying vec3 vW;
        void main(){ float rim = pow(1.0 - abs(dot(vN, vV)), 2.0);
        float sw = sin(atan(vW.z, vW.x) * 6.0 + time * 1.5 + vW.y * 8.0) * 0.5 + 0.5;
        float a = rim * (0.5 + 0.5 * sw);
        gl_FragColor = vec4(mix(vec3(0.55,0.35,1.0), vec3(0.6,1.0,0.95), sw) * a, a); }`,
    }));
    const ep = POIS.find((p) => p.id === 'echo')!;
    echo.position.set(ep.x, 0, ep.z);
    sc.add(echo); this.poiObjs.set('echo', echo);

    // speed dust around the camera
    const dg = new THREE.BufferGeometry();
    const dp = new Float32Array(400 * 3);
    for (let i = 0; i < 400; i++) dp.set([(Math.random() - 0.5) * 200, (Math.random() - 0.5) * 80, (Math.random() - 0.5) * 200], i * 3);
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xbfd8ff, size: 0.35, transparent: true, opacity: 0.5, depthWrite: false }));
    sc.add(this.dust);

    // entry streaks
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(160 * 6), 3));
    this.streaks = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    sc.add(this.streaks);

    // exhaust particles
    const eg = new THREE.BufferGeometry();
    const E = 260;
    eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(E * 3), 3));
    eg.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(E), 1));
    for (let i = 0; i < E; i++) this.exhaustData.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1 });
    this.exhaust = new THREE.Points(eg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { color: { value: new THREE.Color(0xffa060) }, tex: { value: this.glowTex } },
      vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = (2.0 + 26.0 * alpha) * (60.0 / -mv.z); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 color; uniform sampler2D tex; varying float vA; void main(){ vec4 t = texture2D(tex, gl_PointCoord); gl_FragColor = vec4(color * t.a * vA, t.a * vA); }',
    }));
    this.exhaust.frustumCulled = false;
    sc.add(this.exhaust);

    // mining / interface beam
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    this.beam = new THREE.Line(bg, new THREE.LineBasicMaterial({ color: 0xffd8a0, transparent: true, blending: THREE.AdditiveBlending }));
    this.beam.visible = false; this.beam.frustumCulled = false;
    sc.add(this.beam);

    this.ready = true;
    this.resize();
  }

  setShip(mods: Mods) {
    const key = JSON.stringify(mods);
    if (key === this.shipKey && this.ship) return;
    if (this.ship) this.scene.remove(this.ship.group);
    this.ship = buildShip(mods, this.glowTex);
    (this.exhaust.material as THREE.ShaderMaterial).uniforms.color.value.set(this.ship.ion ? 0xa080ff : 0xffa060);
    this.scene.add(this.ship.group);
    this.shipKey = key;
  }

  resize() {
    if (!this.renderer) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** World position of an asteroid with its slow drift applied. */
  asteroidPos(i: number, t: number): THREE.Vector3 {
    const a = this.asteroids[i];
    return new THREE.Vector3(a.x + Math.sin(t * 0.05 + a.rot) * 3, a.y, a.z + Math.cos(t * 0.04 + a.rot) * 3);
  }

  remaining(i: number, mined: Record<number, number>): number {
    const a = this.asteroids[i];
    return Math.max(0, a.amount - (mined[i] ?? 0));
  }

  frame(v: SpaceView) {
    if (!this.ready || !this.renderer || !this.ship) return;
    const { f, t, dt } = v;
    const ship = this.ship.group;

    // ---- ship transform
    let heading = f.heading, bank = 0;
    const entry = f.phase === 'entry';
    if (entry) {
      const b = BODY_BY_ID[f.entryBody];
      const k = Math.min(1, f.entryT / ENTRY_TIME);
      const ang = Math.atan2(f.pz - b.z, f.px - b.x);
      const d = b.radius * (1.5 - 0.42 * k * k);
      ship.position.set(b.x + Math.cos(ang) * d, b.radius * 0.18 * (1 - k), b.z + Math.sin(ang) * d);
      heading = ang + Math.PI;
      bank = (Math.sin(t * 13) * 0.02 + f.pitch * 0.25);
    } else {
      ship.position.set(f.px, 0, f.pz);
      bank = -f.sthrottle * 0 + (this.lastHeading !== null ? clamp((f.heading - this.lastHeading) / Math.max(dt, 1e-3) * -0.25, -0.6, 0.6) : 0);
    }
    this.lastHeading = f.heading;
    this.bank += (bank - this.bank) * Math.min(1, dt * 4);
    ship.rotation.set(0, 0, 0);
    ship.rotateY(-heading);
    ship.rotateX(this.bank);
    if (entry) ship.rotateZ(-0.35 + f.pitch * 0.35);

    // ---- engine glow + exhaust
    const thr = entry ? 0 : Math.max(0, f.sthrottle);
    const gs = 0.6 + thr * (2.4 + Math.sin(t * 50) * 0.3);
    this.ship.glow.scale.set(gs, gs, 1);
    (this.ship.glow.material as THREE.SpriteMaterial).opacity = Math.min(1, 0.25 + thr);
    this.ship.light.intensity = thr * 60;
    const plasmaOn = entry;
    this.ship.plasma.visible = plasmaOn;
    if (plasmaOn) {
      const u = (this.ship.plasma.material as THREE.ShaderMaterial).uniforms;
      u.time.value = t;
      u.heat.value = Math.min(1.4, 0.35 + Math.sin(Math.min(1, f.entryT / ENTRY_TIME) * Math.PI) * 0.6 + f.heat * 0.8);
    }
    const noz = this.tmp.copy(this.ship.nozzle).applyMatrix4(ship.matrixWorld.compose(ship.position, ship.quaternion, ship.scale));
    const back = new THREE.Vector3(-Math.cos(heading), 0, -Math.sin(heading));
    const emit = thr > 0.05 ? Math.ceil(thr * 4) : 0;
    for (let i = 0; i < emit; i++) {
      const p = this.exhaustData[this.exhaustHead++ % this.exhaustData.length];
      const sp = 18 + Math.random() * 10;
      p.x = noz.x; p.y = noz.y; p.z = noz.z;
      p.vx = back.x * sp + f.svx * 0.6 + (Math.random() - 0.5) * 3; p.vy = (Math.random() - 0.5) * 3; p.vz = back.z * sp + f.svz * 0.6 + (Math.random() - 0.5) * 3;
      p.max = p.life = 0.35 + Math.random() * 0.35;
    }
    const ep = this.exhaust.geometry.attributes.position as THREE.BufferAttribute, ea = this.exhaust.geometry.attributes.alpha as THREE.BufferAttribute;
    this.exhaustData.forEach((p, i) => {
      if (p.life > 0) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
      ep.setXYZ(i, p.x, p.y, p.z); ea.setX(i, Math.max(0, p.life / p.max));
    });
    ep.needsUpdate = true; ea.needsUpdate = true;

    // ---- bodies spin, POIs animate
    for (const b of this.bodies) {
      b.mesh.rotation.y = t * (b.id === 'veyrath' ? 0.008 : 0.004);
      if (b.clouds) b.clouds.rotation.y = t * 0.011;
    }
    const w = this.poiObjs.get('warden')!;
    const wp = poiPos(POIS[0], t);
    w.position.set(wp.x, 6, wp.z);
    w.rotation.y = t * 0.2;
    w.getObjectByName('r1')!.rotation.x = t * 0.6;
    w.getObjectByName('r2')!.rotation.y = t * 0.45;
    const der = this.poiObjs.get('kestrel')!;
    der.rotation.set(t * 0.03, t * 0.05 + 1, 0.5 + t * 0.02);
    const bl = der.getObjectByName('blink') as THREE.Sprite;
    (bl.material as THREE.SpriteMaterial).opacity = Math.sin(t * 2.2) > 0.6 ? 1 : 0.08;
    const echo = this.poiObjs.get('echo') as THREE.Mesh;
    echo.visible = v.scanner;
    (echo.material as THREE.ShaderMaterial).uniforms.time.value = t;
    echo.rotation.y = t * 0.1;

    // ---- asteroids
    const tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3(), e = new THREE.Euler();
    this.asteroids.forEach((a, i) => {
      const [mi, ii] = this.astIndex[i];
      const rem = this.remaining(i, v.mined) / a.amount;
      const s = rem <= 0 ? 0.0001 : a.size * (0.35 + 0.65 * Math.cbrt(rem));
      tmpP.copy(this.asteroidPos(i, t));
      if (v.mining === i) tmpP.x += Math.sin(t * 60) * 0.06;
      e.set(a.rot + t * 0.05, a.rot * 2 + t * 0.03, 0);
      this.q.setFromEuler(e);
      tmpS.set(s, s, s);
      this.m4.compose(tmpP, this.q, tmpS);
      this.astMesh[mi].setMatrixAt(ii, this.m4);
    });
    for (const m of this.astMesh) m.instanceMatrix.needsUpdate = true;

    // ---- beam (mining or interfacing)
    let beamTo: THREE.Vector3 | null = null;
    if (v.mining !== null) beamTo = this.asteroidPos(v.mining, t);
    else if (v.channel) { const o = this.poiObjs.get(v.channel); if (o) beamTo = o.position.clone(); }
    this.beam.visible = !!beamTo;
    if (beamTo) {
      const bp = this.beam.geometry.attributes.position as THREE.BufferAttribute;
      bp.setXYZ(0, ship.position.x, ship.position.y - 0.6, ship.position.z);
      bp.setXYZ(1, beamTo.x + Math.sin(t * 31) * 0.4, beamTo.y, beamTo.z + Math.cos(t * 27) * 0.4);
      bp.needsUpdate = true;
      (this.beam.material as THREE.LineBasicMaterial).color.set(v.mining !== null ? 0xffd8a0 : 0xf2cf7a);
      (this.beam.material as THREE.LineBasicMaterial).opacity = 0.6 + 0.4 * Math.sin(t * 40);
    }

    // ---- camera
    const speed = Math.hypot(f.svx, f.svz);
    const fwd = new THREE.Vector3(Math.cos(heading), 0, Math.sin(heading));
    let want: THREE.Vector3, look: THREE.Vector3;
    if (entry) {
      const b = BODY_BY_ID[f.entryBody];
      const toC = new THREE.Vector3(b.x, 0, b.z).sub(ship.position).normalize();
      want = ship.position.clone().addScaledVector(toC, -11).add(new THREE.Vector3(0, 5.5, 0));
      look = ship.position.clone().addScaledVector(toC, 30).add(new THREE.Vector3(0, -6, 0));
      const shake = v.reducedMotion ? 0 : 0.12 + f.heat * 0.4;
      want.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
    } else {
      const dist = 15 + speed * 0.06;
      want = ship.position.clone().addScaledVector(fwd, -dist).add(new THREE.Vector3(0, 5.2 + speed * 0.015, 0));
      look = ship.position.clone().addScaledVector(fwd, 12);
      // reveal shot after leaving the atmosphere: start low over the planet, sweep up and back
      if (v.sinceOrbit < 4) {
        const k = smooth(v.sinceOrbit / 4);
        const vey = BODY_BY_ID.veyrath;
        const out = new THREE.Vector3(f.px - vey.x, 0, f.pz - vey.z).normalize();
        // begin high above and behind the climb, the planet's limb filling the lower frame
        const start = ship.position.clone().addScaledVector(out, 26).add(new THREE.Vector3(0, 18, 0)).addScaledVector(fwd, -10);
        want = start.lerp(want, k);
        const lookStart = new THREE.Vector3(vey.x, 0, vey.z).lerp(ship.position, 0.55);
        look = lookStart.lerp(look, k);
      }
    }
    const snap = this.camPos.lengthSq() === 0;
    const kk = snap ? 1 : Math.min(1, dt * (entry ? 6 : 3.2));
    this.camPos.lerp(want, kk);
    this.camLook.lerp(look, snap ? 1 : Math.min(1, dt * 5));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.fill.position.copy(this.camPos).add(new THREE.Vector3(0, 6, 0));
    this.fill.target.position.copy(ship.position);
    const fov = 58 + Math.min(16, speed * 0.12) + (entry ? 6 : 0);
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 2);
    this.camera.updateProjectionMatrix();

    // ---- speed dust follows the camera
    const dp = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < dp.count; i++) {
      let x = dp.getX(i), y = dp.getY(i), z = dp.getZ(i);
      const dx = x - this.camPos.x, dy = y - this.camPos.y, dz = z - this.camPos.z;
      if (Math.abs(dx) > 100) x -= Math.sign(dx) * 200;
      if (Math.abs(dy) > 40) y -= Math.sign(dy) * 80;
      if (Math.abs(dz) > 100) z -= Math.sign(dz) * 200;
      dp.setXYZ(i, x, y, z);
    }
    dp.needsUpdate = true;
    (this.dust.material as THREE.PointsMaterial).opacity = Math.min(0.7, 0.1 + speed * 0.008);

    // ---- entry streaks
    const sm = this.streaks.material as THREE.LineBasicMaterial;
    sm.opacity = entry ? 0.25 + f.heat * 0.5 : 0;
    if (entry) {
      const sp = this.streaks.geometry.attributes.position as THREE.BufferAttribute;
      const b = BODY_BY_ID[f.entryBody];
      const toC = new THREE.Vector3(b.x, 0, b.z).sub(ship.position).normalize();
      for (let i = 0; i < sp.count / 2; i++) {
        const ph = (i * 0.137 + t * 1.7) % 1;
        const ox = Math.sin(i * 12.9) * 9, oy = Math.cos(i * 7.3) * 6, oz = Math.sin(i * 3.1) * 9;
        const base = ship.position.clone().addScaledVector(toC, 25 - ph * 45).add(new THREE.Vector3(ox, oy, oz));
        sp.setXYZ(i * 2, base.x, base.y, base.z);
        const tail = base.clone().addScaledVector(toC, -3.5);
        sp.setXYZ(i * 2 + 1, tail.x, tail.y, tail.z);
      }
      sp.needsUpdate = true;
    }

    this.renderer.render(this.scene, this.camera);
  }

  private lastHeading: number | null = null;
  private bank = 0;

  /** Screen position (CSS px) of a world point; `on` false when behind the camera. */
  project(x: number, y: number, z: number): { x: number; y: number; on: boolean } {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    const on = p.z < 1;
    return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight, on };
  }
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (k: number) => { const x = clamp(k, 0, 1); return x * x * (3 - 2 * x); };
