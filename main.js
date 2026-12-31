// The start page of every game: ?seed=7, ?level=low|medium|high. With ?tool it does nothing by itself, and `orc see`
// steps and draws the game through `window.orc`.
import { Game, Instance, STEPS, makeSound, pointed } from './game.js';
import { controls } from './controls.js';
import { Thumbs } from './thumbs.js';
import { Host, streamInfo } from './host.js';
import { formatBytesNote, memoryFix, stopScreen } from './memory.js';
import { LEVELS, Player } from './play.js';
import { RATE, SoundLog, Sounds, clipSoundEvents, decoded, mixOffline } from './sound.js';
import { Keeper } from './saves.js';
import { Stats, createStatsPanel, formatStatsText, readWeights } from './stats.js';
import { Words } from './words.js';
import { Falls, uploadedAnew } from './again.js';
import { isLink, makeLink, readLink } from './link.js';
import { cannotDraw } from './cannot.js';

const canvas = document.querySelector('canvas'), stopped = document.querySelector('#stop');
const params = new URLSearchParams(location.search), tool = params.has('tool');
const dev = !!document.querySelector('meta[name="orc-dev"]');
const problems = [], falls = new Falls(), held = new Map();      // `held`: progress that the store doesn't take, for as long as this page is there
/** Somebody else's progress that is only looked at. Nothing is kept meanwhile. */
let guest = null;
let running = true, workers = [], sound = null, maker = null;
/** Whether a file or the graphics card failed this game since it last began: then what it stops on may not be its save's fault. */
let beside = false;
// A page that holds the whole game in one file (orc publish --one-file) hands out its files and workers itself.
const { get, worker } = globalThis.orcInside ?? { get: (name) => fetch(name), worker: (name) => new Worker(`${name}.js`, { type: 'module' }) };

function note(p) { if (p.kind === 'file' || p.kind === 'card') beside = true; if (problems.length < 50 && !problems.some((q) => q.kind === p.kind && q.text === p.text && q.line === p.line)) { problems.push(p); if (!tool) console.error(p.text); } }      // a visitor's browser keeps it, and orc publish reads it there
/** Ends the game with a sentence for whoever plays, and an optional clickable link. */
function stop(title, text, link = null) {
  if (!running) return;
  running = false;
  document.querySelector('#settings')?.close();
  document.querySelector('#controls')?.remove();
  document.querySelector('#loading')?.remove();
  document.querySelector('#orc-stats')?.remove();
  document.querySelector('#again')?.remove();
  for (const w of workers) w.terminate();
  maker?.terminate();
  sound?.close();
  if (document.pointerLockElement) document.exitPointerLock();
  stopped.hidden = false;
  stopped.querySelector('h1').textContent = title;
  stopped.querySelector('p').textContent = text;
  for (const e of stopped.querySelectorAll('a, div')) e.remove();
  if (link?.href) {
    const a = document.createElement('a');
    a.href = link.href;
    a.textContent = link.label;
    stopped.appendChild(a);
  }
}

/** A question over everything, one button for each answer. Gives the number of the one that was chosen. */
function ask(title, text, answers) {
  stopped.hidden = false;
  stopped.querySelector('h1').textContent = title;
  stopped.querySelector('p').textContent = text;
  const row = stopped.appendChild(document.createElement('div'));
  return new Promise((done) => {
    answers.forEach((says, i) => {
      const b = row.appendChild(document.createElement('button'));
      b.textContent = says;
      b.onclick = () => { row.remove(); stopped.hidden = true; done(i); };
      if (!i) b.focus();
    });
  });
}
/** Somebody opened a link that holds progress. What is in it was maybe written by a stranger: nothing of it is shown, a game of its own has
 *  to take it first, and the player's own progress is only touched when they say so. Gives the save to look at, or null. */
async function invited(id, keeper, anew) {
  const text = await readLink(id, location.hash);
  // Whatever it does to the page from here on, the next visit is without it.
  history.replaceState(history.state, '', location.pathname + location.search);
  let good = false;
  if (text !== null) {
    const trial = anew();
    try { good = trial.load(text); } catch { /* then it is none that can be used */ }
    try { if (!trial.i.dead) trial.free(); } catch { /* it goes with its memory */ }
  }
  if (!good) { await ask('This link can’t be used', 'It is cut off or changed, or it belongs to another game or to a newer version of this one. Your own progress is as it was.', ['Play my own game']); return null; }
  const own = keeper.found()[0]?.text;
  if (own === text) return null;
  const answer = await ask('This link holds somebody’s progress', own === undefined ? 'Look at it, and nothing of it is kept in this browser. Or take it over and go on from there.'
    : 'Look at it: your own progress stays as it is, and nothing new is kept. Or take it over: it takes the place of yours, and Controls can bring yours back.', ['Look at it', 'Take it over', 'Play my own game']);
  if (answer === 2) return null;
  if (answer === 1) {
    if (keeper.takeOver(text)) return null;
    await ask('There is no room for it', 'This browser can’t keep it, or allows no page to keep anything. Your own progress is as it was.', ['Look at it']);
  }
  return text;
}

async function open(level = LEVELS[params.get('level')] ?? 1) {
  const no = (text) => Object.assign(new Error(text), { kind: 'card' });
  beside = false;
  if (!isSecureContext) throw no('Browsers draw such games only from a safe address: one that begins with https, or 127.0.0.1 on your own computer. Open the game under such an address.');
  const { userAgent: ua, maxTouchPoints: touch } = navigator;
  if (!navigator.gpu) throw no(cannotDraw({ ua, touch }));
  const adapter = await navigator.gpu.requestAdapter(tool && !params.has('card') ? { forceFallbackAdapter: true } : { powerPreference: 'high-performance' });
  if (!adapter) throw no(cannotDraw({ ua, touch, none: false }));
  const wantPrices = tool && params.has('prices');
  let device;
  if (wantPrices && adapter.features.has('timestamp-query')) {
    try { device = await adapter.requestDevice({ requiredFeatures: ['timestamp-query'] }); } catch { device = await adapter.requestDevice(); }
  } else device = await adapter.requestDevice();
  const code = await brought('game.wasm', 'game.wasm');
  coming.done.add('game.wasm');
  if (!code) throw Object.assign(new Error('The game itself could not be loaded.'), { kind: 'file' });
  const module = await WebAssembly.compile(code);
  const seed = /^\d+$/.test(params.get('seed') ?? '') ? BigInt(params.get('seed')) : 1n;
  // Named scenes are only open to orc tools (Stage) and orc open; published pages ignore ?scene= even with ?tool.
  const scene = dev ? (params.get('scene') || null) : null;
  const anew = () => new Game(module, { seed, level, scene });
  let game = anew();
  // Whoever names a seed or a scene wants that game from its beginning, and the tools want it every time.
  const { saves, link } = game.about;
  let keeper = saves && !tool && !params.has('seed') && !game.scene ? new Keeper(saves, { say: (text) => note({ kind: 'save', text }), held, away: () => stop('The game goes on in another tab', 'It was played further there. This page has stopped, so that nothing of that gets lost.', { label: 'Go on here', href: location.href.split('#')[0] }) }) : null;
  if (keeper && link && isLink(location.hash)) guest = await invited(saves, keeper, anew);
  if (guest !== null) {
    keeper = null;
    let good = false;
    try { good = game.load(guest); } catch { /* the trial before took it, so this can't be */ }
    if (!good) { guest = null; game = anew(); }
  }
  if (keeper) game = keeper.begin(game, anew);
  document.title = game.about.name;
  if (!tool) device.pushErrorScope('out-of-memory');
  const ref = { game, level };
  const wasmOf = () => (ref.game ? ref.game.memory() : undefined);
  const onCardMemory = (p) => {
    const gpu = host.memory(), wasmBytes = wasmOf();
    note({ ...p, memory: true, gpu, wasmBytes, fix: memoryFix('card') });
    if (!tool) {
      const screen = stopScreen({ kind: 'card', memory: true, level: ref.level, href: location.href });
      stop(screen.title, screen.text, screen.link);
    }
  };
  const o = { live: null, lost: false, over: false };      // `over`: another beginning has taken its place, and what its card still tells is nobody's concern
  const host = new Host(device, canvas, (p) => { if (o.over) return; if (p.kind === 'card' && p.memory) onCardMemory(p); else note(p); });
  if (wantPrices) host.enablePrices();
  game.flush = (stream) => host.run(stream);
  device.lost.then(({ message, reason }) => {
    if (reason === 'destroyed' || o.over) return;
    const gpu = host.memory(), cardBytes = gpu.textureBytes + gpu.screenBytes + gpu.bufferBytes, wasmBytes = wasmOf();
    const bytes = formatBytesNote({ wasmBytes, ...gpu });
    note({ kind: 'card', lost: true, text: `the graphics card was lost: ${message}${bytes ? ` (${bytes})` : ''}`, gpu, wasmBytes });
    if (!tool) {
      const screen = stopScreen({ kind: 'lost', level: ref.level, href: location.href, cardBytes });
      // Before somebody plays there is nothing to bring back: whoever still reads a notice then sees this one.
      if (o.live) o.live(screen); else if (rising) o.lost = true; else stop(screen.title, screen.text, screen.link);
    }
  });
  return Object.assign(o, { game, host, module, level, ref, onCardMemory, keeper, card: { fallback: !!(adapter.info?.isFallbackAdapter ?? adapter.isFallbackAdapter), name: [adapter.info?.vendor, adapter.info?.architecture, adapter.info?.description].filter(Boolean).join(' '), timestamps: device.features.has('timestamp-query') }, letters: own(game.about.font), words: new Words(document.querySelector('#words'), { url: imageUrl, note }) });
}
/** What comes over the line before the game begins. Many hosts pack files on the way and then don't say how long they are,
 *  so `orc publish` and `orc open` write the sizes into the page. Without them every file counts the same. */
