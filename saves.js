// Keeps a game's save in this browser, and brings it back at the next visit. Only for whoever plays: the tools never come
// here. What lies in the store is never trusted. It may be broken, or written by another page at this address, and whatever
// it is, the game has to begin.
// Two copies by turns, a check sum, and one tab at a time come from Mighty Creation (MIT, OrcDev).
import { MOST_SAVE } from './game.js';

/** The game's first ten seconds, in steps: a save that ends it by then is blamed. */
const EARLY = 600;
/** Milliseconds between two looks at what is to be kept. */
const PAUSE = 1000;
const browserStore = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
/** CRC-32 of a text's bytes, as eight signs. */
export function checkSum(text) {
  let c = 0xffffffff;
  for (const b of new TextEncoder().encode(text)) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}
/** One copy as it lies in the store: which one it is, counted up with every writing, the check sum, and then the save. */
export const wrapped = (n, text) => `orc-kept 1 ${n} ${checkSum(text)}\n${text}`;
const HEAD = /^orc-kept 1 ([1-9]\d{0,14}) ([0-9a-f]{8})\n/;
/** { n, head, text } of a copy that is whole, or null. */
export function unwrapped(raw) {
  if (typeof raw !== 'string' || raw.length > MOST_SAVE + 64) return null;
  const m = HEAD.exec(raw), text = m && raw.slice(m[0].length);
  return m && checkSum(text) === m[2] ? { n: Number(m[1]), head: m[0], text } : null;
}

export class Keeper {
  /** `id`: from the game's `about`. `say(text)`: for the console, never for whoever plays. `away()`: the game was played further in another
   *  tab. `held`: a Map that outlives this keeper, for what the store doesn't take. */
  constructor(id, { store = browserStore(), say = () => {}, away = () => {}, held = new Map() } = {}) {
    Object.assign(this, { store, say, away, held, key: `orc save ${id}`, loaded: false, last: null, stored: false, head: null, old: null, gone: false, wrote: -Infinity, told: new Set(), entered: false, settled: false });
    // `key` alone is where one copy without a check sum lay before there were two. A page of that time may still write there.
    this.slots = [`${this.key} a`, `${this.key} b`];
    this.aside = `${this.key} refused`;
    this.before = `${this.key} before`;
    this.trying = `${this.key} trying`;
    this.strikes = `${this.key} strikes`;
  }
  // A private window or a full store throws at any of these.
  get(key) { try { const v = this.store?.getItem(key); return typeof v === 'string' ? v : null; } catch { return null; } }
  set(key, value) { try { this.store.setItem(key, value); return true; } catch { return false; } }
  drop(key) { try { this.store?.removeItem(key); } catch { /* nothing to do about it */ } }
  once(text) { if (!this.told.has(text)) { this.told.add(text); this.say(text); } }
  count() { const v = this.get(this.strikes); return v === '1' || v === '2' ? Number(v) : 0; }

  /** The whole copies in the store, the newest first. */
  copies() { return this.slots.map((key) => ({ key, ...unwrapped(this.get(key)) })).filter((c) => c.n).sort((a, b) => b.n - a.n); }
  /** All that could be the player's progress, the best first: { text, key }, without a key for what only this page holds. */
  found() {
    const all = this.copies(), old = this.get(this.key), held = this.held.get(this.key);
    // A writing here takes the old place away. So one that is there comes from a page of before that was still open, and is later.
    if (old !== null) all.unshift({ text: old, key: this.key });
    if (held !== undefined) all.unshift({ text: held });
    return all;
  }
  /** Puts it into the copy that isn't the newest, so that the newest is whole whatever becomes of this writing. */
  write(text) {
    const old = this.get(this.key);
    let [newest] = this.copies();
    // The one from before gets a check sum first: its own place is only cleared once there are two.
    if (!newest && old !== null && this.set(this.slots[0], wrapped(1, old))) [newest] = this.copies();
    const raw = wrapped((newest?.n ?? 0) + 1, text), other = this.slots.find((key) => key !== newest?.key);
    let done = this.set(other, raw);
    // back again only when it isn't in a copy already: twice, it would take the room that the new one needs
    if (!done && old !== null) { this.drop(this.key); done = this.set(other, raw); if (!done && newest?.text !== old) this.set(this.key, old); }
    // Room for one and not for two: then it is as it was when there was only one.
    if (!done && newest) { this.drop(other); done = this.set(other, raw) || this.set(newest.key, raw); }
    if (!done) {
      this.held.set(this.key, text);
      // on the way things may have changed their place, and all that lies there now is this tab's own
      this.head = this.copies()[0]?.head ?? null;
      this.old = this.get(this.key);
      return false;
    }
    this.drop(this.key);
    this.held.delete(this.key);
    this.old = null;
    this.head = HEAD.exec(raw)[0];
    return true;
  }

