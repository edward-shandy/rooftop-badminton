import { describe, expect, it } from 'vitest';
import type { GameConfig } from '../game/game';
import type { PlayerInput } from '../game/rally';
import { fromWire, MatchHost, toWire } from './host';
import { Predictor } from './predict';
import type { ServerMessage, WireInput } from './protocol';

const SINGLES: GameConfig = { mode: 'match', level: 'normal', match: { pointsToWin: 11, bestOf: 1 }, format: 'singles', humans: ['near0'] };
const idle = (presses: PlayerInput['presses'] = []): PlayerInput => ({ move: { x: 0, forward: 0, run: false }, presses, aim: null });

describe('wire inputs', () => {
  it('round-trip movement and aim', () => {
    const w = toWire({ move: { x: 0.5, forward: -1, run: true }, presses: [], aim: -0.25 });
    expect(w).toEqual({ x: 0.5, f: -1, r: 1, a: -0.25 });
    expect(fromWire(w)).toEqual({ move: { x: 0.5, forward: -1, run: true }, presses: [], aim: -0.25 });
  });

  it('the host drops nonsense', () => {
    const host = new MatchHost(SINGLES, 5);
    host.input('near0', [{ t: -1, x: 0, f: 0 }, { t: 9999, x: 0, f: 0 }, { t: 1, x: 7, f: 'x', p: ['power', 'kick'] }, null]);
    host.input('far0', [{ t: 1, x: 1, f: 0 }]); // nobody sits there
    host.stepTo(3);
    expect(host.state().acks).toEqual({ near0: 1 });
  });
});

describe('an online match', () => {
  it('applies a press on the tick the browser played it', () => {
    const host = new MatchHost(SINGLES, 5);
    // You serve first: a press for tick 10, sent ahead of time.
    host.input('near0', [{ t: 10, x: 0, f: 0, p: ['power'] } satisfies WireInput]);
    host.stepTo(10);
    expect(host.game.rally.phase).toBe('serve');
    host.step();
    expect(host.game.rally.phase).toBe('play');
    const hit = host.state().events.find((e) => e.event.type === 'hit');
    expect(hit?.tick).toBe(10);
  });

  it('a browser ahead of the server predicts the same serve and keeps in step', () => {
    const host = new MatchHost(SINGLES, 9);
    const start = host.start();
    const client = new Predictor(start.config, start.seed, 'near0', start.tick, start.snap);
    const LEAD = 6;
    const inFlight: { at: number; m: Extract<ServerMessage, { type: 'state' }> }[] = [];
    let predictedHitAt = -1;
    for (let frame = 0; frame < 600; frame++) {
      // The browser runs LEAD ticks ahead and presses serve on its tick 30.
      while (client.tick < host.tick + LEAD) {
        const t = client.tick;
        const input = idle(t === 30 ? ['power'] : []);
        if (t === 30) host.input('near0', [{ t, x: 0, f: 0, p: ['power'] }]);
        for (const e of client.advance(input)) if (e.type === 'hit' && e.side === 'near' && predictedHitAt < 0) predictedHitAt = t;
      }
      host.step();
      if (host.tick % 4 === 0) inFlight.push({ at: host.tick + 3, m: host.state() });
      while (inFlight.length && inFlight[0].at <= host.tick) client.receive(inFlight.shift()!.m);
    }
    expect(predictedHitAt).toBe(30);
    // Once the server's latest state is in and replayed, the browser agrees with it on the
    // score and where everyone stands.
    const last = host.state();
    client.receive(last);
    expect(client.game.match!.score).toEqual(host.game.match!.score);
    expect(Math.abs(client.player('far', 0).x - host.game.rally.teams.far[0].x)).toBeLessThan(0.5);
  });
});