const coming = {
  sizes: JSON.parse(document.querySelector('#orc-files')?.textContent || 'null'),
  got: new Map(), done: new Set(), wanted: null, news: performance.now(), most: 0,
  heard(name, bytes = 0) { this.news = performance.now(); this.got.set(name, (this.got.get(name) ?? 0) + bytes); },
  /** 0 to 1, and never back. Before the game says what it wants, everything in the folder counts. */
  part() {
    const all = this.wanted ? ['game.wasm', ...this.wanted] : this.sizes ? Object.keys(this.sizes).filter((n) => !n.startsWith('assets/engine/')) : ['game.wasm'], known = (n) => this.sizes?.[n] > 0;
    let there = 0, whole = 0;
    // One that isn't in the folder, or is empty, weighs next to nothing and takes nothing from the others.
    for (const n of all) { const size = known(n) ? this.sizes[n] : 1; whole += size; there += this.done.has(n) ? size : known(n) ? Math.min(this.got.get(n) ?? 0, size * 0.99) : 0; }
    return (this.most = Math.max(this.most, (this.wanted || this.sizes ? 1 : 0.1) * there / whole));
  },
};
/** The bytes of an answer, told piece by piece as they arrive. Null when it breaks off. */
async function pieces(name, answer) {
  try {
    const parts = [], from = answer.body?.getReader();
    if (!from) parts.push(await answer.arrayBuffer());
    else for (let r; !(r = await from.read()).done;) { parts.push(r.value); coming.heard(name, r.value.length); }
    const whole = new Blob(parts), [a, b] = new Uint8Array(await whole.slice(0, 2).arrayBuffer());
    // orc publish packs the game and its models, and neither ever begins with these two bytes by itself
    return new Uint8Array(await (a === 0x1f && b === 0x8b && /\.(wasm|glb)$/.test(name) ? new Response(whole.stream().pipeThrough(new DecompressionStream('gzip'))) : whole).arrayBuffer());
  } catch { return null; }
}
const AGAIN = [1000, 3000];      // milliseconds before the second and the third try
/** The bytes of a file, or null. A line that breaks off for a moment, or a host that is out of breath, must not cost a game its
 *  models: then it is asked twice more. What the host says isn't there is not asked for again. */
async function brought(name, at) {
  for (let turn = 0; ; turn++) {
    const answer = await get(at).catch(() => null), bytes = answer?.ok ? await pieces(name, answer) : null;
    if (answer && [404, 410].includes(answer.status) && await anew()) return new Promise(() => {});      // the page goes, and nobody waits for this any more
    if (bytes || turn === AGAIN.length || !running || (answer && !answer.ok && answer.status < 500)) return bytes;
    await new Promise((done) => { setTimeout(done, AGAIN[turn]); });
    coming.got.delete(name);      // it comes from the beginning
  }
}
/** Puts away what has to last, and says whether the page may be loaded again without costing anybody their game. */
let parting = () => true;
/** The game was uploaded again since this page came, and one of its files is gone: the page is loaded again, once. */
const anew = () => (leaving ??= goesAnew().then((yes) => { if (!yes) leaving = null; return yes; }));
let leaving = null;      // several files may be gone at once, and all of them wait for one answer
async function goesAnew() {
  if (tool || dev || globalThis.orcInside || !running) return false;
  let store;
  try { store = sessionStorage; } catch { return false; }
  if (!await uploadedAnew({ own: document.querySelector('#orc-files')?.textContent, href: location.href, fetch: (...a) => fetch(...a), store, may: () => running && parting() })) return false;
  console.warn('The game was uploaded again since this page came, and a file of the old one is gone. The page is loaded again.');
  location.reload();
  return true;
}
const address = (path) => `assets/${path.split('/').map(encodeURIComponent).join('/')}`;
const IMAGE_TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' };
const insideUrls = new Map();
/** The address of an asset image for `Words`: direct URL on a host, or a cached blob URL from `orcInside` in a one-file page. */
function imageUrl(path) {
  const addr = address(path);
  if (!globalThis.orcInside) return addr;
  if (insideUrls.has(path)) return insideUrls.get(path);
  const ext = path.slice(path.lastIndexOf('.') + 1);
  const p = get(addr).then((a) => (a?.ok ? a.arrayBuffer() : null)).catch(() => null).then((b) => {
    const u = b ? URL.createObjectURL(new Blob([b], { type: IMAGE_TYPES[ext] ?? 'application/octet-stream' })) : null;
    insideUrls.set(path, u);
    return u;
  });
  insideUrls.set(path, p);
  return p;
}
async function file(path) {
  const name = `assets/${path}`, bytes = await brought(name, address(path));
  coming.done.add(name);
  coming.heard(name);
  if (bytes) return bytes;
  // A game in one file has only those of the engine's surfaces that orc publish knew of, and it said which it left out.
  if (!(globalThis.orcInside && path.startsWith('engine/'))) note({ kind: 'file', text: `assets/${path} didn't come` });
  return null;
}

/** The game's own letters. Ours stay behind them, and take over when they don't come. */
async function own(font) {
  const bytes = font && await file(font);
  if (!bytes) return;
  try { const face = await new FontFace('Own', bytes, { weight: '600' }).load(); document.fonts.add(face); return face; } catch { note({ kind: 'file', text: `assets/${font} can't be read as a font` }); }
}

/** A phone or a tablet without a mouse has most likely no keys either. It says so before the game begins and runs its
 *  battery down. Whoever has a keyboard all the same presses a key, and a tap goes on to look. */
async function keyboard({ actions, touch, thumbs }) {
  if (touch || thumbs) return;      // the game says that fingers are enough
  const byKeys = actions.some((a) => a.keys.length && !a.keys.some((k) => k.startsWith('Mouse')));
  if (!byKeys || !matchMedia('(any-pointer: coarse)').matches || matchMedia('(any-pointer: fine)').matches) return;
  stopped.hidden = false;
  stopped.querySelector('h1').textContent = 'This game needs a keyboard';
  stopped.querySelector('p').textContent = 'Open the same address on a computer to play it. If you have a keyboard here, press any key. To look at it without playing, tap the screen.';
  await new Promise((done) => { for (const e of ['keydown', 'click']) addEventListener(e, done, { once: true }); });
  if (running) stopped.hidden = true;      // meanwhile the card may be lost, and that has to stay on the page
}

