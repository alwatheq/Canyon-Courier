// All chapters in curriculum order.
import { CH01_04 } from './ch01-04.js';
import { CH05_08 } from './ch05-08.js';
import { CASEBOOK } from './casebook.js';
import { CH09_12 } from './ch09-12.js';

export const CHAPTERS = [...CH01_04, ...CH05_08, CASEBOOK, ...CH09_12];

export function allMissions() {
  const out = [];
  for (const ch of CHAPTERS) for (const m of ch.missions) out.push({ chapter: ch, mission: m });
  return out;
}
export function findMission(id) { return allMissions().find((x) => x.mission.id === id) || null; }
