// What the player last chose, kept in the browser: singles or doubles, the computer's
// level, match length, character look (A/B test), and their own name and character.

import type { Format, Level } from '../game/game';
import { cleanName, isPerson } from '../game/room';
import { STYLE_NAMES, type StyleName } from '../render/character';

const STORE_KEY = 'rooftop-badminton:menu';

export interface Prefs {
  format: Format;
  level: Level;
  points: 11 | 21;
  bestOf: 1 | 3;
  /** Character look, for A/B testing the styles. */
  style: StyleName;
  name: string;
  character: string;
}

const DEFAULTS: Prefs = { format: 'singles', level: 'normal', points: 11, bestOf: 1, style: 'chibi', name: '', character: 'ace' };

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      // Only the known keys: older versions kept other settings under the same name.
      const saved = JSON.parse(raw) as Partial<Prefs>;
      const p: Prefs = { ...DEFAULTS };
      for (const key of Object.keys(DEFAULTS) as (keyof Prefs)[]) if (saved[key] !== undefined) (p as unknown as Record<string, unknown>)[key] = saved[key];
      if (p.format !== 'doubles') p.format = 'singles';
      if (!['easy', 'normal', 'hard'].includes(p.level)) p.level = DEFAULTS.level;
      if (p.points !== 21) p.points = 11;
      if (p.bestOf !== 3) p.bestOf = 1;
      if (!STYLE_NAMES.includes(p.style)) p.style = DEFAULTS.style;
      p.name = cleanName(String(p.name ?? ''));
      if (!isPerson(p.character)) p.character = DEFAULTS.character;
      return p;
    }
  } catch {
    // storage blocked or corrupt: fall back to defaults
  }
  return { ...DEFAULTS };
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(p));
  } catch {
    // not fatal
  }
}
