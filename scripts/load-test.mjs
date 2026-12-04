// Load test for online cups: N bot players open a cup lobby on a room server, get ready,
// start the cup, and play their matches (moving and swinging like people) until there is a
// champion or time runs out. Reports how steadily match states arrive (they should come
// every 33 ms), how much each player receives, and anything that went wrong.
//
//   node scripts/load-test.mjs [--url ws://localhost:8790] [--people 12] [--format singles|doubles]
//                              [--points 11] [--seconds 240]
//
// TRACE=1 also prints every message bot 0 gets other than match states, and per-type
// message counts at the end. Doubles pairs the bots two to a team. Use a local server (`npm run dev:server`); against
// the live one it uses a real room code for a few minutes, so keep it short there.

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const URL_BASE = arg('url', 'ws://localhost:8790');
const PEOPLE = Number(arg('people', 12));
const FORMAT = arg('format', 'singles') === 'doubles' ? 'doubles' : 'singles';
const POINTS = Number(arg('points', 11)) === 21 ? 21 : 11;
const SECONDS = Number(arg('seconds', 240));
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

const t0 = performance.now();
const elapsed = () => ((performance.now() - t0) / 1000).toFixed(1);
const problems = [];

class Bot {
  constructor(i) {
    this.i = i;
    this.cid = `loadtest-${code}-${String(i).padStart(2, '0')}`;
    this.bytes = 0;
    this.messages = 0;
    this.gaps = [];
    this.lastState = 0;
    this.match = null; // { tick, at }
    this.lobby = null;
    this.you = null;
    this.matches = 0;
    this.sent = 0;
  }

