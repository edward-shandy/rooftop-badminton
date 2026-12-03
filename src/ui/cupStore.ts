// The cup you are playing against the computer, kept in the browser so it can be picked
// up later, and the setup you last used for a new one.

import { cupMax, CUP_MIN, DEFAULT_CUP, type Cup, type CupSetup } from '../game/cup';

const CUP_KEY = 'rooftop-badminton:cup';
const SETUP_KEY = 'rooftop-badminton:cup-setup';

export interface SavedCup {
  cup: Cup;
  /** Seed for the next simulated match, so results do not repeat. */
  nextSeed: number;
  /** Keep simulating round after round (you are out and chose to watch it to the end). */
  watching: boolean;
}

export function loadCup(): SavedCup | null {
  try {
    const raw = localStorage.getItem(CUP_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as SavedCup;
    // A cup from an older version, or corrupt: start afresh rather than break.
    if (!saved?.cup?.rounds?.length || !Array.isArray(saved.cup.entrants) || !Array.isArray(saved.cup.lines)) return null;
    return { cup: saved.cup, nextSeed: Number(saved.nextSeed) || 1, watching: saved.watching === true };
  } catch {
    return null;
  }
}

export function saveCup(saved: SavedCup | null): void {
  try {
    if (saved) localStorage.setItem(CUP_KEY, JSON.stringify(saved));
    else localStorage.removeItem(CUP_KEY);
  } catch {
    // not fatal: the cup just will not be there after a reload
  }
}

export function loadCupSetup(): CupSetup {
  try {
    const s = JSON.parse(localStorage.getItem(SETUP_KEY) ?? 'null') as Partial<CupSetup> | null;
    if (!s) return { ...DEFAULT_CUP, match: { ...DEFAULT_CUP.match } };
    const format = s.format === 'doubles' ? 'doubles' : 'singles';
    return {
      format,
      entrants: Math.max(CUP_MIN, Math.min(cupMax(format), Math.round(Number(s.entrants) || DEFAULT_CUP.entrants))),
      match: { pointsToWin: s.match?.pointsToWin === 11 ? 11 : 21, bestOf: s.match?.bestOf === 3 ? 3 : 1 },
      rivals: s.rivals === 'easy' || s.rivals === 'normal' || s.rivals === 'hard' ? s.rivals : 'mixed',
    };
  } catch {
    return { ...DEFAULT_CUP, match: { ...DEFAULT_CUP.match } };
  }
}

export function saveCupSetup(setup: CupSetup): void {
  try {
    localStorage.setItem(SETUP_KEY, JSON.stringify(setup));
  } catch {
    // not fatal
  }
}