  /** Gives the game what was kept, before anything else is asked of it. The answer is the game to go on with: a new one from
   *  `anew()` when it was refused or stopped the game, so that nothing half read stays. */
  begin(game, anew) {
    const hung = this.get(this.trying) !== null, raws = this.slots.map((key) => this.get(key)), broken = raws.filter((raw) => raw !== null && !unwrapped(raw)), all = this.found();
    this.drop(this.trying);
    this.head = this.copies()[0]?.head ?? null;
    this.old = this.get(this.key);
    if (!all.length) {
      if (broken.length) this.putAside(broken[0], 'it is broken'); else this.drop(this.strikes);
      return game;
    }
    if (broken.length) this.once('one of the two copies of the save in this browser was broken, and the other one is used');
    // The page was ended inside the game, so nobody could say that it hung.
    if (hung) this.set(this.strikes, String(Math.min(2, this.count() + 1)));
    if (this.count() >= 2) {
      this.putAside(all[0].text, 'the game stopped twice soon after it');
      // Without it the game may stop just the same. Then it wasn't the save.
      this.blamed = all[0].text;
      return game;
    }
    const refused = [];
    for (const { text, key } of all) {
      let why = 'it is broken, or newer than this game';
      this.enter(true);
      try { this.loaded = game.load(text); } catch (e) { why = e.message; }
      this.leave();
      if (this.loaded) {
        this.last = text;
        if (refused.length) {
          // This one stays where it is. Only what was refused makes room, and it is kept beside if there is any left.
          for (const r of refused) if (r.key) this.drop(r.key); else this.held.delete(this.key);
          this.drop(this.strikes);
          this.head = this.copies()[0]?.head ?? null;
          this.old = this.get(this.key);
          this.keepBeside(refused[0].text, refused[0].why);
        }
        this.stored = key !== undefined;
        return game;
      }
      refused.push({ text, key, why });
      if (!game.i.dead) game.free();
      game = anew();
    }
    this.putAside(refused[0].text, refused[0].why);
    return game;
  }
  /** Out of the way, but not lost. The room it had is free before it is written again. */
  putAside(text, why) {
    for (const key of [this.key, ...this.slots, this.strikes, this.trying]) this.drop(key);
    this.held.delete(this.key);
    this.head = this.old = null;
    this.keepBeside(text, why);
  }
  keepBeside(text, why) {
    const kept = text.length <= MOST_SAVE && new TextEncoder().encode(text).length <= MOST_SAVE && this.set(this.aside, text);
    this.once(`the save in this browser was not used: ${why}.${kept ? ` It lies under "${this.aside}" now.` : ''}`);
  }

  /** Round what may never end because of a save. A page can't be closed in between, so a mark that stays means that it hung. */
  enter(always = false) { if (always || this.loaded) this.entered = this.set(this.trying, '1'); }
  leave() { if (this.entered) { this.entered = false; this.drop(this.trying); } }

  /** The save made the game stop twice: the next beginning puts it aside. */
  blames() { return this.loaded && this.count() >= 2; }
  /** The game stopped by its own fault after so many steps. */
  stopped(steps) {
    this.leave();
    if (steps >= EARLY) return;
    if (this.loaded) this.set(this.strikes, String(Math.min(2, this.count() + 1)));
    else if (this.blamed !== undefined && !this.elsewhere()) { this.drop(this.aside); this.write(this.blamed); }
  }
  /** Whether another tab has kept something since this one last read or wrote. */
  elsewhere() { const newest = this.copies()[0], old = this.get(this.key); return !(!newest || newest.head === this.head) || !(old === null || old === this.old); }
  /** The same, and then this one writes no more, for it would take that progress away. */
  look() {
    if (this.gone) return true;
    if (!this.elsewhere()) return false;
    this.gone = true;
    this.away();
    return true;
  }
  /** After each picture, and `atOnce` when the page is hidden or left. True when all of the game's progress is in the store now. */
  keep(game, now, atOnce = false) {
    if (game.steps >= EARLY && !this.settled) { this.settled = true; this.blamed = undefined; this.drop(this.strikes); }
    if (this.gone || !game.steps || (!atOnce && now - this.wrote < PAUSE)) return false;
    this.wrote = now;
    const { text, wrong } = game.save();
    if (wrong) { this.once(`the game's progress is not kept: ${wrong}`); return false; }
    // Nothing to keep is no reason to forget.
    if (!text) return false;
    if (text === this.last && this.stored) return true;
    if (this.look()) return false;
    this.last = text;
    this.stored = this.write(text);
    if (!this.stored) this.once('the game\'s progress can\'t be kept for another visit: this browser has no room for it, or allows none');
    return this.stored;
  }

  /** Somebody's progress takes the place of the player's own, which stays beside it: `back` brings it again. False when there is no room, and
   *  then the player's own is as it was. */
  takeOver(text) {
    const own = this.found()[0]?.text, held = this.held.get(this.key), beside = this.get(this.before);
    if (own !== undefined && own !== text && !this.set(this.before, own)) return false;
    if (!this.write(text)) {
      if (held === undefined) this.held.delete(this.key); else this.held.set(this.key, held);
      this.drop(this.before);
      if (beside !== null) this.set(this.before, beside);
      return false;
    }
    for (const key of [this.strikes, this.trying]) this.drop(key);
    return true;
  }
  hasBefore() { return this.get(this.before) !== null; }
  /** Changes the two, so that nothing is lost by it either. */
  back() { const text = this.get(this.before); return text !== null && this.takeOver(text); }
}
