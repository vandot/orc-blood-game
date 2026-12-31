// A player's progress as a link: behind the #, so that no server ever sees it. Only for a game that says `"link": true`. Whoever opens one
// got it from somebody, so all in it counts as written by a stranger: its length and what it unpacks to have limits, and the game reads it
// with the same distrust as any save. The way of it comes from Mighty Creation (MIT, OrcDev).
import { MOST_SAVE } from './game.js';

/** So many signs a link's part behind the # may have. */
export const MOST_LINK = 30000;
const SIGN = '#save=';
const encode = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''); };
const decode = (text) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

/** All that comes out of a stream, or null as soon as it is more than `most` bytes: a few packed signs can hold gigabytes. */
async function atMost(stream, most) {
  const from = stream.getReader(), parts = [];
  let size = 0;
  for (let r; !(r = await from.read()).done;) {
    size += r.value.length;
    if (size > most) { from.cancel().catch(() => {}); return null; }
    parts.push(r.value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** Whether an address's end is meant as such a link, good or bad. */
export const isLink = (hash) => hash.startsWith(SIGN);
/** The link, or null when it would be too long. `href`: the page's address; only the place of the game is taken from it. */
export async function makeLink(id, text, href) {
  const packed = await new Response(new Blob([`${id}\n${text}`]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(), data = encode(new Uint8Array(packed));
  if (data.length > MOST_LINK) return null;
  const at = new URL(href);
  at.search = '';
  at.hash = '';
  return `${at.href}${SIGN}${data}`;
}
/** The save in it, or null for anything that isn't one of this game: cut off, changed, too long, too large, of another game. */
export async function readLink(id, hash) {
  const data = hash.slice(SIGN.length);
  if (!isLink(hash) || !data || data.length > MOST_LINK || /[^A-Za-z0-9_-]/.test(data)) return null;
  try {
    // gzip has a check sum of its own
    const bytes = await atMost(new Blob([decode(data)]).stream().pipeThrough(new DecompressionStream('gzip')), MOST_SAVE + 65);
    if (!bytes) return null;
    const whole = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), end = whole.indexOf('\n');
    return end > 0 && whole.slice(0, end) === id && whole.length > end + 1 ? whole.slice(end + 1) : null;
  } catch { return null; }
}
