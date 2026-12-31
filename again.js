// How a live page helps itself: it begins again after a lost graphics card or a crash, and loads itself anew when the game was
// uploaded again meanwhile. Both only so often, so that nobody sits before a page that goes round for ever. The tools never come here.
// The ways out of a lost card, a crash and a file that is gone come from Mighty Creation's loader (MIT, OrcDev).

/** So often in a row a game begins again by itself. */
export const TRIES = 2;
/** Steps of play after which a fall is no longer "in a row": a minute. */
export const STEADY = 3600;

/** Counts how often in a row the game fell. */
export class Falls {
  constructor() { this.n = 0; }
  /** Whether it may begin again once more. */
  may() { if (this.n >= TRIES) return false; this.n += 1; return true; }
  /** The game has made so many steps since it last began. */
  played(steps) { if (steps >= STEADY) this.n = 0; }
}

/** The files a published page says it has, as they stand in it. Null for a page that doesn't say. */
const listOf = (text) => /<script type="application\/json" id="orc-files">([^<]*)<\/script>/.exec(text)?.[1] ?? null;

/** A file isn't there. Was the game uploaded anew since this page came, so that a fresh page would find its files? True once for each
 *  upload: whoever gets the old page again, from some store on the way, isn't sent round in a circle. Without a place to note
 *  that down it is never true. `own`: this page's list of files. `may()`: whether the page can go now; when it can't, the upload isn't used up. */
export async function uploadedAnew({ own, href, fetch, store, may = () => true }) {
  if (!own) return false;
  const { pathname } = new URL(href), key = `orc reloaded ${pathname}`;
  try {
    const answer = await fetch(href.split('#')[0], { cache: 'no-store' }), now = answer.ok ? listOf(await answer.text()) : null;
    if (!now || now === own || store.getItem(key) === now || !may()) return false;
    store.setItem(key, now);
    return store.getItem(key) === now;
  } catch { return false; }
}
