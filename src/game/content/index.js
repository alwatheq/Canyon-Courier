// All chapters in curriculum order.
import { CH01_04 } from './ch01-04.js';

export const CHAPTERS = [...CH01_04];

export function allMissions() {
  const out = [];
  for (const ch of CHAPTERS) for (const m of ch.missions) out.push({ chapter: ch, mission: m });
  return out;
}
export function findMission(id) { return allMissions().find((x) => x.mission.id === id) || null; }
