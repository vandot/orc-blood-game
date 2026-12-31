// Plays what a game asks to be heard (../CONTRACT.md, "Sound"). The game's own module makes the samples, once, in a thread
// beside the page. Without a sound device, or in a browser that refuses, the game goes on in silence and nobody is told:
// nothing here may throw or write to the console.
import { readExtras } from './heard.js';
export const RATE = 48000;
/** At once, at most. The faintest one goes first. Notes have places of their own, so a pan full of them never cuts off a blow. */
export const MOST = 24, NOTES = 32;
/** Seconds a change of loudness takes. A jump would be a click. */
export const SOFT = 0.02, FADE = 0.09;
export const COMPRESSOR = { threshold: -9, knee: 6, ratio: 12, attack: 0.003, release: 0.18 };
/** Mixer channels, and how music and ambient step back while audible dialogue plays. */
export const CHANNELS = ['sfx', 'music', 'dialogue', 'ambient'];
export const DUCK = { music: 0.25, ambient: 0.4, attack: 0.03, release: 0.4, floor: 0.02 };
const channelOf = (s) => (CHANNELS.includes(s?.channel) ? s.channel : 'sfx');
const fullMix = () => ({ sfx: 1, music: 1, dialogue: 1, ambient: 1 });
/** Seconds a sound may come too late. */
const LATE = 0.25;
/** Notes keep the game's own time and not that of the pictures, which take none, one or two steps at once: each begins so many seconds after its step
 *  should have been. Further ahead than `AHEAD` that time is no longer true, and it is set anew. A film waits as long. */
export const WAIT = 0.025, AHEAD = 0.12;
/** How much louder a resonance is than what lies around it, in dB. */
const RINGS = 18;
/** Seconds a change of pitch takes, and one of a filter or a side. */
const BEND = 0.04, TURN = 0.05;

/** Three thousandths of a second at an end that isn't silent: cut off in the middle of a wave, a recording ticks. */
export function softened(x) {
  const n = Math.min(144, x.length >> 1), last = x.length - 1;
  if (Math.abs(x[0]) > 0.005) for (let i = 0; i < n; i++) x[i] *= i / n;
  if (Math.abs(x[last]) > 0.005) for (let i = 0; i < n; i++) x[last - i] *= i / n;
}
/** A sound file as an AudioBuffer, with all its channels. It needs no key and no sound device, so the tools hear with it the same as the page. One reader
 *  for all files: browsers count them. `bytes` are gone after it. One that sounds `once` comes and goes softly. */
let reader = null;
export async function decoded(bytes, once) {
  reader ??= new OfflineAudioContext(1, 1, RATE);
  const whole = await reader.decodeAudioData(bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer);
  if (once) for (let c = 0; c < whole.numberOfChannels; c++) softened(whole.getChannelData(c));
  return whole;
}

/** The lines of orc_heard: [{ hold, name, loud, pitch, at, reach }] (with `key` for loops, `note` for notes, and what else the line says, see heard.js),
 *  and `.mixes`: [{ channel, loud }]. */
export function readHeard(text) {
  const out = [], mixes = new Map(), count = new Map();
  for (const line of text.split('\n')) {
    const w = line.split(' ');
    if (w[0] === 'mix' && w.length === 3 && CHANNELS.includes(w[1])) {
      const loud = Number(w[2]);
      if (Number.isFinite(loud)) mixes.set(w[1], Math.max(0, Math.min(1, loud)));
      continue;
    }
    const extra = w.findIndex((x) => x.includes('=')), more = extra < 0 ? {} : readExtras(w.splice(extra));
    if ((w[0] !== 'play' && w[0] !== 'hold' && w[0] !== 'note') || (w.length !== 4 && w.length !== 8) || !more) continue;
    const [loud, pitch, x, y, z, reach] = w.slice(2).map(Number), one = { hold: w[0] === 'hold', name: w[1], loud, pitch, at: x === undefined ? null : [x, y, z], reach, ...(w[0] === 'note' && { note: true }), ...more };
    // Two of a name are told apart by their order, or by their number, whatever the order.
    if (one.hold) { const whose = one.who === undefined ? one.name : `${one.name}#${one.who}`, n = count.get(whose) ?? 0; count.set(whose, n + 1); one.key = one.who === undefined || n ? `${whose} ${n}` : whose; }
    out.push(one);
  }
  return Object.assign(out, { mixes: [...mixes.entries()].map(([channel, loud]) => ({ channel, loud })) });
}
/** Chooses a voice to evict when at `MOST`, or null if the incoming voice finds no place.
 *  Always evicts the faintest non-dialogue voice first (even if incoming dialogue is fainter);
 *  only when all active voices are dialogue does a dialogue voice evict the faintest dialogue voice. */
function pickEvict(voices, incomingChannel, incomingLevel) {
  const incomingSpeech = incomingChannel === 'dialogue';
  let victim = null;
  for (const v of voices) {
    if (v.channel === 'dialogue') continue;
    if (!victim || v.level < victim.level) victim = v;
  }
  if (victim) return incomingSpeech || incomingLevel >= victim.level ? victim : null;
  if (!incomingSpeech) return null;
  for (const v of voices) if (!victim || v.level < victim.level) victim = v;
  return victim && incomingLevel >= victim.level ? victim : null;
}
/** How a sound at a place comes to the camera's ears. Within a tenth of `reach` it is as loud as it was asked for, there a
 *  tenth, and at twice as far gone: { loud, side: -1 left to 1 right, open: Hz that still get through }. */