/** The game's sounds, made in a worker of their own that holds nothing up, once the game asks for the first. A click or a key
 *  of any kind lets them begin. A game without any is left alone: no worker, no M. */
function sounds({ game, module, settings }, listen, here) {
  if (!game.sounds.length) return null;
  const made = new Map(), order = [], toneIndices = game.sounds.map((s, i) => (s.file ? -1 : i)).filter((i) => i >= 0);
  const preloadedTones = new Set(toneIndices.filter((i) => game.sounds[i].preload));
  const files = game.sounds.filter((s) => s.file).map((s) => s.file), bytes = new Map(), unread = [...files];
  const preloadFiles = new Set(game.sounds.filter((s) => s.file && s.preload).map((s) => s.file));
  const lazyFiles = files.filter((f) => !preloadFiles.has(f));
  // Preloaded files come through file(path) behind the loading page (for progress and "didn't come"). The rest come once the game stands,
  // so that it doesn't wait for them and the waiting page hears nothing of them.
  const fetched = (f) => bytes.get(f) ?? bytes.set(f, preloadFiles.has(f)
    ? file(f).then((u) => (u ? (u.byteLength === u.buffer.byteLength ? u.buffer : u.slice().buffer) : null))
    : get(address(f)).then((a) => (a.ok ? a.arrayBuffer() : null)).catch(() => null).then((b) => { if (!b) note({ kind: 'file', text: `assets/${f} didn't come` }); return b; })).get(f);
  const came = new Set();
  const read = async ({ file: f, loops }) => {
    came.add(f);
    const b = await fetched(f);
    // as it came it isn't needed any more once every sound of that file has it
    unread.splice(unread.indexOf(f), 1);
    if (!unread.includes(f)) bytes.delete(f);
    if (!b || !globalThis.OfflineAudioContext) return null;
    // a copy, for a file may be two sounds, and decoding takes the bytes away
    try { return { buffer: await decoded(new Uint8Array(b.slice(0)), !loops) }; } catch { note({ kind: 'file', text: `assets/${f} can't be read as a sound` }); return null; }
  };
  let tonePromises = null;
  const startTones = (want) => {
    if (tonePromises) return;
    tonePromises = new Map();
    for (const i of want) tonePromises.set(i, made.has(i) ? null : new Promise((done) => { made.set(i, done); }));
    const w = maker = worker('sound-worker');
    const finish = () => { for (const done of made.values()) done(null); };
    w.onmessage = ({ data }) => { if (data.done) { w.terminate(); finish(); } else { coming.news = performance.now(); made.get(data.i)?.(data.samples && { samples: data.samples }); } };
    w.onerror = (e) => { e.preventDefault(); w.terminate(); finish(); };
    w.postMessage({ module, order: want });
  };
  const make = (i) => {
    if (game.sounds[i].file) return read(game.sounds[i]);
    if (tonePromises) return tonePromises.get(i);
    if (preloadedTones.size) {
      startTones([...toneIndices.filter((k) => preloadedTones.has(k)), ...toneIndices.filter((k) => !preloadedTones.has(k))]);
      return tonePromises.get(i);
    }
    return new Promise((done) => {
      made.set(i, done);
      order.push(i);
      if (order.length === toneIndices.length) startTones(order);      // all of them are asked for at once, in the order in which they are wanted
    });
  };
  const ownsM = () => settings.actions.some((a) => a.keys.includes('KeyM'));
  const sign = document.querySelector('#sound');
  let gone = 0;
  const show = () => { sign.textContent = s.off ? 'Sound off (M)' : 'Sound on (M)'; sign.hidden = false; clearTimeout(gone); gone = setTimeout(() => { sign.hidden = true; }, 1500); };
  // If it was turned off another day, nobody should look for the reason.
  const s = new Sounds(game.sounds, make, { keep: !ownsM(), used: () => { if (s.off) show(); } });
  settings.onBindingsChanged = () => {
    s.rememberMute(!ownsM());
    if (ownsM()) sign.hidden = true;
  };
  s.hush = () => { clearTimeout(gone); sign.hidden = true; };
  s.preloadFiles = [...preloadFiles];
  // One after the other: forty at once would take the line from a model that is needed. One that is played before its turn comes at once,
  // and it may be read and let go of by the time its turn comes.
  s.fetch = async () => { for (const f of lazyFiles) if (here() && !came.has(f)) await fetched(f); };
  for (const e of ['keydown', 'pointerdown', 'click', 'touchend']) listen(window, e, () => s.wake(), { capture: true, passive: true });
  listen(document, 'visibilitychange', () => s.sleep(document.hidden));
  listen(window, 'keydown', (e) => { if (!settings.open && !ownsM() && s.used && e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { s.mute(); show(); } });
  window.orcSound = { stats: () => s.report() };
  return s;
}

const PAUSE = 1500;      // milliseconds between two pictures
/** A quiet page over everything while the game's files come: its name, and a line for how many are there. */
function curtain(name) {
  const page = document.createElement('div'), title = page.appendChild(document.createElement('div')), track = page.appendChild(document.createElement('div')), line = track.appendChild(document.createElement('div'));
  page.id = 'loading';
  page.setAttribute('role', 'status');
  title.textContent = name;
  page.style.cssText = 'position:fixed;inset:0;display:grid;place-content:center;justify-items:center;gap:18px;padding:16px;text-align:center;background:#07080c;color:#c9ced8;font-size:22px;letter-spacing:.06em';
  track.style.cssText = 'width:min(240px,60vw);height:2px;background:#ffffff1c';
  line.style.cssText = 'height:100%;width:0;background:#c9ced8';
  stopped.before(page);      // whatever stops the game has to be seen over it
  return { name: (text) => { title.textContent = text; }, show: (part) => { line.style.width = `${Math.round(part * 100)}%`; }, end: () => page.remove() };
}
/** The same, and its line moves with what has come. */
function covered(name) {
  const cover = curtain(name), moves = setInterval(() => { if (running) cover.show(coming.part()); else clearInterval(moves); }, 50);
  return { ...cover, end: () => { clearInterval(moves); cover.end(); } };
}
/** One sentence over the game, for a few seconds. */
function told(text) {
  document.querySelector('#again')?.remove();
  const e = document.createElement('div');
  e.id = 'again';
  e.setAttribute('role', 'status');
  e.textContent = text;
  stopped.before(e);
  setTimeout(() => e.remove(), 5000);
}
const SOON = 400;       // milliseconds that a game stands still for a file before it says so
const REST = 10000;      // milliseconds without a job after which the workers end
const PATIENCE = 20000;      // milliseconds in which nothing at all arrives; then the game begins with what is there

const safe = document.querySelector('#safe');
/** Where the picture lies in the window, how far it goes under a notch or a home bar on each side, and the part of the window that is free of
 *  both. Never asked of the window itself: a phone's window changes what it says while its bars slide and while the page is zoomed. */
function measured() {
  const p = canvas.getBoundingClientRect(), f = safe.getBoundingClientRect(), under = (n) => Math.max(0, Math.round(n));
  return { left: p.left, top: p.top, width: p.width, height: p.height, edges: { left: under(f.left - p.left), top: under(f.top - p.top), right: under(p.right - f.right), bottom: under(p.bottom - f.bottom) }, free: { left: f.left, top: f.top, width: f.width, height: f.height } };
}

/** For whoever plays: the game's steps follow the clock here, and only here. `again`: it fell and has begun anew by itself. */
function live(o, cover, again = false) {
  const { game, host, module, level, ref, onCardMemory, letters, words, keeper } = o;
  const life = new AbortController(), here = () => running && !life.signal.aborted;
  // A game that aims may have buttons among its words, and finds a finger on them by the picture's own measure.
  document.documentElement.classList.toggle('aims', game.about.mouse === 'point' || !!game.about.touch);
  let view = measured();
  const listen = (target, event, f, options) => target.addEventListener(event, f, { ...options, signal: life.signal });
  const keys = new Set(), taps = new Set(), { mouse, even, touch, modifiers } = game.about;
  const look = [0, 0], point = [0, 0];
  let wheel = 0;
  const down = (code) => { keys.add(code); taps.add(code); }, up = (code) => keys.delete(code), none = () => { keys.clear(); taps.clear(); thumbs?.none(); };
  listen(window, 'keydown', (e) => {
    if (settings.open || (e.target.id === 'controls' && ['Enter', 'Space'].includes(e.code))) return;
    const known = new Set(settings.actions.flatMap((a) => a.keys));
    const ownCtrl = modifiers === true && (known.has('ControlLeft') || known.has('ControlRight'));
    const ownAlt = modifiers === true && (known.has('AltLeft') || known.has('AltRight'));
    if (e.metaKey || (e.ctrlKey && !ownCtrl) || (e.altKey && !ownAlt) || !known.has(e.code)) return;
    e.preventDefault();
    if (!e.repeat) down(e.code);
  });
  listen(window, 'keyup', (e) => up(e.code));
  const release = () => { none(); clicked.clear(); finger = null; };
  listen(window, 'blur', release);
  listen(document, 'visibilitychange', () => { if (document.hidden) release(); });
  const aim = (e) => { [point[0], point[1]] = pointed(e.clientX - view.left, e.clientY - view.top, view.width, view.height, even); };
  // In a game that can be played with one finger only the first one counts, and until it goes up nothing else, not even a mouse.
  let finger = null;
  // A finger beside the stick or keys can aim while another thumb plays.
  const another = (e, first = false) => touch && (finger ? e.pointerId !== finger.pointerId : !e.isPrimary && !(first && e.pointerType === 'touch' && thumbs?.fingers.size));
  // While one button of the mouse is down, a browser tells of the others only as a move. `buttons` has all that are down at
  // that moment, the right one before the middle one, and is right again even after one went up unseen.
  const clicked = new Map(), bit = (b) => [1, 4, 2][b] ?? 1 << b;
  // A mouse and a finger can both hold Mouse0. Letting one go must leave the other down.
  const press = (e) => {
    const code = `Mouse${e.button}`;
    if (e.pointerType === 'mouse') { clicked.set(code, bit(e.button)); taps.add(code); }
    else down(code);
  };
  const released = (e) => {
    if (e.pointerType !== 'mouse') return;
    for (const [code, mask] of clicked) if (!(e.buttons & mask)) clicked.delete(code);
    if (!e.buttons && finger?.pointerType === 'mouse') finger = null;
  };
  const leaveMouse = () => {
    clicked.clear();
    if (finger?.pointerType === 'mouse') finger = null;
    for (const code of taps) if (typeof code === 'string' && code.startsWith('Mouse')) taps.delete(code);
  };
  listen(window, 'pointermove', (e) => {
    if (settings.open || e.pointerType !== 'mouse' || another(e)) return;
    released(e);
    const fresh = e.button >= 0 && e.buttons & bit(e.button);
    if (fresh && e.target === canvas && (mouse !== 'look' || loose || document.pointerLockElement === canvas)) press(e);
  });
  listen(window, 'pointerup', (e) => {
    if (another(e)) return;
    if (e.pointerType === 'mouse') released(e);
    else { finger = null; up(`Mouse${e.button}`); }
  });
  if (touch) {
    listen(window, 'pointermove', (e) => { if (!settings.open && !another(e)) aim(e); });
    // The system took the finger away, for a call or a gesture of its own: then it was no tap either.
    listen(window, 'pointercancel', (e) => {
      if (another(e)) return;
      if (e.pointerType === 'mouse') leaveMouse();
      else { finger = null; up('Mouse0'); taps.delete('Mouse0'); }
    });
    // A finger that stays on the picture selects nothing and opens no menu.
    Object.assign(document.documentElement.style, { userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none' });
  }
  // Inside somebody else's page the mouse often can't be taken. Then moving it over the picture turns the view, as far as the
  // picture goes. A page that had the mouse once is only left by Escape, and waits for the next click.
  let had = false, loose = false, near = false;
  const refused = () => { loose = !had; }, begins = (button) => settings.actions.some((a) => a.name === 'begin' && a.keys.includes(`Mouse${button}`));
  listen(document, 'pointerlockchange', () => { if (document.pointerLockElement === canvas) { had = true; loose = false; } else leaveMouse(); });
  listen(document, 'pointerlockerror', refused);
  listen(document.documentElement, 'mouseleave', () => { near = false; });      // the way outside is no turn
  listen(canvas, 'contextmenu', (e) => e.preventDefault());
  listen(canvas, 'pointerdown', (e) => {
    if (e.isPrimary && e.pointerType === finger?.pointerType) finger = null;      // nobody told that the one before went up
    if (another(e, true)) return;
    released(e);
    if (touch) { finger = e; aim(e); }      // a finger has no way to where it comes down, so nothing told of the place before
    // A click that takes the mouse is no more than that. Only the very first one also begins a game that has this button on `begin`:
    // its title says so. Whoever comes back after Escape is in the middle of it, and there it would be a shot.
    if (mouse === 'look' && document.pointerLockElement !== canvas) { (async () => canvas.requestPointerLock())().catch(refused); if (!loose && (had || !begins(e.button))) return; }
    press(e);
  });
  listen(window, 'mousemove', (e) => {
    if (settings.open) return;
    if (document.pointerLockElement === canvas || (loose && near)) { look[0] += e.movementX * 0.0022; look[1] -= e.movementY * 0.0022; }
    near = true;
    if (!touch) aim(e);      // after a tap a phone sends this late, maybe when the next finger is down already
  });
  listen(window, 'wheel', (e) => { if (!settings.open) wheel -= Math.max(-1, Math.min(1, e.deltaY / [100, 3, 1][e.deltaMode])); }, { passive: true });

  const settings = controls(game.about, words, taps, () => {
    release();
    look.fill(0);
    wheel = 0;
    last = null;
    owed = 0;
    paused = true;
    pauses += 1;
    work = 0;
  }, life.signal, game.i.has('orc_calm'), !game.about.link || (!keeper && guest === null) ? null : {
    guest: guest !== null,
    /** { href } or { why }, for the moment at which the panel opened. */
    async link() {
      const { text, wrong } = guest === null ? game.save() : { text: guest };
      if (!text) return { why: wrong ? 'This progress can’t be put into a link.' : 'There is no progress to share yet.' };
      const href = await makeLink(game.about.saves, text, location.href).catch(() => null);
      return href ? { href } : { why: 'This progress is too long for a link.' };
    },
    /** False when the two couldn't be changed. */
    back: keeper?.hasBefore() ? () => { keepNow(); if (keeper.look()) return true; if (!keeper.back()) return false; keeper.gone = true; location.reload(); return true; } : null,
  });
  const thumbs = game.about.thumbs ? new Thumbs(game.about, settings, canvas, life.signal, () => measured().free) : null;
  const remeasure = () => { view = measured(); words.edges = view.edges; thumbs?.resized(); };
  const looks = new ResizeObserver(remeasure);
  looks.observe(canvas);
  looks.observe(safe);
  listen(window, 'resize', remeasure);
  words.edges = view.edges;
  sound = sounds({ game, module, settings }, listen, here);
  /** Takes away all that this game has on the page, and gives its memory and its graphics card back. */
  const end = () => {
    o.over = true;
    life.abort();
    looks.disconnect();
    sign.remove();
    statsPanel?.remove();
    delete window.orcStats;
    clearTimeout(rest);
    for (const w of workers) w.terminate();
    workers = [];
    maker?.terminate();
    maker = null;
    sound?.hush();
    sound?.close();
    sound = null;
    delete window.orcSound;
    document.querySelector('#again')?.remove();
    parting = () => true;
    words.clear();
    letters.then((face) => { if (face) document.fonts.delete(face); });
    host.clear();
    host.device.destroy();
    try { if (!game.i.dead) game.free(); } catch { /* it fell, and its memory goes with it */ }
    coming.got.clear();
    coming.done.clear();
    Object.assign(coming, { wanted: null, most: 0, news: performance.now() });
  };
  /** The card is gone, or the game crashed. Whoever makes a game has to read why, and at once; whoever plays wants to go on. */
  const fall = (screen, may = true) => {
    if (!here()) return;
    if (dev || !may || !falls.may()) { stop(screen.title, screen.text, screen.link); return; }
    performance.mark('orc-fell', { detail: `${screen.title}\n${screen.text}` });      // orc publish finds it here, though the game goes on
    cover.end();
    end();
    rise(ref.level, screen).catch((e) => { note(plain(e)); stop(screen.title, screen.text, screen.link); });
  };
  const wrong = (e) => {
    if (!here()) return;
    // Don't blame a save for a missing file or a graphics card failure.
    const outside = e?.kind === 'card' || beside;
    keeper?.stopped(outside ? Infinity : game.steps);
    console.error(e);
    const mem = !!e?.memory, gpu = host.memory();
    const wasmBytes = e?.wasmBytes ?? game.memory();
    note({ kind: e?.kind ?? 'game', ...(mem && { memory: true, gpu, ...(wasmBytes !== undefined && { wasmBytes }), fix: e?.fix ?? memoryFix('trap') }), text: e?.message ?? String(e) });
    // What goes wrong before the first step would go wrong again, and so does a file that doesn't come. A save that is about to be put aside is the player's to know of.
    fall(stopScreen({ kind: e?.kind ?? 'game', memory: mem, level: ref.level, href: location.href, message: e?.message ?? String(e) }), game.steps > 0 && !e?.stays && !keeper?.blames());
  };
  /** True when all that the game wants to keep is in the store now. */
  const keepNow = () => { if (here()) try { return !!keeper?.keep(game, performance.now(), true); } catch (e) { wrong(e); } return false; };
  o.live = (screen) => { keepNow(); fall(screen); };
  // A game that can't be brought back is not to be ended for a file that it can do without.
  parting = () => { const kept = keepNow(); return !game.steps || kept; };
  listen(window, 'pagehide', keepNow);
  listen(window, 'storage', () => { if (here()) keeper?.look(); });
  if (game.about.link && (keeper || guest !== null)) listen(window, 'hashchange', () => { if (isLink(location.hash)) { keepNow(); location.reload(); } });
  listen(document, 'visibilitychange', () => { if (document.hidden) keepNow(); });
  // Workers begin when there is something to unpack and end when there was nothing for a while: the memory of one never gets
  // smaller, and after large pictures each of them would keep 60 MB for as long as somebody plays.
  const most = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
  let rest = null;
  const begin = () => {
    const w = worker('worker');
    w.postMessage({ module });
    w.busy = 0;
    w.onmessage = ({ data }) => {
      if (life.signal.aborted) return;
      if (!data.init) w.busy -= 1;
      coming.news = performance.now();
      if (data.error) wrong(Object.assign(Error(data.error), { kind: 'trap', memory: !!data.memory, ...(data.wasmBytes !== undefined && { wasmBytes: data.wasmBytes }), ...(data.memory && { fix: memoryFix('trap') }) }));
      else if (here()) try { game.jobDone(data.result); } catch (e) { wrong(e); }
      if (!here()) return;
      clearTimeout(rest);
      if (workers.every((x) => !x.busy)) rest = setTimeout(() => { if (workers.some((x) => x.busy)) return; for (const x of workers) x.terminate(); workers = []; }, REST);
    };
    w.onerror = (e) => wrong(Error(e.message || 'a background worker failed'));
    workers.push(w);
    return w;
  };
  let asked = 0, answered = 0;
  coming.wanted = [];
  // Letters and preloaded sounds are waited for like the other files.
  if (game.about.font) { asked += 1; coming.wanted.push(`assets/${game.about.font}`); letters.then(() => { answered += 1; }); }
  if (sound) {
    for (const f of sound.preloadFiles) coming.wanted.push(`assets/${f}`);
    for (const p of sound.preload()) { asked += 1; p.then(() => { coming.news = performance.now(); answered += 1; }); }
  }
  /** Sees to files and jobs. True when there was something new. */
  const background = () => {
    const before = asked;
    let jobs = 0;
    // One that doesn't come is an answer, too.
    for (const { i, path } of game.wants()) { asked += 1; coming.wanted?.push(`assets/${path}`); file(path).then((b) => { if (here()) game.give(i, b); }).catch(wrong).then(() => { answered += 1; }); }
    for (;;) {
      const job = (workers.length < most || workers.some((w) => w.busy < 2)) && game.job();
      if (!job) return jobs > 0 || asked > before;
      const least = workers.toSorted((a, b) => a.busy - b.busy)[0], free = least && (!least.busy || workers.length === most) ? least : begin();
      jobs += 1;
      free.busy += 1;
      free.postMessage({ job }, [job.buffer]);
    }
  };
  let last = null, owed = 0;
  // Whoever names a level gets that one, fixed. Else the game may choose by how long its pictures really take.
  const tells = game.i.has('orc_took') && !Object.hasOwn(LEVELS, params.get('level') ?? '');
  let work = 0, waiting = false, paused = false, pauses = 0;
  listen(document, 'visibilitychange', () => { paused = true; pauses += 1; work = 0; });
  const weights = readWeights(document.querySelector('#orc-weights')?.textContent ?? '');
  const stats = new Stats({ level: ref?.level ?? level, weights });
  const statsPanel = params.has('stats') ? createStatsPanel(document, stopped) : null;
  window.orcStats = () => {
    const alive = here() && !game.i.dead;
    const lv = ref?.level ?? level;
    stats.updateMemory({
      gpu: host.memory(),
      wasmBytes: game.memory(),
      loadedFiles: game.loadedFiles,
      level: lv,
      ...(alive && { lights: game.drawStats()?.lights ?? null }),
      ...(alive && !statsPanel && { waitingBytes: game.waits() }),
    });
    return stats.snapshot();
  };
  const measure = (between) => {
    // A pause says nothing about this computer: a hidden page, or one that stood still because the computer slept or the
    // window was dragged.
    if (between >= PAUSE) { pauses += 1; work = 0; }
    if (!waiting) {
      const from = performance.now(), before = pauses, done = () => { waiting = false; };
      waiting = true;
      host.device.queue.onSubmittedWorkDone().then(() => { if (before === pauses) work = performance.now() - from; }, () => {}).then(done);
    }
    const valid = between > 0 && between < PAUSE && !paused && !document.hidden;
    if (valid) { window.orcTook = { between, work }; if (tells) game.took(between, work); }
    if (!document.hidden) paused = false;
    return valid;
  };
  // The size is only set with a picture that is really drawn: setting it empties the canvas, and one that lacks something keeps the picture before.
  const fit = () => {
    const scale = Math.min(devicePixelRatio || 1, 2), width = Math.max(1, Math.round(view.width * scale)), height = Math.max(1, Math.round(view.height * scale));
    return [width, height];
  };
  let calm = false;
  const paint = (between) => {
    if (settings.calm !== calm) game.calm(calm = settings.calm);
    const [width, height] = fit(), stream = game.draw(width, height, between);
    if (!game.lacks() && (canvas.width !== width || canvas.height !== height)) { canvas.width = width; canvas.height = height; }
    const drawn = host.run(stream);
    words.show(game.words(), view.width, view.height);
    return drawn;
  };
  // Since when a picture lacks a file that may come later, and the sign for it.
  let lacking = null;
  const sign = document.createElement('div');
  sign.id = 'coming';
  sign.setAttribute('role', 'status');
  sign.textContent = 'Loading';
  sign.style.cssText = 'position:fixed;left:50%;bottom:12%;transform:translateX(-50%);padding:6px 14px;border-radius:4px;background:#07080ccc;color:#c9ced8;font-size:16px;letter-spacing:.06em;pointer-events:none';
  sign.hidden = true;
  stopped.before(sign);
  /** Whether the game has to stand still for a file, and whether it does so for too long. */
  const stands = (now, between) => {
    if (!game.lacks()) { lacking = null; sign.hidden = true; return false; }
    lacking ??= now;
    sign.hidden = now - lacking < SOON;
    // A page that was hidden, or a computer that slept, heard nothing in that time.
    if (between >= PAUSE) coming.news = performance.now();
    if (performance.now() - Math.max(lacking, coming.news) > PATIENCE) throw Object.assign(Error('A file that is needed here doesn’t come. Look at your connection.'), { stays: true });
    // What was pressed meanwhile was meant for a game that stood still, and this time says nothing about the computer.
    owed = 0;
    taps.clear();
    thumbs?.stepped();
    look.fill(0);
    wheel = 0;
    paused = true;
    pauses += 1;
    work = 0;
    return true;
  };
  const frame = (now) => {
    if (!here()) return;
    try {
      settings.poll();
      if (settings.open) { requestAnimationFrame(frame); return; }
      // After a pause the game goes on where it was, it doesn't run after the clock.
      owed = Math.min(owed + (last === null ? 0 : (now - last) / 1000 * STEPS), 6);
      const between = last === null ? 0 : now - last;
      last = now;
      const still = stands(now, between);
      if (!still && !game.steps && owed >= 1) keeper?.enter();      // the first step and its picture
      const stepFrom = performance.now();
      while (!still && owed >= 1) {
        let held = settings.step();
        settings.actions.forEach((a, k) => { if (a.keys.some((c) => keys.has(c) || clicked.has(c) || taps.has(c))) held |= 1 << k; });
        const bound = mouse === 'look' ? { look: [look[0] + settings.look[0], look[1] + settings.look[1]], point: [0, 0] } : { look: [0, 0], point: mouse === 'point' ? [...point] : [0, 0] };
        if (thumbs) {
          held |= thumbs.held();
          bound.look[0] += thumbs.look()[0];
          bound.look[1] += thumbs.look()[1];
          thumbs.stepped();
        }
        game.step({ held, ...bound, wheel });
        sound?.hear(game.heard, game.steps, () => game.camera());
        taps.clear();
        look.fill(0);
        wheel = 0;
        owed -= 1;
      }
      const stepMs = performance.now() - stepFrom;
      falls.played(game.steps);
      background();
      const why = game.problem();
      if (why) throw Error(why);
      const samplePanel = !!statsPanel && stats.due(now);
      // Sample waitingBytes right before draw() clears the stream, only at panel cadence so ordinary frames do zero extra WASM calls.
      const preDrawWaiting = samplePanel && !game.i.dead ? game.waits() : undefined;
      const drawFrom = performance.now();
      const drawn = paint(owed);
      const drawMs = performance.now() - drawFrom;
      keeper?.keep(game, now);
      keeper?.leave();
      sound?.look(() => game.camera());
      const valid = measure(between);
      const lv = ref?.level ?? level;
      stats.recordFrame({ between, valid, work, stepMs, drawMs, drawn, level: lv });
      if (samplePanel) {
        stats.updateMemory({ gpu: host.memory(), wasmBytes: game.memory(), waitingBytes: preDrawWaiting, loadedFiles: game.loadedFiles, lights: !game.i.dead ? (game.drawStats()?.lights ?? null) : null, level: lv });
        statsPanel.textContent = formatStatsText(stats.snapshot(), lv);
      }
    } catch (e) { return wrong(e); }
    requestAnimationFrame(frame);
  };

  // Nothing is stepped or drawn before the files are there that the game wants at once, and what is made of them.
  // Otherwise the scene comes piece by piece, and somebody walks before there is a floor. What it wants later holds
  // nothing up. No picture is asked for here, so it goes on in a hidden page as well.
  /** Waits for all that is on its way. False when it gave up on something that doesn't come. */
  const settled = async () => {
    // Somebody on a slow line waits as long as something comes.
    for (coming.news = performance.now(); here() && performance.now() - coming.news < PATIENCE; await new Promise((done) => { setTimeout(done, 30); })) {
      background();
      const why = game.problem();
      if (why) throw Error(why);
      if (answered === asked && workers.every((w) => !w.busy)) return true;
    }
    return false;
  };
  (async () => {
    let all = await settled();
    // The first picture takes long, because all shaders are made for it. It is made behind the curtain, and neither the
    // game's clock nor orc_took hears of it. It may be the first to want a file, and then it is made again with that.
    // Whoever has waited in vain once doesn't wait a second time.
    for (let i = 0; here() && i < 8; i++) {
      keeper?.enter();
      const drawn = paint(0);
      keeper?.leave();
      stats.recordFrame({ valid: false, drawn, level: ref?.level ?? level });
      await host.device.queue.onSubmittedWorkDone().catch(() => {});
      if (!here()) return;
      const more = background(), why = game.problem();
      if (why) throw Error(why);
      if (!all || !more) break;
      all = await settled();
    }
    if (!here()) return;
    // No step has run yet. Once the curtain is gone, never risk the player's progress.
    const short = await host.device.popErrorScope();
    if (!here()) return;
    if (short) {
      if (level !== 1 || params.has('level') || game.steps) {
        onCardMemory({ kind: 'card', memory: true, text: short.message || 'out of graphics memory' });
        return;
      }
      console.warn('The graphics card ran out of memory before the first picture. Trying once at low quality.');
      end();
      let next;
      try { next = await open(0); } catch (e) { cantStart(e); return; }      // the old game is over, and `wrong` speaks only for it
      if (running) live(next, cover, again);
      return;
    }
    // A visitor can be several steps into the game when the tools see the canvas. Record the boundary here.
    performance.mark('orc-first-picture', { detail: coming.wanted });
    coming.wanted = null;
    cover.end();
    settings.show();
    if (!again && guest !== null) told('You are looking at somebody’s progress. Nothing of it is kept.');
    if (again) told(keeper?.loaded ? 'The game had stopped. It goes on from your last save.' : 'The game had stopped and has begun again.');
    sound?.fetch();
    // What was pressed meanwhile was meant for a game that wasn't there yet.
    release();
    look.fill(0);
    wheel = 0;
    requestAnimationFrame(frame);
  })().catch(wrong);
}

/** The game fell. It begins again by itself, from its save if it has one, or says why it can't. */
let rising = false;
async function rise(level, screen) {
  rising = true;
  const cover = covered(document.title), wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
  for (let turn = 1; ; turn++) {
    // A phone takes the card from a page that nobody sees, and gives it back only to one that is seen.
    while (document.hidden) await new Promise((done) => { document.addEventListener('visibilitychange', done, { once: true }); });
    await wait(300 * turn);
    if (!running) return;
    let o;
    try { o = await open(level); } catch (e) {
      note(plain(e));
      if (falls.may()) continue;
      stop(screen.title, screen.text, screen.link);
      return;
    }
    if (running && !o.lost) { rising = false; live(o, cover, true); return; }
    // The new card went, too, or the page stopped meanwhile: nothing of this beginning stays.
    o.over = true;
    o.letters.then((face) => { if (face) document.fonts.delete(face); });
    o.host.clear();
    o.host.device.destroy();
    try { o.game.free(); } catch { /* it goes with its memory */ }
    if (!running) return;
    if (!falls.may()) { stop(screen.title, screen.text, screen.link); return; }
  }
}

/** For the tools: everything happens when it is asked for, and nothing by the clock. */
function driven({ game, host, words, module, level, ref, letters, card }) {
  const settle = async () => { await letters; return game.settle(file); };
  let soundLog = null, frozen = null;
  const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
  return {
    about: game.about,
    problems,
    snapshot() { return { gpu: host.memory(), wasmBytes: game?.memory() ?? 0, loadedFiles: [...(game?.loadedFiles ?? [])], loadingFile: game?.loadingFile ?? null, level: ref.level }; },
    /** Plays on for `n` steps at most: { gone, over, judged }. */
    start(play) { if (play.level !== undefined) ref.level = play.level; this.player = new Player(game, play); },
    /** The same from the beginning, in a new game. Safe after a trap or a failed scene start. */
    async again(play) {
      await host.done();
      frozen = null;
      const flush = game?.flush ?? ((stream) => host.run(stream));
      const old = game;
      game = null;
      ref.game = null;
      if (old && !old.i.dead) try { old.free(); } catch { /* already trapped */ }
      host.clear();
      words.clear();
      if (play.fresh) problems.length = 0;
      if (play.level !== undefined) ref.level = play.level;
      const next = new Game(module, play);
      next.flush = flush;
      game = next;
      ref.game = game;
      this.player = play.orders ? new Player(game, play) : null;
      if (soundLog) soundLog = new SoundLog(game.sounds, STEPS);
    },
    look(...a) { game.look(...a); },
    card: () => card,
    /** For orc speed: plays on for so many seconds, one step and one picture at a time. `rate` 0 goes as fast as the card and the computer can,
     *  60 waits between two pictures as a screen does. Gives the milliseconds between pictures, and of the game's own work on each. */
    async pace(seconds, rate) {
      const width = canvas.width = innerWidth, height = canvas.height = innerHeight, between = [], own = [], waits = [];
      const soon = () => new Promise((done) => { requestAnimationFrame(done); });
      const from = performance.now();
      let last = null, steps = 0, over = false;
      for (let n = 0; performance.now() - from < seconds * 1000; n++) {
        if (rate) { const due = from + n * 1000 / rate, left = due - performance.now(); if (left > 1) await new Promise((done) => { setTimeout(done, left); }); } else await soon();
        const now = performance.now();
        if (last !== null) between.push(now - last);
        last = now;
        await settle();
        const begun = performance.now();
        // after the end of a play its last moment is drawn on
        if (!over) { if (this.player ? this.player.next() : (game.step(), true)) steps += 1; else over = true; }
        const why = game.problem();
        if (why) throw Error(why);
        host.run(game.draw(width, height, 1));
        words.show(game.words(), width, height);
        own.push(performance.now() - begun);
        // two pictures may be on their way to the card, as in a browser that somebody plays in; the third waits
        waits.push(host.done());
        if (waits.length > 2) await waits.shift();
      }
      await host.done();
      return { pictures: own.length, seconds: (performance.now() - from) / 1000, between, own, steps, over };
    },
    listen(on) { soundLog = on ? new SoundLog(game.sounds, STEPS) : null; },
    soundEvents() { return { stepRate: STEPS, events: soundLog?.events ?? [] }; },
    async mixAudio({ begin, duration }) {
      const events = soundLog?.events ?? [];
      const clipped = clipSoundEvents(events, { begin, duration, stepRate: STEPS });
      const used = new Set([...clipped.plays.map((p) => p.name), ...clipped.holds.map((h) => h.name)]);
      const buffers = new Map(), rawFiles = new Map(), audioHints = [];
      let synth = null;
      for (const [i, s] of game.sounds.entries()) {
        if (s.file) {
          let raw = rawFiles.get(s.file);
          if (raw === undefined) {
            const answer = await get(address(s.file)).catch(() => null);
            raw = answer?.ok ? await answer.arrayBuffer().catch(() => null) : null;
            rawFiles.set(s.file, raw);
            if (!raw) note({ kind: 'file', text: `assets/${s.file} didn't come` });
          }
          if (!raw) continue;
          try { buffers.set(s.name, await decoded(new Uint8Array(raw.slice(0)), !s.loops)); } catch { note({ kind: 'file', text: `assets/${s.file} can't be read as a sound` }); }
        } else if (used.has(s.name)) {
          synth ??= new Instance(module);
          const samples = makeSound(synth, i);
          if (samples.length) buffers.set(s.name, samples);
          else audioHints.push({ where: `the sound ${s.name}`, what: 'orc_sound returned 0 samples, so it was skipped in the film', fix: 'Return non-empty samples from orc_sound, or run: orc check' });
        }
      }
      for (const [whose, { step: badStep, why }] of game.unheard) {
        audioHints.push({ where: why === 'form' ? 'orc_heard' : `the sound ${whose}`, what: `skipped in film audio at step ${badStep} (${why})`, fix: 'Run: orc check to see all sound faults.' });
      }
      const rendered = await mixOffline(clipped, { list: game.sounds, buffers, duration, rate: RATE });
      const config = { codec: 'opus', sampleRate: RATE, numberOfChannels: 2, bitrate: 128000 };
      if (!globalThis.AudioEncoder || !(await AudioEncoder.isConfigSupported(config)).supported) throw Object.assign(new Error('this browser can\'t encode Opus sound for films'), { kind: 'card', fix: 'Run: orc doctor --install, or leave --sound away.' });
      const packets = [];
      let codecPrivate = null, encodeError = null;
      const coder = new AudioEncoder({
        output: (chunk, metadata) => {
          if (!codecPrivate && metadata?.decoderConfig?.description) {
            const desc = metadata.decoderConfig.description;
            codecPrivate = toB64(desc instanceof ArrayBuffer ? new Uint8Array(desc) : new Uint8Array(desc.buffer, desc.byteOffset, desc.byteLength));
          }
          const b = new Uint8Array(chunk.byteLength);
          chunk.copyTo(b);
          packets.push({ at: Math.round(chunk.timestamp / 1000), data: toB64(b) });
        },
        error: (e) => { encodeError = e.message; },
      });
      coder.configure(config);
      const ch0 = rendered.getChannelData(0), ch1 = rendered.getChannelData(1), frameSize = 960;
      for (let offset = 0; offset < rendered.length; offset += frameSize) {
        const count = Math.min(frameSize, rendered.length - offset);
        const planar = new Float32Array(count * 2);
        planar.set(ch0.subarray(offset, offset + count), 0);
        planar.set(ch1.subarray(offset, offset + count), count);
        const data = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: count, numberOfChannels: 2, timestamp: Math.round(offset * 1e6 / RATE), data: planar });
        coder.encode(data);
        data.close();
      }
      await coder.flush().catch((e) => { encodeError ??= e.message; });
      coder.close();
      if (encodeError) throw Object.assign(new Error(`the film's sound could not be coded: ${encodeError}`), { kind: 'card', fix: 'Leave --sound away.' });
      return { rate: RATE, channels: 2, codecPrivate, packets, events, clipped, hasSounds: game.sounds.length > 0, clipEvents: clipped.plays.length + clipped.holds.length, hints: audioHints };
    },
    async go(n) {
      let gone = 0, over = false;
      for (await settle(); gone < n; gone++, await settle()) {
        if (this.player) {
          if (!this.player.next()) { over = true; break; }
        } else {
          game.step();
        }
        if (soundLog) soundLog.record(game.heard, game.steps, () => game.camera());
      }
      return { gone, over, judged: this.player?.judged ?? [] };
    },
    async draw(opts = null) {
      const width = canvas.width = innerWidth, height = canvas.height = innerHeight;
      const wantInspect = Boolean(opts?.inspect);
      if (wantInspect) game.setInspect(true);
      try {
        // The picture itself may be the first to want a file. Then the same moment is drawn again, as it is with that file.
        let drawn = host.run(game.draw(width, height, 1));
        for (let i = 0; i < 8 && await settle(); i++) drawn = host.run(game.draw(width, height, 1));
        words.show(game.words(), width, height);
        await document.fonts.ready;      // a font comes only once a word uses it
        await words.ready();
        await host.done();
        const stats = game.drawStats(), mem = host.memory();
        const inspect = wantInspect ? game.inspect() : undefined;
        const memory = { textureBytes: mem.textureBytes, screenBytes: mem.screenBytes, bufferBytes: mem.bufferBytes, wasmBytes: game.memory(), peakWaitingBytes: mem.peakWaitingBytes };
        return { ...(game.steps === 0 && { spare: game.spare() }), step: game.steps, camera: game.camera(), drawn: { ...drawn, ...(stats?.lights && { lights: stats.lights }), ...(stats?.things && { things: stats.things }), memory, words: words.place.childElementCount, width, height }, ...(wantInspect && { inspect, hasInspect: game.hasInspect() }), files: [...game.files], numbers: game.numbers(), problem: game.problem() };
      } finally {
        if (wantInspect) game.setInspect(false);
      }
    },
    /** Freezes one settled, replayable steady picture for `orc speed --prices`. */
    async freeze() {
      host.enablePrices();
      const width = canvas.width = innerWidth, height = canvas.height = innerHeight;
      await settle();
      host.run(game.draw(width, height, 1));
      for (let i = 0; i < 8 && await settle(); i++) host.run(game.draw(width, height, 1));
      words.show(game.words(), width, height);
      await document.fonts.ready;
      await host.done();
      let stream = null, info = null, drawn = null;
      for (let i = 0; i < 4; i++) {
        const candidate = game.draw(width, height, 1);
        const why = game.problem();
        if (why) throw Error(why);
        const meta = streamInfo(candidate);
        drawn = host.run(candidate);
        await host.done();
        if (await settle()) continue;
        if (!meta.lifecycleOps.length) { stream = candidate; info = meta; break; }
      }
      if (!stream) throw Object.assign(new Error('this game creates or frees graphics objects in every picture, so one steady picture can\'t be replayed'), { kind: 'card', fix: 'Keep GPU buffers, textures and pipelines alive across frames instead of recreating them every draw.' });
      words.show(game.words(), width, height);
      const why = game.problem();
      if (why) throw Error(why);
      const stats = game.drawStats(), partsInfo = host.parts(info.usedPipelines);
      const hasStats = Array.isArray(stats?.items);
      const bufDraws = hasStats ? host.bufferDraws(stream) : null;
      const items = hasStats ? stats.items.map((it) => {
        const buffers = [...new Set(it.buffers)];
        let submittedDraws = 0, submittedInstances = 0, submittedTriangles = 0;
        for (const b of buffers) {
          const rec = bufDraws.get(b);
          if (!rec) continue;
          submittedDraws += rec.draws;
          submittedInstances += rec.instances;
          submittedTriangles += rec.triangles;
        }
        return { name: it.name, buffers, sceneInstances: it.instances, submittedDraws, submittedInstances, submittedTriangles };
      }) : [];
      frozen = { stream, info, drawn, stats, width, height, variants: new Map() };
      return {
        step: game.steps, width, height,
        passes: info.passes, draws: drawn.draws, instances: drawn.instances, triangles: drawn.triangles,
        usedPipelines: info.usedPipelines.size,
        hasStats,
        items,
        parts: partsInfo.active,
        inactiveParts: partsInfo.inactive,
        markerErrors: partsInfo.errors,
      };
    },
    /** Builds (if needed) and warms a variant or item-skip outside timed samples. */
    async priceWarm({ part = null, skipBuffers = null } = {}) {
      if (!frozen) throw Error('freeze() must be called before priceWarm()');
      let overrides = null, swappedPipelines = 0, swappedShaders = 0, errors = [];
      if (part) {
        let built = frozen.variants.get(part);
        if (!built) {
          built = await host.buildVariant(part, frozen.info.usedPipelines);
          if (built.ok) frozen.variants.set(part, built);
        }
        if (!built.ok) return { ok: false, swappedPipelines: 0, swappedShaders: 0, skippedDraws: 0, keptDraws: frozen.drawn.draws, errors: built.errors };
        overrides = built.overrides;
        swappedPipelines = built.swappedPipelines;
        swappedShaders = built.swappedShaders;
      }
      const skipSet = skipBuffers?.length ? new Set(skipBuffers) : null;
      const opts = (overrides || skipSet) ? { ...(overrides && { overrides }), ...(skipSet && { skipBuffers: skipSet }) } : null;
      let drawn = host.run(frozen.stream, opts);
      drawn = host.run(frozen.stream, opts);
      await host.done();
      return { ok: true, swappedPipelines, swappedShaders, skippedDraws: drawn.skipped ?? 0, keptDraws: drawn.draws, errors };
    },
    /** Replays the frozen picture `reps` times, returning GPU timestamps (or draw counts when `timed` is false). */
    async priceRun({ part = null, skipBuffers = null, reps = 3, timed = true } = {}) {
      if (!frozen) throw Error('freeze() must be called before priceRun()');
      const overrides = part ? frozen.variants.get(part)?.overrides ?? null : null;
      if (part && !overrides) throw Error(`variant for part "${part}" was not warmed`);
      const skipSet = skipBuffers?.length ? new Set(skipBuffers) : null;
      const opts = (overrides || skipSet) ? { ...(overrides && { overrides }), ...(skipSet && { skipBuffers: skipSet }) } : null;
      const samples = [];
      let lastDrawn = null;
      for (let i = 0; i < reps; i++) {
        if (timed) {
          const r = await host.runTimed(frozen.stream, opts);
          lastDrawn = r.drawn;
          samples.push({ valid: r.valid, ms: r.ms, reason: r.reason ?? null });
        } else {
          lastDrawn = host.run(frozen.stream, opts);
        }
      }
      if (!timed) await host.done();
      return { samples, drawn: lastDrawn };
    },
    /** Drops compiled price variants and paints the untouched frozen picture once. */
    async priceClear() {
      if (!frozen) return true;
      frozen.variants.clear();
      host.run(frozen.stream);
      await host.done();
      return true;
    },
  };
}

const plain = (e) => ({ kind: e.kind ?? (e.name === 'StreamError' ? 'stream' : 'game'), text: e.message, fix: e.fix, line: e.line, ...(e.memory && { memory: true, ...(e.wasmBytes !== undefined && { wasmBytes: e.wasmBytes }) }), ...(e.file && { file: e.file }) });
/** It didn't even begin. */
function cantStart(e) {
  note(plain(e));
  if (e?.memory) {
    const screen = stopScreen({ kind: e.kind ?? 'trap', memory: true, level: LEVELS[params.get('level')] ?? 1, href: location.href });
    stop(screen.title, screen.text, screen.link);
  } else stop('This game can’t start here', e.fix ? `${e.message}. ${e.fix}` : e.message);
}
if (tool) {
  // Errors leave here as plain objects: a thrown one would lose what to do about it.
  const safe = (work) => async (...a) => { try { return { ok: await work(...a) }; } catch (e) { return { wrong: plain(e) }; } };
  window.orc = open().then(driven).then((o) => ({ ok: true, about: o.about, problems, snapshot: () => o.snapshot(), start: safe(async (p) => o.start({ ...p, seed: BigInt(p.seed) })), go: safe((n) => o.go(n)), draw: safe((opts) => o.draw(opts)), look: safe(async (...a) => o.look(...a)), pace: safe((...a) => o.pace(...a)), card: safe(async () => o.card()), again: safe(async (p) => o.again({ ...p, seed: BigInt(p.seed), scene: dev ? (p.scene ?? null) : null })), listen: safe(async (on) => o.listen(on)), soundEvents: safe(async () => o.soundEvents()), mixAudio: safe((opts) => o.mixAudio(opts)), freeze: safe(() => o.freeze()), priceWarm: safe((spec) => o.priceWarm(spec)), priceRun: safe((spec) => o.priceRun(spec)), priceClear: safe(() => o.priceClear()) }), (e) => ({ ok: false, wrong: plain(e), problems }));
} else {
  // The name stands in the page's title before the game itself is there.
  const cover = covered(coming.sizes ? document.title : '');
  open().then(async (o) => { cover.name(o.game.about.name); await keyboard(o.game.about); if (running) live(o, cover); }).catch(cantStart);
  // Safari zooms the page by two fingers, on a trackpad too, and stays zoomed over a reload. The styles keep most of it away. Whoever is in a zoomed page gets out.
  const zoomed = () => document.documentElement.classList.toggle('zoomed', (visualViewport?.scale ?? 1) > 1.05);
  zoomed();
  visualViewport?.addEventListener('resize', zoomed);
  for (const e of ['gesturestart', 'gesturechange']) document.addEventListener(e, (g) => { if (!zoomed() && !g.target?.closest?.('#stop, #licences')) g.preventDefault(); }, { passive: false });
}
