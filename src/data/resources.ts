export type ResId = 'ore' | 'crystal' | 'alloy' | 'data' | 'relic' | 'fuel';

export interface ResourceDef {
  id: ResId;
  name: string;
  short: string;
  color: string;
  desc: string;
}

export const RESOURCES: Record<ResId, ResourceDef> = {
  ore: { id: 'ore', name: 'Ferrite', short: 'FER', color: '#d39a6a', desc: 'Iron-rich mineral ore. The foundation of every machine.' },
  crystal: { id: 'crystal', name: 'Lumen Crystal', short: 'LUM', color: '#8fe3e0', desc: 'Light-storing crystal lattice. Resonates faintly when touched.' },
  alloy: { id: 'alloy', name: 'Alloy', short: 'ALY', color: '#c9ced8', desc: 'Arc-refined ferrite alloy. Structural backbone of industry.' },
  data: { id: 'data', name: 'Research Data', short: 'DAT', color: '#b6a4ff', desc: 'Structured observations. Spent to unlock technology.' },
  fuel: { id: 'fuel', name: 'Propellant', short: 'PRP', color: '#ff9a6a', desc: 'Cracked Lumen propellant. Burns hot and clean in a chemical thruster.' },
  relic: { id: 'relic', name: 'Relic', short: 'REL', color: '#f2cf7a', desc: 'A fragment of the vanished civilization. It hums in your hand.' },
};

export const RES_ORDER: ResId[] = ['ore', 'crystal', 'alloy', 'data', 'fuel', 'relic'];

export type Cost = Partial<Record<ResId, number>>;
