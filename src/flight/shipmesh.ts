import * as THREE from 'three';
import type { Mods } from '../render/ship2d';

/**
 * Builds the spacecraft from its modules. Local +X is forward, +Y is up.
 * Returns the group plus handles for animated parts.
 */
export interface ShipMesh {
  group: THREE.Group;
  nozzle: THREE.Vector3; // local exhaust origin
  glow: THREE.Sprite;
  light: THREE.PointLight;
  plasma: THREE.Mesh;
  ion: boolean;
}

const hullMat = () => new THREE.MeshStandardMaterial({ color: 0xe6e1d6, roughness: 0.45, metalness: 0.25 });
const darkMat = () => new THREE.MeshStandardMaterial({ color: 0x3a3640, roughness: 0.6, metalness: 0.5 });
const steelMat = () => new THREE.MeshStandardMaterial({ color: 0x7d8494, roughness: 0.4, metalness: 0.7 });
const amberMat = () => new THREE.MeshStandardMaterial({ color: 0xffb35a, emissive: 0x3a1c00, roughness: 0.5 });

export function buildShip(m: Mods, glowTex: THREE.Texture, opts: { weathered?: boolean } = {}): ShipMesh {
  const g = new THREE.Group();
  const hull = hullMat();
  if (opts.weathered) { hull.color.set(0x6f6a62); hull.roughness = 0.9; }
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); g.add(mesh); return mesh;
  };
  // fuselage: capsule lying along X
  add(new THREE.CapsuleGeometry(0.62, 2.4, 6, 16), hull, 0, 0, 0, 0, 0, Math.PI / 2);
  // cockpit canopy
  const glass = new THREE.MeshStandardMaterial({ color: 0x1d5f6a, emissive: opts.weathered ? 0x000000 : 0x2fbfd0, emissiveIntensity: 0.35, roughness: 0.1, metalness: 0.9 });
  add(new THREE.SphereGeometry(0.5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2.4), glass, 1.05, 0.28, 0, 0, 0, -0.5);
  // amber stripe
  add(new THREE.CylinderGeometry(0.64, 0.64, 0.16, 20, 1, true), amberMat(), 0.2, 0, 0, 0, 0, Math.PI / 2);
  const ion = m.engine === 'ion';
  const nozzle = new THREE.Vector3(-2.2, 0, 0);
  if (m.engine === 'chem') {
    add(new THREE.CylinderGeometry(0.32, 0.62, 0.9, 18, 1, true), darkMat(), -2.0, 0, 0, 0, 0, Math.PI / 2).material = new THREE.MeshStandardMaterial({ color: 0x5c4a3e, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide });
    nozzle.set(-2.5, 0, 0);
  } else if (ion) {
    add(new THREE.CylinderGeometry(0.5, 0.55, 0.5, 18), darkMat(), -1.9, 0, 0, 0, 0, Math.PI / 2);
    const ring = new THREE.MeshStandardMaterial({ color: 0x8c70ff, emissive: 0x6a4cff, emissiveIntensity: 1.2 });
    for (const x of [-2.15, -2.35]) add(new THREE.TorusGeometry(0.42, 0.06, 8, 24), ring, x, 0, 0, 0, Math.PI / 2, 0);
    nozzle.set(-2.45, 0, 0);
  }
  if (m.tank === 'tankS') {
    for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.42, 16, 12), hull, -0.5, -0.1, s * 0.82);
  } else if (m.tank === 'tankL') {
    for (const s of [-1, 1]) {
      add(new THREE.CapsuleGeometry(0.34, 2.0, 4, 12), hull, -0.4, -0.1, s * 0.9, 0, 0, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 12), amberMat(), 0.2, -0.1, s * 0.9, 0, 0, Math.PI / 2);
    }
  }
  if (m.cargo) {
    add(new THREE.BoxGeometry(1.3, 0.6, 0.9), darkMat(), -0.4, -0.72, 0);
    add(new THREE.BoxGeometry(1.34, 0.08, 0.94), amberMat(), -0.4, -0.5, 0);
  }
  if (m.shield) {
    add(new THREE.SphereGeometry(0.68, 18, 10, 0, Math.PI * 2, 0, Math.PI / 3), new THREE.MeshStandardMaterial({ color: 0x22202a, roughness: 0.95 }), 1.85, 0, 0, 0, 0, -Math.PI / 2);
  }
  if (m.scanner) {
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.6), steelMat(), -0.2, 0.85, 0);
    add(new THREE.ConeGeometry(0.42, 0.2, 18, 1, true), new THREE.MeshStandardMaterial({ color: 0xd8d4cc, side: THREE.DoubleSide, metalness: 0.4 }), -0.2, 1.2, 0, Math.PI, 0, 0);
  }
  if (m.avionics) {
    const fin = new THREE.BoxGeometry(0.7, 0.05, 0.5);
    for (const s of [-1, 1]) add(fin, steelMat(), -1.5, 0, s * 0.75, 0, 0, 0);
    add(new THREE.BoxGeometry(0.6, 0.5, 0.05), steelMat(), -1.5, 0.5, 0);
  }
  if (opts.weathered) {
    // torn plating
    add(new THREE.BoxGeometry(0.9, 0.04, 0.5), darkMat(), 0.4, 0.6, 0.2, 0.4, 0.2, 0.6);
  }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: ion ? 0xb090ff : 0xffb070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.position.copy(nozzle); glow.scale.set(0.01, 0.01, 1);
  g.add(glow);
  const light = new THREE.PointLight(ion ? 0xa080ff : 0xffa050, 0, 30, 2);
  light.position.copy(nozzle); g.add(light);
  // re-entry plasma sheath: an open cone around the nose
  const plasmaMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { time: { value: 0 }, heat: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform float time; uniform float heat; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){ float s = n(vec2(vUv.x*12.0, vUv.y*6.0 - time*9.0)) * 0.6 + n(vec2(vUv.x*30.0, vUv.y*14.0 - time*17.0)) * 0.4;
        float edge = smoothstep(0.0, 0.35, vUv.y) * (1.0 - vUv.y);
        float a = heat * edge * (0.45 + s);
        vec3 c = mix(vec3(1.0,0.35,0.1), vec3(1.0,0.95,0.8), s*heat);
        gl_FragColor = vec4(c * a, a); }`,
  });
  const plasma = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3.4, 24, 1, true), plasmaMat);
  plasma.rotation.z = -Math.PI / 2; plasma.position.set(1.3, 0, 0); plasma.visible = false;
  g.add(plasma);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = false; } });
  return { group: g, nozzle, glow, light, plasma, ion };
}
