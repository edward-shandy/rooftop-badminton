import type { Side } from '../game/court';
import type { Level, Mode } from '../game/game';
import type { Match } from '../game/match';
import type { EndReason } from '../game/rally';
import type { Quality, ShotType } from '../game/shots';

const LEVEL_NAME: Record<Level, string> = { easy: 'Mudah', normal: 'Normal', hard: 'Sulit' };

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
  onAgain: () => void = () => {};
  onMenu: () => void = () => {};

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="rally-pill" hidden><span class="label">Rally</span><b class="count">0</b><span class="best">Terbaik 0</span></div>
       <div class="score-pill" hidden>
         <div class="who near"><span class="avatar">Kamu</span><span class="games"></span></div>
         <b class="pts near">0</b><b class="pts far">0</b>
         <div class="who far"><span class="games"></span><span class="avatar cpu">CPU<small></small></span></div>
       </div>
       <div class="score-tag" hidden></div>
       <div class="pop" hidden></div>
       <div class="banner" hidden><span class="big"></span><span class="sub"></span></div>
       <div class="serve-hint" hidden><kbd>Z</kbd> servis tinggi &nbsp;·&nbsp; <kbd>X</kbd> servis pendek</div>
       <div class="result" hidden>
         <div class="result-card">
           <h2></h2><p class="games-line"></p>
           <div class="menu-actions">
             <button class="btn primary" data-act="again">Main lagi <kbd>Enter</kbd></button>
             <button class="btn" data-act="menu">Menu</button>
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

  /** Switches between the practice and match layouts. */
  setMode(mode: Mode, level: Level): void {
    this.rallyPill.hidden = mode !== 'practice';
    this.scorePill.hidden = mode !== 'match';
    this.tag.hidden = true;
    this.result.hidden = true;
    this.banner.hidden = true;
    this.pop.hidden = true;
    this.cpuLevel.textContent = LEVEL_NAME[level];
    this.lastScore = '';
  }

  setRally(hits: number, best: number): void {
    const text = String(hits);
    if (this.rally.textContent !== text) {
      this.rally.textContent = text;
      bump(this.rally);
    }
    this.best.textContent = `Terbaik ${best}`;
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
      if (match.deuce) tag = 'Deuce';
      else if (gp) tag = isMatchPoint ? (gp === 'near' ? 'Match point!' : 'Match point lawan') : gp === 'near' ? 'Game point!' : 'Game point lawan';
    }
    this.tag.textContent = tag;
    this.tag.hidden = !tag;
  }

  showServeHint(show: boolean): void {
    if (this.hint.hidden === !show) return;
    this.hint.hidden = !show;
  }

  /** Big bouncy call-out over the net for the player's notable hits. */
  hit(side: Side, shot: ShotType, quality: Quality): void {
    if (side !== 'near' || shot.startsWith('serve')) return;
    let text: string | null = null;
    if (quality === 'perfect') text = shot === 'smash' ? 'SMASH!' : 'PERFECT!';
    else if (shot === 'smash') text = 'SMASH!';
    else if (quality === 'weak') text = 'Telat…';
    if (text) this.showPop(text, quality, 0.9);
  }

  whiff(): void {
    this.showPop('Meleset!', 'weak', 0.7);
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
    if (reason === 'fault') big = 'FAULT!';
    else if (reason === 'net') big = 'NET!';
    else if (reason === 'out') big = 'OUT!';
    else if (mode === 'practice') big = winner === 'near' ? 'MASUK!' : 'Lolos…';
    else big = winner === 'near' ? 'POIN!' : 'Poin lawan';
    let sub = mode === 'match' ? (winner === 'near' ? 'Poin untukmu' : 'Poin untuk CPU') : '';
    if (reason === 'fault') sub = 'Servis keluar kotak';
    if (gameWon) {
      big = 'GAME!';
      sub = `${gameWon === 'near' ? 'Kamu' : 'CPU'} menang game ini · ${score}`;
    }
    this.banner.querySelector('.big')!.textContent = big;
    this.sub.textContent = sub;
    this.banner.className = `banner ${winner === 'near' ? 'win' : 'lose'}`;
    this.banner.hidden = false;
    void this.banner.offsetWidth;
    this.banner.classList.add('show');
    this.bannerTimer = gameWon ? 2.6 : 1.4;
  }

  showResult(match: Match): void {
    const won = match.winner === 'near';
    this.result.querySelector('h2')!.textContent = won ? 'MENANG!' : 'Kalah…';
    this.result.querySelector('.games-line')!.textContent = match.history.map((g) => `${g.near}–${g.far}`).join('  ·  ');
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