  open() {
    const mode = this.i === 0 ? 'create' : 'join';
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${URL_BASE}/ws/${code}?cid=${this.cid}&mode=${mode}`);
      this.ws = ws;
      ws.onopen = () => {
        const hello = { type: 'hello', name: `Bot${this.i}`, character: '' };
        if (this.i === 0) hello.cup = { format: FORMAT, entrants: FORMAT === 'doubles' ? Math.ceil(PEOPLE / 2) : PEOPLE, match: { pointsToWin: POINTS, bestOf: 1 }, rivals: 'normal' };
        this.send(hello);
        resolve();
      };
      ws.onerror = (e) => reject(new Error(`bot ${this.i}: ${e.message ?? 'socket error'}`));
      ws.onclose = (e) => {
        if (!done) problems.push(`bot ${this.i} closed at ${elapsed()} s: ${e.code} ${e.reason}`);
      };
      ws.onmessage = (e) => this.receive(String(e.data));
    });
  }

  send(m) {
    if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  receive(text) {
    this.bytes += text.length;
    this.messages++;
    const m = JSON.parse(text);
    const now = performance.now();
    const st = (this.types ??= {});
    st[m.type] = st[m.type] ?? [0, 0];
    st[m.type][0]++;
    st[m.type][1] += text.length;
    if (process.env.TRACE && this.i === 0 && m.type !== 'state' && m.type !== 'pong') console.log(elapsed(), 'bot0 got', m.type, text.length, m.type === 'cup' ? JSON.stringify(m.starts) + JSON.stringify(m.live) : '');
    switch (m.type) {
      case 'lobby':
        this.lobby = m.lobby;
        this.you = m.you;
        break;
      case 'missing':
      case 'full':
      case 'taken':
      case 'replaced':
        problems.push(`bot ${this.i} refused: ${m.type}`);
        break;
      case 'cup':
        cup = m.cup;
        // Ready for any match of ours counting down.
        if (Object.keys(m.starts).length && !this.match) this.send({ type: 'matchReady' });
        break;
      case 'start':
        this.match = { tick: m.tick, at: now };
        this.lastState = now;
        this.matches++;
        break;
      case 'state':
        if (this.match) {
          if (this.lastState) this.gaps.push(now - this.lastState);
          this.lastState = now;
          this.match = { tick: m.tick, at: now };
        }
        break;
      case 'end':
        this.match = null;
        this.lastState = 0;
        break;
    }
  }

  /** Inputs like a browser: ahead of the server by about 100 ms, a swing now and then. */
  play(k) {
    if (!this.match) return;
    const t = this.match.tick + Math.round((performance.now() - this.match.at) / (1000 / 120)) + 12;
    const input = { t, x: Math.round(Math.sin(k / 25 + this.i) * 1000) / 1000, f: Math.round(Math.cos(k / 31 + this.i) * 1000) / 1000 };
    if (k % 30 === this.i % 30) input.p = ['power'];
    this.send({ type: 'input', inputs: [input] });
    this.sent++;
  }
}

let cup = null;
let done = false;
const champion = () => {
  const final = cup?.rounds?.at(-1)?.[0];
  return final?.winner ?? null;
};

const bots = Array.from({ length: PEOPLE }, (_, i) => new Bot(i));
console.log(`room ${code} on ${URL_BASE}: ${PEOPLE} people, ${FORMAT}, games to ${POINTS}`);
await bots[0].open();
await new Promise((r) => setTimeout(r, 300));
for (const b of bots.slice(1)) {
  await b.open();
  await new Promise((r) => setTimeout(r, 60));
}
await new Promise((r) => setTimeout(r, 500));
const lobby = bots[0].lobby;
console.log(`lobby: ${lobby?.people.length ?? 0} people in it, draw of ${lobby?.setup.entrants}`);
if (FORMAT === 'doubles') {
  // Pair 1 with 0, 3 with 2, ...
  for (let i = 1; i < PEOPLE; i += 2) {
    const mate = bots[i - 1].lobby.people.find((p) => p.id === bots[i - 1].you);
    bots[i].send({ type: 'lobbyEdit', edit: { kind: 'team', team: mate.team } });
    await new Promise((r) => setTimeout(r, 60));
  }
  await new Promise((r) => setTimeout(r, 300));
}
for (const b of bots.slice(1)) b.send({ type: 'lobbyEdit', edit: { kind: 'ready', ready: true } });
await new Promise((r) => setTimeout(r, 500));
bots[0].send({ type: 'start' });

// Each bot plays at about 60 frames a second, like a browser.
let k = 0;
const frame = setInterval(() => {
  k++;
  for (const b of bots) b.play(k);
}, 16);
const report = setInterval(() => {
  const live = bots.filter((b) => b.match).length;
  console.log(`${elapsed()} s: ${live} bots in a match; round ${cup ? cup.rounds.findIndex((r) => r.some((m) => !m.winner)) + 1 : '-'} of ${cup?.rounds.length ?? '-'}`);
}, 10_000);

await new Promise((resolve) => {
  const check = setInterval(() => {
    if (champion() || (performance.now() - t0) / 1000 > SECONDS) {
      clearInterval(check);
      resolve();
    }
  }, 250);
});
done = true;
clearInterval(frame);
clearInterval(report);
const secs = (performance.now() - t0) / 1000;
for (const b of bots) b.send({ type: 'bye' });

const all = bots.flatMap((b) => b.gaps).sort((a, b) => a - b);
const pct = (p) => (all.length ? all[Math.min(all.length - 1, Math.floor(all.length * p))].toFixed(0) : '-');
console.log(`\n${champion() ? `champion after ${secs.toFixed(0)} s` : `stopped after ${secs.toFixed(0)} s, no champion yet`}`);
console.log(`match states: ${all.length} received; gap ms p50 ${pct(0.5)} p95 ${pct(0.95)} p99 ${pct(0.99)} max ${pct(1)}; over 100 ms: ${all.filter((g) => g > 100).length}`);
const kb = bots.map((b) => b.bytes / secs / 1024);
console.log(`received per person: avg ${(kb.reduce((a, b) => a + b, 0) / kb.length).toFixed(1)} KB/s, most ${Math.max(...kb).toFixed(1)} KB/s; matches played per bot ${bots.map((b) => b.matches).join(' ')}`);
if (process.env.TRACE) for (const b of bots.slice(0, 3)) console.log(`bot ${b.i}`, JSON.stringify(b.types), 'lastState', b.lastState ? ((performance.now() - b.lastState) / 1000).toFixed(1) + ' s ago' : '-');
console.log(problems.length ? `problems:\n  ${problems.join('\n  ')}` : 'no problems');
setTimeout(() => process.exit(problems.length ? 1 : 0), 300);
