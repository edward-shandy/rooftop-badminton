// The tutorial's on-screen parts: a card at the top that says what to try next (with a
// Skip button, and at the end Play / Keep practising), and the timing ring that closes in
// on the spot where the shuttle can be met, showing which key to press and when.

import type { Quality } from '../game/shots';
import { Tutorial, type TutorialStep, type TutorialTip } from '../game/tutorial';
import { T } from './strings';

/** The ring starts closing this many seconds before the moment to press. */
export const RING_LEAD = 0.6;
const TIP_SECONDS = 2.2;

export class Coach {
  private readonly card: HTMLElement;
  private readonly stepEl: HTMLElement;
  private readonly title: HTMLElement;
  private readonly text: HTMLElement;
  private readonly progress: HTMLElement;
  private readonly tipEl: HTMLElement;
  private readonly doneActions: HTMLElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly skipBtn: HTMLButtonElement;
  private readonly ringEl: HTMLElement;
  private readonly closing: HTMLElement;
  private readonly key: HTMLElement;
  private tipTimer = 0;
  onSkip: () => void = () => {};
  onPlay: () => void = () => {};
  onKeepPractising: () => void = () => {};

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="timing-ring" hidden aria-hidden="true"><i class="target"></i><i class="closing"></i><span class="key"></span></div>
       <section class="coach" hidden aria-live="polite">
         <div class="coach-head"><span class="coach-step"></span><b class="coach-title"></b>
           <button type="button" class="coach-skip">${T.skip}</button></div>
         <p class="coach-text"></p>
         <p class="coach-progress" hidden></p>
         <p class="coach-tip" hidden></p>
         <div class="coach-done" hidden>
           <button type="button" class="btn primary" data-act="play"></button>
           <button type="button" class="btn" data-act="practise">${T.keepPractising}</button>
         </div>
       </section>`,
    );
    const q = <E extends HTMLElement>(s: string) => root.querySelector<E>(s)!;
    this.card = q('.coach');
    this.stepEl = q('.coach-step');
    this.title = q('.coach-title');
    this.text = q('.coach-text');
    this.progress = q('.coach-progress');
    this.tipEl = q('.coach-tip');
    this.doneActions = q('.coach-done');
    this.playBtn = q('.coach-done [data-act="play"]');
    this.skipBtn = q('.coach-skip');
    this.ringEl = q('.timing-ring');
    this.closing = q('.timing-ring .closing');
    this.key = q('.timing-ring .key');
    const blurThen = (f: () => void) => (e: Event) => {
      (e.currentTarget as HTMLElement).blur(); // keep Space a shot key
      f();
    };
    this.skipBtn.addEventListener('click', blurThen(() => this.onSkip()));
    this.playBtn.addEventListener('click', blurThen(() => this.onPlay()));
    q('.coach-done [data-act="practise"]').addEventListener('click', blurThen(() => this.onKeepPractising()));
  }

  get visible(): boolean {
    return !this.card.hidden;
  }

  /** True while the end card with its buttons is up. */
  get finished(): boolean {
    return this.visible && !this.doneActions.hidden;
  }

  /** Shows the card for the tutorial's current step. `practice` names the end button. */
  show(t: Tutorial, touch: boolean, practice: boolean): void {
    const step = t.step as Exclude<TutorialStep, never>;
    const copy = T.tutorial[step];
    const done = step === 'done';
    this.card.hidden = false;
    this.card.classList.toggle('done', done);
    this.stepEl.textContent = done ? '' : `${t.number}/${Tutorial.TEACHING_STEPS}`;
    this.stepEl.hidden = done;
    this.title.textContent = copy.title;
    this.text.innerHTML = copy.text(touch);
    this.skipBtn.hidden = done;
    this.doneActions.hidden = !done;
    this.playBtn.textContent = T.tutorial.play(practice);
    this.setProgress(t);
    this.tipEl.hidden = true;
    this.tipTimer = 0;
    // Restart the little entrance animation.
    this.card.classList.remove('enter');
    void this.card.offsetWidth;
    this.card.classList.add('enter');
  }

  setProgress(t: Tutorial): void {
    const on = t.step === 'return';
    this.progress.hidden = !on;
    if (on) this.progress.textContent = T.tutorial.return.progress(t.count, 2);
  }

  tip(tip: TutorialTip): void {
    if (!tip) return;
    this.tipEl.textContent = T.tutorial.tips[tip];
    this.tipEl.className = `coach-tip ${tip}`;
    this.tipEl.hidden = false;
    this.tipTimer = TIP_SECONDS;
  }

  hide(): void {
    this.card.hidden = true;
    this.ringEl.hidden = true;
  }

  /**
   * Places the timing ring at a screen point, closing in over the last RING_LEAD seconds
   * before the moment to press. Green when standing right for a PERFECT, yellow for a
   * good hit, orange when it is only just in reach. It shows when, not which key: both
   * keys hit the shuttle there, so the only word on it is "Smash!" when the shuttle is
   * high enough for one. Null hides it.
   */
  ring(at: { x: number; y: number } | null, secondsLeft = 0, quality: Quality = 'good', smash = false): void {
    // Called every frame: the page is only touched where something changed.
    if (!at || secondsLeft > RING_LEAD) {
      if (!this.ringEl.hidden) this.ringEl.hidden = true;
      return;
    }
    if (this.ringEl.hidden) this.ringEl.hidden = false;
    this.ringEl.style.transform = `translate(${at.x}px, ${at.y}px)`;
    const k = Math.max(0, secondsLeft) / RING_LEAD;
    this.closing.style.transform = `translate(-50%, -50%) scale(${1 + k * 2.2})`;
    const cls = `timing-ring ${quality}${secondsLeft <= 0.05 ? ' now' : ''}`;
    if (this.ringEl.className !== cls) this.ringEl.className = cls;
    const label = smash ? T.smashChance : '';
    if (this.key.textContent !== label) this.key.textContent = label;
    if (this.key.hidden !== !label) this.key.hidden = !label;
  }

  update(dt: number): void {
    if (this.tipTimer > 0 && (this.tipTimer -= dt) <= 0) this.tipEl.hidden = true;
  }
}
