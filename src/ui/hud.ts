import type { Side } from '../game/court';
import type { Level, Mode } from '../game/game';
import type { Match } from '../game/match';
import type { EndReason } from '../game/rally';
import type { Quality, ShotType } from '../game/shots';
import { T } from './strings';

/**
 * The HTML layer over the game: the score (match) or rally counter (practice), hit
 * call-outs, the point result, the serve hint and the end-of-match card.
 */
export class Hud {
  private readonly rallyPill: HTMLElement;
  private readonly rally: HTMLElement;
  private readonly best: HTMLElement;
  private readonly scorePill: HTMLElement;
  private readonly pts: Record<Side, HTMLElement>;
  private readonly games: Record<Side, HTMLElement>;
  private readonly cpuLevel: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly pop: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly result: HTMLElement;
  private popTimer = 0;
  private bannerTimer = 0;
  private lastScore = '';
  /** Who the other team is called: 'CPU', or 'Rivals' online against people. */
  private them = T.cpu;
  onAgain: () => void = () => {};
  onMenu: () => void = () => {};

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="rally-pill" hidden><span class="label">${T.rally}</span><b class="count">0</b><span class="best">${T.best(0)}</span></div>
       <div class="score-pill" hidden>
         <div class="who near"><span class="avatar">${T.you}</span><span class="games"></span></div>
         <b class="pts near">0</b><b class="pts far">0</b>
         <div class="who far"><span class="games"></span><span class="avatar cpu"><span class="them">${T.cpu}</span><small></small></span></div>
       </div>
       <div class="score-tag" hidden></div>
       <div class="pop" hidden></div>
       <div class="banner" hidden><span class="big"></span><span class="sub"></span></div>
       <div class="serve-hint" hidden><span class="how">${T.serveHint}</span><span class="auto" hidden></span></div>
       <div class="result" hidden>
         <div class="result-card">
           <h2></h2><p class="games-line"></p><p class="stats-line"></p>
           <div class="menu-actions">
             <button class="btn primary" data-act="again">${T.playAgain} <kbd>Enter</kbd></button>
             <button class="btn" data-act="menu">${T.menu}</button>
           </div>
         </div>
       </div>`,
    );
    const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
    this.rallyPill = q('.rally-pill');
    this.rally = q('.rally-pill .count');
    this.best = q('.rally-pill .best');
    this.scorePill = q('.score-pill');
    this.pts = { near: q('.pts.near'), far: q('.pts.far') };
    this.games = { near: q('.who.near .games'), far: q('.who.far .games') };
    this.cpuLevel = q('.avatar.cpu small');
    this.tag = q('.score-tag');
    this.pop = q('.pop');
    this.banner = q('.banner');
    this.sub = q('.banner .sub');
    this.hint = q('.serve-hint');
    this.result = q('.result');
    q('[data-act="again"]').addEventListener('click', () => this.onAgain());
    q('[data-act="menu"]').addEventListener('click', () => this.onMenu());
  }

  /** The result card's second button: back to the room, or to the start menu. */
  setMenuLabel(text: string): void {
    this.result.querySelector('[data-act="menu"]')!.textContent = text;
  }

  /** Clears the match layer: no score, call-outs, hint or result (for the home screen). */
  hideAll(): void {
    for (const el of [this.rallyPill, this.scorePill, this.tag, this.result, this.banner, this.pop, this.hint]) el.hidden = true;
  }

  /**
   * Who the other team is: the computer (at `level`), or people online, named on the
   * scoreboard by `names` and called 'Rivals' in the call-outs.
   */
  setRivals(names: string | null): void {
    this.them = names ? T.rivalsWord : T.cpu;
    // The badge is small: 'Rivals' against people (their names in the tooltip), like 'You'.
    const badge = this.scorePill.querySelector<HTMLElement>('.them')!;
    badge.textContent = names ? T.rivalsWord : T.cpu;
    badge.title = names ?? '';
    this.cpuLevel.style.display = names === null ? '' : 'none';
  }

  /** Switches between the practice and match layouts. */
  setMode(mode: Mode, level: Level): void {
    this.rallyPill.hidden = mode !== 'practice';
    this.scorePill.hidden = mode !== 'match';
    this.tag.hidden = true;
    this.result.hidden = true;
    this.banner.hidden = true;
    this.pop.hidden = true;
    this.cpuLevel.textContent = T.level[level];
    this.lastScore = '';
  }

  setRally(hits: number, best: number): void {
    const text = String(hits);
    if (this.rally.textContent !== text) {
      this.rally.textContent = text;
      bump(this.rally);
    }
    this.best.textContent = T.best(best);
  }

  setScore(match: Match, serving: boolean): void {
    const key = `${match.score.near}-${match.score.far}-${match.games.near}-${match.games.far}-${match.server}-${serving}`;
    if (key === this.lastScore) return;
    this.lastScore = key;
    for (const side of ['near', 'far'] as const) {
      const text = String(match.score[side]);
      if (this.pts[side].textContent !== text) {
        this.pts[side].textContent = text;
        bump(this.pts[side]);
      }
      this.pts[side].classList.toggle('serving', match.server === side);
      const need = match.gamesToWin;
      this.games[side].innerHTML =
        need > 1 ? Array.from({ length: need }, (_, i) => `<i class="${i < match.games[side] ? 'won' : ''}"></i>`).join('') : '';
    }
    let tag = '';
    if (!match.over) {
      const gp = match.gamePoint;
      const isMatchPoint = gp && match.games[gp] + 1 >= match.gamesToWin;
      if (match.deuce) tag = T.deuce;
      else if (gp) tag = isMatchPoint ? (gp === 'near' ? T.matchPoint : T.cpuMatchPoint(this.them)) : gp === 'near' ? T.gamePoint : T.cpuGamePoint(this.them);
    }
    this.tag.textContent = tag;
    this.tag.hidden = !tag;
  }

  /** Switches the serve hint to name the on-screen buttons. */
  setTouch(): void {
    this.hint.querySelector('.how')!.innerHTML = T.serveHintTouch;
  }

  /** `autoIn`: online, seconds left before the serve goes by itself (shown for the last few). */
  showServeHint(show: boolean, autoIn: number | null = null): void {
    if (this.hint.hidden !== !show) this.hint.hidden = !show;
    const auto = this.hint.querySelector<HTMLElement>('.auto')!;
    const text = show && autoIn !== null && autoIn <= 3 ? T.autoServe(Math.ceil(autoIn)) : '';
    if (auto.textContent !== text) auto.textContent = text;
    auto.hidden = !text;
  }

  /** Big bouncy call-out over the net for the player's notable hits. */
  hit(side: Side, shot: ShotType, quality: Quality): void {
    if (side !== 'near' || shot.startsWith('serve')) return;
    let text: string | null = null;
    if (quality === 'perfect') text = shot === 'smash' ? T.smash : T.perfect;
    else if (shot === 'smash') text = T.smash;
    else if (quality === 'weak') text = T.late;
    if (text) this.showPop(text, quality, 0.9);
  }

  whiff(): void {
    this.showPop(T.miss, 'weak', 0.7);
  }

  private showPop(text: string, cls: string, seconds: number): void {
    this.pop.textContent = text;
    this.pop.className = `pop ${cls}`;
    this.pop.hidden = false;
    void this.pop.offsetWidth;
    this.pop.classList.add('show');
    this.popTimer = seconds;
  }

  /** Result of a rally. `gameWon` adds the game call. */
  point(winner: Side, reason: EndReason, mode: Mode, gameWon: Side | null, score: string): void {
    let big: string;
    if (reason === 'fault') big = T.fault;
    else if (reason === 'net') big = T.net;
    else if (reason === 'out') big = T.out;
    else if (mode === 'practice') big = winner === 'near' ? T.in : T.missed;
    else big = winner === 'near' ? T.point : T.cpuPoint(this.them);
    let sub = mode === 'match' ? (winner === 'near' ? T.yourPoint : T.cpusPoint(this.them)) : '';
    if (reason === 'fault') sub = T.faultSub;
    if (gameWon) {
      big = T.game;
      sub = T.gameSub(gameWon === 'near', score, this.them);
    }
    this.banner.querySelector('.big')!.textContent = big;
    this.sub.textContent = sub;
    this.banner.className = `banner ${winner === 'near' ? 'win' : 'lose'}`;
    this.banner.hidden = false;
    void this.banner.offsetWidth;
    this.banner.classList.add('show');
    this.bannerTimer = gameWon ? 2.6 : 1.4;
  }

  showResult(match: Match, stats?: { longest: number; perfect: number; smashes: number; winners: number }): void {
    const won = match.winner === 'near';
    this.result.querySelector('h2')!.textContent = won ? T.win : T.lose;
    this.result.querySelector('.games-line')!.textContent = match.history.map((g) => `${g.near}–${g.far}`).join('  ·  ');
    this.result.querySelector('.stats-line')!.innerHTML = stats ? T.stats(stats) : '';
    this.result.className = `result ${won ? 'win' : 'lose'}`;
    this.result.hidden = false;
    this.tag.hidden = true;
  }

  get resultVisible(): boolean {
    return !this.result.hidden;
  }

  update(dt: number): void {
    if (this.popTimer > 0 && (this.popTimer -= dt) <= 0) this.pop.hidden = true;
    if (this.bannerTimer > 0 && (this.bannerTimer -= dt) <= 0) this.banner.hidden = true;
  }
}

function bump(el: HTMLElement): void {
  el.classList.remove('bump');
  void el.offsetWidth; // restart the animation
  el.classList.add('bump');
}
