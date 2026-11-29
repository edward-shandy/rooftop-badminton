// A short buzz on the player's own hits, on phones that can vibrate (Android browsers;
// iPhones do not let web pages vibrate).

export const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && matchMedia('(pointer: coarse)').matches;

/** Buzz length in ms for a hit: stronger for a smash, a double tap for PERFECT. */
export function buzzHit(shot: string, quality: string): void {
  if (!canVibrate) return;
  const base = shot === 'smash' ? 28 : 12;
  try {
    navigator.vibrate(quality === 'perfect' ? [base, 40, 14] : base);
  } catch {
    // some browsers throw without a recent tap; nothing to do
  }
}