export function placed({ eye, ahead, up }, at, reach = 25) {
  reach = Math.max(1, reach || 1);
  const way = at.map((x, i) => x - eye[i]), far = Math.hypot(...way);
  const right = [ahead[1] * up[2] - ahead[2] * up[1], ahead[2] * up[0] - ahead[0] * up[2], ahead[0] * up[1] - ahead[1] * up[0]];
  const side = far > 0.01 ? right.reduce((s, x, i) => s + x * way[i], 0) / far : 0;
  // What is close is on both sides, and nothing is ever in one ear alone.
  const near = reach / 10;
  return { loud: near / Math.max(near, far) * Math.max(0, Math.min(1, 2 - far / reach)), side: Math.max(-1, Math.min(1, side)) * 0.8 * Math.min(1, far / 3), open: Math.max(900, 20000 / (1 + far / reach * 3)) };
}
/** What the ears get of one line, for the page and for the film: from its place, and from what the line itself says. */
export function shaped(one, camera) {
  const p = one.at && camera ? placed(camera, one.at, one.reach) : { loud: 1, side: 0, open: 20000 };
  return {
    gain: Math.max(0, Math.min(1, one.loud)) * p.loud || 0,      // no number at all is silence
    side: Math.max(-1, Math.min(1, p.side + (one.side ?? 0))), open: Math.min(p.open, one.below ?? 20000),
    ...(one.above !== undefined && { above: one.above }), ...(one.ring !== undefined && { ring: one.ring, narrow: one.narrow ?? 6 }),
  };
}
const EVEN = ['gain', 'pitch', 'side', 'open', 'above', 'ring', 'narrow'];
/** A sound with fewer numbers a second has a faint mirror picture of itself above them, and a browser plays that, too. */
const unmirrored = (open, buffer, pitch) => (buffer?.sampleRate < RATE ? Math.min(open, buffer.sampleRate * 0.4 * pitch) : open);
/** Seconds that a loop's loudness takes at `after` seconds from its beginning. */
const softness = (fadeIn, after) => (fadeIn && after < fadeIn - 1e-6 ? Math.max(SOFT, fadeIn / 3) : SOFT);
/** A fade of so many seconds: what is left then can't be heard any more. */
const fading = (seconds) => (seconds ? Math.max(0.003, seconds / 5) : FADE);
/** When a sound that is struck goes: { at, soft } in seconds from its beginning, or null if it just ends. */
function going(one, lasts) {
  if (one.long !== undefined && one.long < lasts) return { at: one.long, soft: fading(one.out) };
  return one.out ? { at: Math.max(0, lasts - one.out), soft: fading(one.out) } : null;
}
/** The nodes of one voice: source, what takes away below, what rings, what takes away above, loudness, side. The second and the third only for a line that
 *  asks for them, also later on: they come in without doing anything, and nobody hears them come. */
function voiceOf(ctx, buffer, dest) {
  const source = ctx.createBufferSource(), gain = ctx.createGain(), dull = ctx.createBiquadFilter(), side = ctx.createStereoPanner?.();
  source.buffer = buffer;
  dull.type = 'lowpass';
  gain.gain.value = 0;
  source.connect(dull); dull.connect(gain);
  if (side) { gain.connect(side); side.connect(dest); } else gain.connect(dest);
  return { source, gain, dull, side };
}
/** How high a filter reaches here, in Hz. A headset may give a page only 16,000 numbers a second, and nothing reaches higher than half of them. */
const highest = (ctx) => ctx?.sampleRate * 0.49 || 20000;
function filtersOf(ctx, v, to) {
  if (to.above !== undefined && !v.high) {
    v.high = ctx.createBiquadFilter();
    v.high.type = 'highpass';
    v.high.frequency.value = 10;
    v.source.disconnect();
    v.source.connect(v.high);
    v.high.connect(v.peak ?? v.dull);
  }
  if (to.ring !== undefined && !v.peak) {
    v.peak = ctx.createBiquadFilter();
    Object.assign(v.peak, { type: 'peaking' });
    v.peak.gain.value = 0;
    v.peak.frequency.value = Math.min(to.ring, highest(ctx));
    v.peak.Q.value = to.narrow;
    const before = v.high ?? v.source;
    before.disconnect();
    before.connect(v.peak);
    v.peak.connect(v.dull);
  }
}
/** All of a voice but its loudness, by `turn(param, value, seconds it takes)`. */
function shape(v, to, turn) {
  const top = highest(v.source.context), within = (hz) => Math.min(hz, top);
  turn(v.source.playbackRate, to.pitch, BEND);
  turn(v.dull.frequency, within(unmirrored(to.open, v.source.buffer, to.pitch)), TURN);
  turn(v.side?.pan, to.side, TURN);
  // One that isn't asked for any more opens again.
  if (v.high) turn(v.high.frequency, within(to.above ?? 10), TURN);
  if (v.peak) {
    turn(v.peak.gain, to.ring === undefined ? 0 : RINGS, TURN);
    if (to.ring !== undefined) { turn(v.peak.frequency, within(to.ring), TURN); turn(v.peak.Q, to.narrow, TURN); }
  }
}
/** A little higher or lower each time, or a row of steps rattles like a machine. The same for the same step. */
export const varied = (step, vary = 0.03) => { const x = Math.sin(step * 12.9898) * 43758.5453; return 1 + ((x - Math.floor(x)) * 2 - 1) * vary; };

const pitched = (one) => Math.max(0.1, Math.min(4, one.pitch));

