/** Veyrath art direction: cool mineral lavenders, deep teal moss, luminous cyan crystal, warm human machinery. */
export const PAL = {
  mineral: [78, 74, 102],
  mineralLight: [104, 98, 128],
  moss: [32, 64, 63],
  mossLight: [52, 96, 88],
  sand: [124, 120, 150],
  rock: [52, 50, 70],
  rockTop: [74, 71, 96],
  water: [10, 38, 52],
  waterDeep: [6, 20, 34],
  shore: [110, 230, 220],
  cliff: [14, 12, 24],
  hull: '#d9d5cc',
  hullShade: '#a9a59c',
  hullDark: '#6f6c68',
  steel: '#434956',
  steelDark: '#2a2e38',
  steelLight: '#6b7384',
  amber: '#ffb35a',
  cyan: '#7ff3ff',
  crystal: '#8fe3e0',
  crystalCore: '#e8fffd',
  crystalDeep: '#2f8f9e',
  ore: '#a5643e',
  oreDark: '#5a3424',
  oreFleck: '#e0b48c',
  gold: '#f2cf7a',
  violet: '#b48cff',
};

export type RGB = readonly number[];
export const mix = (a: RGB, b: RGB, t: number): [number, number, number] =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const rgb = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