export class Sounds {
  /** `list`: what orc_sounds names. `make(i)`: a promise of its samples, { samples, channels }, or of a whole { buffer }, or null. It is asked for all of
   *  them, once, when the game asks for its first sound, and for that one first; `used` is told then. Sounds with `preload: true` may be loaded earlier via `preload()`. */
  constructor(list, make, { Context = globalThis.AudioContext, stepRate = 60, page = globalThis.document, user = globalThis.navigator?.userActivation, keep = true, used = () => {}, store, session = globalThis.navigator?.audioSession } = {}) {
    Object.assign(this, { stepRate, session, beat: null, notes: new Set(), list, byName: new Map(list.map((s) => [s.name, s])), make, told: used, used: false, loading: new Map(), failed: new Set(), late: new Map(), wanting: new Set(), waitingHeld: new Map(), stats: { requested: 0, started: 0, droppedLate: 0, unavailable: 0, byName: Object.create(null), recentDrops: [] }, Context, page, user, buffers: new Map(), ready: new Map(), held: new Map(), voices: new Set(), ctx: null, out: null, buses: null, ducks: null, mixLevels: fullMix(), ducked: false, camera: null, places: false });
    this.rememberMute(keep, store);
  }
  rememberMute(keep, store) {
    // A game that uses M itself can't be unmuted, so it doesn't ask what another game on this address was told.
    this.store = !keep ? null : store ?? (() => { try { return globalThis.localStorage; } catch { return null; } })();
    this.off = this.safe(() => this.store?.getItem('orc sound')) === 'off';
    this.applyMute();
  }
  channelOf(name) { return channelOf(this.byName.get(name)); }
  ofName(name) { return this.stats.byName[name] ??= { requested: 0, started: 0, droppedLate: 0, unavailable: 0 }; }
  count(name, field) { this.stats[field] += 1; this.ofName(name)[field] += 1; }
  drop(name, reason, step, since = null) {
    const field = reason === 'late' || reason === 'hidden' || reason === 'replaced' ? 'droppedLate' : 'unavailable';
    this.count(name, field);
    const waitMs = since !== null && this.ctx ? Math.round(Math.max(0, this.ctx.currentTime - since) * 1000) : 0;
    this.stats.recentDrops.push({ name, reason, step, waitMs });
    if (this.stats.recentDrops.length > 32) this.stats.recentDrops.shift();
  }
  fail(name) {
    this.failed.add(name);
    const l = this.late.get(name);
    this.late.delete(name);
    if (l) this.drop(name, 'unavailable', l.step, l.since);
    for (const [key, w] of this.waitingHeld) if (w.name === name) { this.waitingHeld.delete(key); this.drop(name, 'unavailable', w.step); }
  }
  /** Host playback counts for debugging. Never fed back into the game. */
  report() {
    const byName = Object.create(null);
    for (const [k, v] of Object.entries(this.stats.byName)) byName[k] = { ...v };
    return {
      requested: this.stats.requested,
      started: this.stats.started,
      droppedLate: this.stats.droppedLate,
      unavailable: this.stats.unavailable,
      preloaded: this.list.filter((s) => s.preload).map((s) => s.name),
      byName,
      recentDrops: this.stats.recentDrops.map((d) => ({ ...d })),
    };
  }
  load(i) {
    if (this.loading.has(i)) return this.loading.get(i);
    const s = this.list[i];
    const p = Promise.resolve().then(() => this.make(i)).then((made) => {
      if (!made?.samples?.length && !made?.buffer?.length) { this.fail(s.name); return false; }
      if (this.closed) return false;
      this.ready.set(s.name, { ...made, ...s });
      // The very first one was asked for before it was there. A moment later it still belongs to what is seen.
      const l = this.late.get(s.name);
      this.late.delete(s.name);
      if (l) {
        if (this.ctx?.state === 'running' && this.ctx.currentTime - l.since < LATE) {
          if (this.safe(() => this.strike(l.a, l.chance, l.step)) === undefined) this.drop(s.name, 'failed', l.step, l.since);
        } else this.drop(s.name, this.ctx?.state === 'running' ? 'late' : 'locked', l.step, l.since);
      }
      return true;
    }, () => { this.fail(s.name); return false; });
    this.loading.set(i, p);
    return p;
  }
  /** Loads sounds marked `preload: true` before the game begins, without marking sound as used. */
  preload() {
    const want = [];
    for (let i = 0; i < this.list.length; i++) if (this.list[i].preload) want.push(this.load(i));
    return want;
  }
  begins(first) {
    this.used = true;
    const all = this.list.map((s, i) => ({ s, i })), is = ({ s }) => first.has(s.name);
    for (const { i } of [...all.filter(is), ...all.filter((x) => !is(x))]) if (!this.loading.has(i)) this.load(i);
    this.safe(() => this.told());
    this.loudOnPhones();
  }
  /** An iPhone with its switch on silent mutes a page like a ringtone, unless the page says that it plays something. Only once the game has asked for a
   *  sound and while it isn't muted: other music on that phone stops for it. */
  loudOnPhones(on = this.used && !this.off && !this.page?.hidden) { this.safe(() => { const type = on && !this.closed ? 'playback' : 'auto'; if (this.session && this.session.type !== type) this.session.type = type; }); }
  safe(work) { try { return work(); } catch { return undefined; } }
  /** From a key or a click, as often as there is one: browsers let sound begin only there, and Safari stops it now and then. */
  wake() {
    this.safe(() => {
      // Escape is a key and allows nothing: a browser would write a warning.
      if (this.user?.hasBeenActive === false) return;
      if (!this.ctx && this.Context) {
        const ctx = new this.Context({ latencyHint: 'interactive' }), end = ctx.createDynamicsCompressor(), out = ctx.createGain();
        out.gain.value = this.off ? 0 : 0.9;
        // Quiet things stay as they are, and many loud ones together don't clip.
        for (const [k, v] of Object.entries(COMPRESSOR)) end[k].value = v;
        out.connect(end);
        end.connect(ctx.destination);
        const buses = Object.create(null), ducks = Object.create(null);
        for (const ch of CHANNELS) {
          const bus = ctx.createGain();
          bus.gain.value = this.mixLevels[ch];
          if (ch === 'music' || ch === 'ambient') {
            const duck = ctx.createGain();
            duck.gain.value = 1;
            bus.connect(duck);
            duck.connect(out);
            ducks[ch] = duck;
          } else bus.connect(out);
          buses[ch] = bus;
        }
        Object.assign(this, { ctx, out, buses, ducks, ducked: false });
      }
      if (this.ctx && this.ctx.state !== 'running' && !this.page?.hidden) this.resumeSync();
    });
  }
  resumeSync() {
    if (!this.ctx) return;
    const p = this.ctx.resume();
    this.syncMix();
    this.updateDuck();
    p?.then?.(() => { this.syncMix(); this.updateDuck(); })?.catch?.(() => {});
  }
  syncMix() {
    if (!this.buses || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (const ch of CHANNELS) this.safe(() => this.buses[ch].gain.setTargetAtTime(this.mixLevels[ch], now, SOFT));
  }
  applyMix(mixes) {
    const next = fullMix();
    for (const { channel, loud } of mixes) next[channel] = loud;
    const running = this.ctx?.state === 'running', now = running ? this.ctx.currentTime : 0;
    for (const ch of CHANNELS) {
      if (Math.abs(next[ch] - this.mixLevels[ch]) <= 1e-6) continue;
      this.mixLevels[ch] = next[ch];
      if (running && this.buses?.[ch]) this.safe(() => this.buses[ch].gain.setTargetAtTime(next[ch], now, SOFT));
    }
  }
  speaking() {
    const chLoud = this.mixLevels.dialogue;
    if (chLoud <= 0) return false;
    for (const v of this.voices) if (v.channel === 'dialogue' && v.level * chLoud > DUCK.floor) return true;
    for (const v of this.notes) if (v.channel === 'dialogue' && v.level * chLoud > DUCK.floor) return true;
    for (const v of this.held.values()) if (v.channel === 'dialogue' && v.level * chLoud > DUCK.floor) return true;
    return false;
  }
  updateDuck() {
    const want = this.speaking();
    if (want === this.ducked) return;
    this.ducked = want;
    if (!this.ducks || !this.ctx) return;
    const now = this.ctx.currentTime, soft = want ? DUCK.attack : DUCK.release;
    for (const [ch, node] of Object.entries(this.ducks)) this.safe(() => node.gain.setTargetAtTime(want ? DUCK[ch] : 1, now, soft));
  }
  sleep(hidden) {
    this.loudOnPhones(!hidden && this.used && !this.off);
    if (hidden) {
      // While suspended ctx.currentTime stands still, so pending late cues must be cleared rather than playing stale later.
      for (const [name, l] of this.late) this.drop(name, 'hidden', l.step, l.since);
      this.late.clear();
    }
    this.safe(() => {
      if (!this.ctx) return;
      if (hidden) this.ctx.suspend()?.catch?.(() => {});
      else this.resumeSync();
    });
  }
  mute(off = !this.off) {
    this.off = off;
    this.safe(() => this.store?.setItem('orc sound', off ? 'off' : 'on'));
    this.applyMute();
    return off;
  }
  applyMute() {
    this.safe(() => this.out?.gain.setTargetAtTime(this.off ? 0 : 0.9, this.ctx.currentTime, SOFT));
    this.loudOnPhones();
  }
  buffer(name) {
    const had = this.buffers.get(name), made = this.ready.get(name);
    if (had || !made) return had;
    this.ready.delete(name);      // whatever happens: one that can't be used isn't tried again at every step
    if (made.buffer) { this.buffers.set(name, made.buffer); return made.buffer; }
    try {
      const { samples, channels = 1, rate = RATE } = made, n = samples.length / channels, b = this.ctx.createBuffer(channels, n, rate);
      for (let c = 0; c < channels; c++) { const to = b.getChannelData(c); if (channels === 1) to.set(samples); else for (let i = 0; i < n; i++) to[i] = samples[i * channels + c]; }
      this.buffers.set(name, b);
      return b;
    } catch {
      this.fail(name);
      return null;
    }
  }
  /** `after`: seconds from now until it begins. */
  begin(name, one, loop, after = 0) {
    const buffer = this.buffer(name);
    if (!buffer) return null;
    const { ctx } = this, channel = this.channelOf(name), v = voiceOf(ctx, buffer, this.buses?.[channel] ?? this.out), { source, gain, side } = v;
    source.loop = loop;
    // Only a part of a file goes round: around it lies more of the same, so it fits wherever unpacking has moved it. If the file ends before the part
    // does, all of it goes round.
    const part = loop && this.list.find((s) => s.name === name && s.from + s.long <= buffer.duration);
    if (part) Object.assign(source, { loopStart: part.from, loopEnd: part.from + part.long });
    const at = after > 0 ? ctx.currentTime + after : ctx.currentTime;
    Object.assign(v, { one, channel, from: at });
    this.set(v, one, true);
    source.onended = () => { this.voices.delete(v); this.notes.delete(v); this.updateDuck(); this.safe(() => (side ?? gain).disconnect()); };
    source.start(after > 0 ? at : 0, part ? part.from : 0);
    const goes = loop ? null : going(one, buffer.duration / pitched(one));
    if (goes) { gain.gain.setTargetAtTime(0, at + goes.at, goes.soft); source.stop(at + goes.at + goes.soft * 7); }
    return v;
  }
  /** Loudness, pitch, place and filters, softly unless it only begins. */
  set(v, one, first = false) {
    const now = this.ctx.currentTime, to = { ...shaped(one, this.camera), pitch: pitched(one) };
    v.one = one;
    v.level = to.gain;
    this.safe(() => filtersOf(this.ctx, v, to));
    // What is struck has to be there at once, and it begins in silence anyway. A loop comes in softly.
    if (first && !one.hold && !one.in) v.gain.gain.value = v.level;
    else v.gain.gain.setTargetAtTime(v.level, first ? v.from : now, first ? (one.in ? Math.max(SOFT, one.in / 3) : FADE) : softness(v.in, now - v.from));
    if (first) v.in = one.in;
    shape(v, to, (param, x, soft) => { if (!param || !Number.isFinite(x)) return; if (first) param.value = x; else param.setTargetAtTime(x, now, soft); });
  }
  end(v, soft = fading(v.one?.out)) {
    this.safe(() => { const now = this.ctx.currentTime; v.gain.gain.setTargetAtTime(0, now, soft); v.source.stop(now + soft * 7); });
  }
  /** Seconds from now until a note of this step begins. */
  onBeat(step) {
    const now = this.ctx.currentTime;
    let at = this.beat === null ? NaN : this.beat + step / this.stepRate;
    if (!(at >= now && at <= now + AHEAD)) { at = now + WAIT; this.beat = at - step / this.stepRate; }
    return at - now;
  }
  /** After every picture: where one hears from. Asked only by a game that puts sounds at places. */
  look(camera) { if (this.places) this.safe(() => { this.camera = camera(); }); }
  /** After every step of the game: `text` is what orc_heard gave. What goes wrong with one sound leaves the others alone. */
  hear(text, step = 0, camera) {
    const anyMix = CHANNELS.some((ch) => Math.abs(this.mixLevels[ch] - 1) > 1e-6);
    if (!this.used && !text && !anyMix) return;
    const asked = text ? readHeard(text) : Object.assign([], { mixes: [] });
    this.applyMix(asked.mixes);
    if (!this.used && asked.length) this.begins(new Set(asked.map((a) => a.name)));
    if (!this.used && !asked.length) return;
    const running = this.ctx?.state === 'running';
    const still = new Set(), once = new Map(), notes = [], known = new Set(this.list.map((s) => s.name));
    if (running && asked.some((a) => a.at)) { this.places = true; if (!this.camera) this.look(camera); }
    for (const a of asked) {
      if (a.hold) {
        still.add(a.key);
        const fresh = !this.wanting.has(a.key);
        if (fresh && known.has(a.name)) {
          this.count(a.name, 'requested');
          if (this.failed.has(a.name)) this.drop(a.name, 'unavailable', step);
          else this.waitingHeld.set(a.key, { name: a.name, step });
        }
        if (!running || this.failed.has(a.name)) continue;
        this.safe(() => this.go(a));
        continue;
      }
      if (a.note) { notes.push({ a }); continue; }
      // The same twice in a step is one, the louder as it is heard from here.
      const level = running ? (this.safe(() => shaped(a, this.camera).gain) || 0) : a.loud, other = once.get(a.name);
      if (!other || other.level < level) once.set(a.name, { a, level });
    }
    for (const [key, w] of this.waitingHeld) if (!still.has(key)) {
      this.waitingHeld.delete(key);
      this.drop(w.name, running ? 'late' : (this.Context ? 'locked' : 'no-device'), w.step);
    }
    this.wanting = still;
    let n = 0;
    for (const { a } of [...once.values(), ...notes]) {
      if (!known.has(a.name)) continue;
      this.count(a.name, 'requested');
      if (!running) { this.drop(a.name, this.Context ? 'locked' : 'no-device', step); continue; }
      if (this.failed.has(a.name)) { this.drop(a.name, 'unavailable', step); continue; }
      if (this.safe(() => this.strike(a, a.note ? 0 : step * 64 + n++, step)) === undefined) this.drop(a.name, 'failed', step);
    }
    for (const [key, v] of this.held) if (!still.has(key)) { this.held.delete(key); this.end(v); }
    if (running) this.updateDuck();
  }
  go(a) {
    const had = this.held.get(a.key);
    if (had) return this.set(had, a);
    const v = this.begin(a.name, a, true);
    if (v) { this.held.set(a.key, v); this.waitingHeld.delete(a.key); this.count(a.name, 'started'); }
  }
  strike(a, chance, step = 0) {
    if (!this.buffers.has(a.name) && !this.ready.has(a.name)) {
      if (this.failed.has(a.name)) { this.drop(a.name, 'failed', step); return true; }
      // A note that comes later is a wrong note.
      if (a.note) { this.drop(a.name, 'late', step); return true; }
      const prev = this.late.get(a.name);
      if (prev) this.drop(a.name, 'replaced', prev.step, prev.since);
      this.late.set(a.name, { a, chance, since: this.ctx.currentTime, step });
      return true;
    }
    const ch = this.channelOf(a.name), level = shaped(a, this.camera).gain, places = a.note ? this.notes : this.voices, full = places.size >= (a.note ? NOTES : MOST);
    const victim = full ? pickEvict(places, ch, level) : null;
    if (full && !victim) { this.drop(a.name, 'capped', step); return true; }
    const v = this.begin(a.name, a.note ? a : { ...a, pitch: a.pitch * varied(chance, this.byName.get(a.name)?.vary ?? 0.03) }, false, (a.note ? this.onBeat(step) : 0) + (a.late ?? 0));
    if (!v) {
      if (this.failed.has(a.name)) this.drop(a.name, 'failed', step);
      return true;
    }
    if (victim) { places.delete(victim); this.end(victim, 0.01); }
    this.count(a.name, 'started');
    places.add(v);
    this.updateDuck();
    return true;
  }
  /** The game is over for good. Another one may begin on the same page, so the device and all that was read for it go, too. */
  close() {
    for (const [name, l] of this.late) this.drop(name, 'closed', l.step, l.since);
    for (const w of this.waitingHeld.values()) this.drop(w.name, 'closed', w.step);
    this.late.clear();
    this.waitingHeld.clear();
    this.safe(() => { for (const v of [...this.held.values(), ...this.voices, ...this.notes]) this.end(v); this.held.clear(); this.voices.clear(); this.notes.clear(); this.updateDuck(); });
    this.loudOnPhones(false);
    const { ctx } = this;
    // no key and no sound that comes late opens another one
    Object.assign(this, { closed: true, Context: null, ctx: null, out: null, buses: null, ducks: null });
    for (const all of [this.buffers, this.ready, this.loading]) all.clear();
    // what was still heard fades first
    if (ctx) setTimeout(() => this.safe(() => ctx.close()?.catch?.(() => {})), 200);
  }
}

/** Deterministic step-by-step sound event log for offline film mixing (`orc see --film --sound`). */
export class SoundLog {
  constructor(list, stepRate = 60) {
    this.list = list;
    this.byName = new Map(list.map((s) => [s.name, s]));
    this.stepRate = stepRate;
    this.events = [];
    this.held = new Map();
    this.mix = fullMix();
  }
  record(text, step, cameraFn) {
    const asked = text ? readHeard(text) : Object.assign([], { mixes: [] });
    const camera = asked.some((a) => a.at) ? cameraFn?.() ?? null : null;
    const still = new Set(), once = new Map(), notes = [], time = step / this.stepRate;
    const nextMix = fullMix();
    for (const { channel, loud } of asked.mixes) nextMix[channel] = loud;
    for (const ch of CHANNELS) {
      if (Math.abs(nextMix[ch] - this.mix[ch]) > 1e-6) {
        this.mix[ch] = nextMix[ch];
        this.events.push({ kind: 'mix', step, time, channel: ch, loud: nextMix[ch] });
      }
    }
    for (const a of asked) {
      if (!this.byName.has(a.name)) continue;
      const p = shaped(a, camera), { gain } = p, pitch = pitched(a), told = { loud: a.loud, ...p, pitch, ...(a.at && { at: a.at, reach: a.reach }) };
      if (a.hold) {
        still.add(a.key);
        const prev = this.held.get(a.key), state = { name: a.name, ...p, pitch, out: a.out };
        this.held.set(a.key, state);
        if (!prev) this.events.push({ kind: 'hold_start', key: a.key, step, time, name: a.name, ...told, ...(a.in && { in: a.in }) });
        else if (EVEN.some((k) => prev[k] !== state[k] && !(Math.abs(prev[k] - state[k]) <= (k === 'open' ? 1e-3 : 1e-6)))) this.events.push({ kind: 'hold_update', key: a.key, step, time, name: a.name, ...told });
        continue;
      }
      if (a.note) { notes.push({ a, told }); continue; }
      const other = once.get(a.name);
      if (!other || other.gain < gain) once.set(a.name, { a, told, gain });
    }
    let n = 0;
    for (const { a, told } of [...once.values(), ...notes]) {
      const vary = this.byName.get(a.name)?.vary ?? 0.03;
      const pitch = a.note ? told.pitch : Math.max(0.1, Math.min(4, a.pitch * varied(step * 64 + n++, vary)));
      this.events.push({ kind: 'play', step, time, name: a.name, ...told, pitch, ...(a.note && { note: true }), ...Object.fromEntries(['late', 'in', 'out', 'long'].filter((k) => a[k] !== undefined).map((k) => [k, a[k]])) });
    }
    for (const [key, prev] of this.held) {
      if (!still.has(key)) {
        this.held.delete(key);
        this.events.push({ kind: 'hold_stop', key, step, time, name: prev.name, ...(prev.out && { out: prev.out }) });
      }
    }
  }
}

/** Clips recorded sound events from steps `0..end` to the film window `[begin, begin + duration * stepRate]`.
 *  Loops active before `begin` enter at clip `t = 0` with their elapsed loop phase; earlier one-shots are dropped. */
export function clipSoundEvents(events, { begin = 0, duration, stepRate = 60 }) {
  const state = (e) => Object.fromEntries(EVEN.filter((k) => e[k] !== undefined).map((k) => [k, e[k]]));
  const plays = [], active = new Map(), lifecycles = [], initMix = fullMix(), mixes = [];
  for (const e of events) {
    if (e.kind === 'mix') {
      if (e.step <= begin) initMix[e.channel] = e.loud;
      else {
        const clipTime = (e.step - begin) / stepRate;
        if (clipTime < duration) mixes.push({ clipTime, channel: e.channel, loud: e.loud });
      }
    } else if (e.kind === 'play') {
      const clipTime = (e.step - begin) / stepRate;
      if (e.step >= begin && clipTime < duration) plays.push({ ...e, clipTime });
    } else if (e.kind === 'hold_start') {
      const cycle = { key: e.key, name: e.name, startStep: e.step, stopStep: null, changes: [e] };
      active.set(e.key, cycle);
      lifecycles.push(cycle);
    } else if (e.kind === 'hold_update') {
      const cycle = active.get(e.key);
      if (cycle) cycle.changes.push(e);
    } else if (e.kind === 'hold_stop') {
      const cycle = active.get(e.key);
      if (cycle) { Object.assign(cycle, { stopStep: e.step, out: e.out }); active.delete(e.key); }
    }
  }
  const holds = [];
  for (const c of lifecycles) {
    if (c.stopStep !== null && c.stopStep <= begin) continue;
    if ((c.startStep - begin) / stepRate >= duration) continue;
    if (c.startStep < begin) {
      let elapsed = 0, prevStep = c.startStep, cur = c.changes[0];
      const updates = [];
      for (const ch of c.changes.slice(1)) {
        if (ch.step <= begin) {
          elapsed += (ch.step - prevStep) / stepRate * cur.pitch;
          prevStep = ch.step;
          cur = ch;
        } else {
          const clipTime = (ch.step - begin) / stepRate;
          if (clipTime < duration) updates.push({ clipTime, ...state(ch) });
        }
      }
      elapsed += (begin - prevStep) / stepRate * cur.pitch;
      holds.push({
        key: c.key, name: c.name, enteredMidLoop: true, clipStart: 0, elapsed,
        init: state(cur),
        updates,
        clipStop: c.stopStep !== null ? (c.stopStep - begin) / stepRate : null, ...(c.out && { out: c.out }),
      });
    } else {
      const first = c.changes[0], clipStart = (c.startStep - begin) / stepRate;
      const updates = c.changes.slice(1).map((ch) => ({ clipTime: (ch.step - begin) / stepRate, ...state(ch) })).filter((u) => u.clipTime < duration);
      holds.push({
        key: c.key, name: c.name, enteredMidLoop: false, clipStart, elapsed: 0,
        init: state(first),
        ...(first.in && { in: first.in }),
        updates,
        clipStop: c.stopStep !== null ? (c.stopStep - begin) / stepRate : null, ...(c.out && { out: c.out }),
      });
    }
  }
  return { plays, holds, initMix, mixes };
}

/** Mixes a clipped sound schedule offline at 48 kHz stereo using the same graph, channels, fades, ducking and 24-voice cap as `Sounds`. */
export async function mixOffline(clipped, { list, buffers, duration, rate = RATE, stepRate = 60 }) {
  const frames = Math.max(1, Math.round(duration * rate));
  const ctx = new OfflineAudioContext(2, frames, rate);
  const end = ctx.createDynamicsCompressor(), out = ctx.createGain();
  out.gain.value = 0.9;
  for (const [k, v] of Object.entries(COMPRESSOR)) end[k].value = v;
  out.connect(end);
  end.connect(ctx.destination);

  const initMix = { ...fullMix(), ...clipped.initMix };
  const buses = Object.create(null), ducks = Object.create(null);
  for (const ch of CHANNELS) {
    const bus = ctx.createGain();
    bus.gain.value = initMix[ch];
    if (ch === 'music' || ch === 'ambient') {
      const duck = ctx.createGain();
      duck.gain.value = 1;
      bus.connect(duck);
      duck.connect(out);
      ducks[ch] = duck;
    } else bus.connect(out);
    buses[ch] = bus;
  }
  const mixedCh = new Set((clipped.mixes ?? []).map((m) => m.channel));
  for (const ch of mixedCh) if (buses[ch]) buses[ch].gain.setValueAtTime(initMix[ch], 0);
  for (const m of clipped.mixes ?? []) {
    if (buses[m.channel]) buses[m.channel].gain.setTargetAtTime(m.loud, Math.max(0, m.clipTime), SOFT);
  }

  const byName = new Map(list.map((s) => [s.name, s]));
  const audioBuffers = new Map();
  const bufferOf = (name) => {
    if (audioBuffers.has(name)) return audioBuffers.get(name);
    const raw = buffers.get(name);
    if (!raw) return null;
    if (raw instanceof AudioBuffer || raw.getChannelData) { audioBuffers.set(name, raw); return raw; }
    const b = ctx.createBuffer(1, raw.length, byName.get(name)?.rate ?? RATE);
    b.getChannelData(0).set(raw);
    audioBuffers.set(name, b);
    return b;
  };

  const makeVoice = (buf, channel) => voiceOf(ctx, buf, buses[channel] ?? buses.sfx);
  const places = { play: [], note: [] }, speech = [];
  for (const e of clipped.plays) {
    const buf = bufferOf(e.name);
    if (!buf) continue;
    const t = Math.max(0, e.clipTime), ch = channelOf(byName.get(e.name)), active = places[e.note ? 'note' : 'play'], most = e.note ? NOTES : MOST;
    for (let i = active.length - 1; i >= 0; i--) if (active[i].endTime <= t) active.splice(i, 1);
    const victim = active.length >= most ? pickEvict(active, ch, e.gain) : null;
    if (active.length >= most && !victim) continue;
    if (victim) {
      active.splice(active.indexOf(victim), 1);
      victim.gain.gain.setTargetAtTime(0, t, 0.01);
      victim.source.stop(t + 0.07);
      victim.endTime = t;
      if (victim.speech) victim.speech.end = Math.min(victim.speech.end, t);
    }
    const v = makeVoice(buf, ch), at = t + (e.note ? WAIT : 0) + (e.late ?? 0);
    v.source.loop = false;
    filtersOf(ctx, v, e);
    shape(v, e, (param, x) => { param.value = x; });
    if (e.in) { v.gain.gain.setValueAtTime(0, t); v.gain.gain.setTargetAtTime(e.gain, at, Math.max(SOFT, e.in / 3)); } else v.gain.gain.setValueAtTime(e.gain, t);
    v.source.start(at);
    const lasts = buf.duration / e.pitch, goes = going(e, lasts);
    if (goes) { v.gain.gain.setTargetAtTime(0, at + goes.at, goes.soft); v.source.stop(at + goes.at + goes.soft * 7); }
    const endTime = at + Math.min(lasts, goes ? goes.at + goes.soft * 7 : lasts);
    const sp = ch === 'dialogue' ? { start: t, end: Math.min(duration, endTime), segments: [{ t, level: e.gain }] } : null;
    if (sp) speech.push(sp);
    active.push({ ...v, channel: ch, level: e.gain, endTime, speech: sp });
  }

  for (const h of clipped.holds) {
    const buf = bufferOf(h.name);
    if (!buf) continue;
    const def = byName.get(h.name), ch = channelOf(def);
    const part = def && def.from !== undefined && def.long !== undefined && def.from + def.long <= buf.duration ? def : null;
    const loopStart = part ? part.from : 0, loopLen = part ? part.long : buf.duration;
    const v = makeVoice(buf, ch);
    v.source.loop = true;
    if (part) { v.source.loopStart = part.from; v.source.loopEnd = part.from + part.long; }
    const t0 = Math.max(0, h.clipStart);
    // A filter that is asked for only later is there from the beginning and does nothing until then.
    filtersOf(ctx, v, Object.assign({}, ...[...h.updates].reverse(), h.init));
    shape(v, h.init, (param, x) => { param.value = x; param.setValueAtTime(x, t0); });
    if (h.enteredMidLoop) {
      v.gain.gain.setValueAtTime(h.init.gain, 0);
      const offset = loopStart + (loopLen > 0 ? h.elapsed % loopLen : 0);
      v.source.start(0, offset);
    } else {
      v.gain.gain.setValueAtTime(0, t0);
      v.gain.gain.setTargetAtTime(h.init.gain, t0, h.in ? Math.max(SOFT, h.in / 3) : FADE);
      v.source.start(t0, loopStart);
    }
    // The page aims at the loudness again in every step, and from the second one on in its usual time. The same here, where that changes something.
    const stop = h.clipStop ?? Infinity, aims = h.updates.map((u) => ({ at: Math.max(t0, u.clipTime), gain: u.gain }));
    if (!h.enteredMidLoop) for (const steps of [1, Math.ceil((h.in ?? 0) * stepRate - 1e-6)]) {
      const at = t0 + steps / stepRate;
      if (steps < 1 || at >= stop - 1e-6 || aims.some((a) => Math.abs(a.at - at) < 1e-6)) continue;
      aims.push({ at, gain: aims.filter((a) => a.at < at).reduce((last, a) => (a.at >= last.at ? a : last), { at: t0, gain: h.init.gain }).gain });
    }
    for (const a of aims.sort((a, b) => a.at - b.at)) v.gain.gain.setTargetAtTime(a.gain, a.at, softness(h.enteredMidLoop ? 0 : h.in, a.at - t0));
    for (const u of h.updates) shape(v, u, (param, x, soft) => param.setTargetAtTime(x, Math.max(t0, u.clipTime), soft));
    if (h.clipStop !== null && h.clipStop < duration) {
      const st = Math.max(t0, h.clipStop), soft = fading(h.out);
      v.gain.gain.setTargetAtTime(0, st, soft);
      v.source.stop(st + soft * 7);
    }
    if (ch === 'dialogue') {
      const endT = h.clipStop !== null ? Math.min(duration, Math.max(t0, h.clipStop)) : duration;
      speech.push({ start: t0, end: endT, segments: [{ t: t0, level: h.init.gain }, ...h.updates.map((u) => ({ t: Math.max(t0, u.clipTime), level: u.gain }))] });
    }
  }

  if (speech.length) {
    const changes = [];
    for (const sp of speech) {
      if (sp.start >= duration || sp.end <= sp.start) continue;
      changes.push({ t: sp.start, sp, level: sp.segments[0]?.level ?? 0 });
      for (const seg of sp.segments.slice(1)) {
        if (seg.t > sp.start && seg.t < sp.end) changes.push({ t: seg.t, sp, level: seg.level });
      }
      if (sp.end < duration) changes.push({ t: sp.end, sp, level: 0 });
    }
    for (const m of clipped.mixes ?? []) {
      const mt = Math.max(0, m.clipTime);
      if (m.channel === 'dialogue' && mt < duration) changes.push({ t: mt, mix: m.loud });
    }
    changes.sort((a, b) => a.t - b.t);
    const activeLevels = new Map();
    let dMix = initMix.dialogue, ducked = false, idx = 0;
    const applyAt = (t) => {
      while (idx < changes.length && changes[idx].t === t) {
        const c = changes[idx++];
        if (c.mix !== undefined) dMix = c.mix;
        else if (c.level > 0) activeLevels.set(c.sp, c.level);
        else activeLevels.delete(c.sp);
      }
      if (dMix <= 0) return false;
      for (const lvl of activeLevels.values()) if (lvl * dMix > DUCK.floor) return true;
      return false;
    };
    ducked = applyAt(0);
    for (const [ch, node] of Object.entries(ducks)) node.gain.setValueAtTime(ducked ? DUCK[ch] : 1, 0);
    while (idx < changes.length) {
      const t = changes[idx].t;
      const audible = applyAt(t);
      if (audible !== ducked) {
        ducked = audible;
        const soft = ducked ? DUCK.attack : DUCK.release;
        for (const [ch, node] of Object.entries(ducks)) node.gain.setTargetAtTime(ducked ? DUCK[ch] : 1, t, soft);
      }
    }
  }

  return ctx.startRendering();
}
