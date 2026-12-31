// The live page alone knows about the player's controls. A game still receives the same bits and turns.
const directions = ['up', 'down', 'left', 'right'];
const keyCode = (code) => typeof code === 'string' && /^[A-Z][A-Za-z0-9]{0,31}$/.test(code)
  && !/^(Meta|Alt|Control|Mouse|F5$|F12$|Escape$|Tab$|Unidentified$)/.test(code);
const button = (n) => Number.isInteger(n) && n >= 0 && n <= 16 && n !== 8 && n !== 16;
const scales = [1, 1.25, 1.5];

export function standard({ name, keys }) {
  const has = (...codes) => codes.some((c) => keys.includes(c));
  if (name === 'begin') return 9;
  if (name === 'restart') return 1;
  if (has('Space')) return 0;
  if (has('Mouse0')) return 7;
  if (has('Enter')) return 3;
  const arrows = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], letters = ['KeyW', 'KeyS', 'KeyA', 'KeyD'];
  const at = arrows.findIndex((code, i) => has(code, letters[i]));
  if (at >= 0) return 12 + at;
  return new Map([['jump', 0], ['go', 0], ['use', 2], ['fire', 7], ['ahead', 12], ['back', 13], ...directions.map((d, i) => [d, i + 12])]).get(name);
}

/** A stored value can come from another page on the same host. Only take settings we know. `reduce` is null until the player
 *  has chosen: then the system's own wish counts. */
export function bindings(actions, text = '') {
  let saved;
  try { if (typeof text === 'string' && text.length <= 16384) saved = JSON.parse(text); } catch { /* use defaults */ }
  const keys = new Map(), pads = new Map();
  const read = (map, name) => map && typeof map === 'object' && !Array.isArray(map) && Object.hasOwn(map, name) ? map[name] : undefined;
  for (const { name } of actions) {
    const key = read(saved?.keys, name), pad = read(saved?.pads, name);
    if (keyCode(key)) keys.set(name, key);
    if (button(pad)) pads.set(name, pad);
  }
  return { keys, pads, scale: scales.includes(saved?.scale) ? saved.scale : 1, contrast: saved?.contrast === true, reduce: typeof saved?.reduce === 'boolean' ? saved.reduce : null };
}

/** Poll once per picture. Direction buttons and the left stick mean the same thing. */
export function sample(pad) {
  const held = new Set(), axes = pad?.axes ?? [];
  pad?.buttons?.forEach((b, n) => { if (b?.pressed || b?.value >= 0.5) held.add(n); });
  [ -axes[1], axes[1], -axes[0], axes[0] ].forEach((value, i) => { if (value >= 0.5) held.add(12 + i); });
  const x = axes[2] || 0, y = axes[3] || 0, r = Math.hypot(x, y);
  const speed = r > 0.2 ? 0.05 * (Math.min(1, r) - 0.2) / (0.8 * r) : 0;
  return { held, look: speed ? [x * speed, -y * speed] : [0, 0] };
}

const labels = ['South', 'East', 'West', 'North', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'Left click', 'Right click', 'Up', 'Down', 'Left', 'Right'];
const element = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; };

/** `calms`: the game can be told that the player wants less motion. For one that can't there is no such button. `progress`: for a game
 *  whose progress goes into a link, { guest, link(), back }. */
export function controls(about, words, taps, pause, signal, calms = false, progress = null) {
  const key = 'orc controls ' + about.name;
  let stored;
  try { stored = localStorage.getItem(key); } catch { /* private browsing */ }
  let prefs = bindings(about.actions, stored), capture = null, previous = new Set(), active = true;
  let pad = sample(), actions;
  const system = matchMedia('(prefers-reduced-motion: reduce)'), calm = () => calms && (prefs.reduce ?? system.matches);
  // the button says what the game is told, in the same moment
  let said = null;
  const say = () => { const on = calm(); if (on !== said) reduce.setAttribute('aria-pressed', said = on); return on; };
  // What was down when the panel closed belongs to the panel until it is let go: East goes back there, and restarts a game.
  const spent = new Set();
  const open = element('button', 'Controls'), panel = document.createElement('dialog'), title = element('h2', 'Controls & accessibility');
  open.id = 'controls';
  open.hidden = true;
  panel.id = 'settings';
  title.id = 'settings-title';
  panel.setAttribute('aria-labelledby', title.id);
  const list = element('div', ''), note = element('p', ''), scale = element('button', ''), contrast = element('button', ''), reduce = element('button', '');
  note.setAttribute('role', 'status');
  const reset = element('button', 'Reset defaults'), done = element('button', 'Done');
  // What came of a click is said beside the button: the note at the top may be out of sight by then.
  const share = element('button', 'Copy progress link'), field = document.createElement('input'), outcome = element('p', ''), back = element('button', progress?.guest ? 'Play my own game' : 'Bring back my earlier progress');
  outcome.setAttribute('role', 'status');
  field.readOnly = true;
  field.hidden = true;
  field.setAttribute('aria-label', 'Progress link');
  back.onclick = () => {
    if (progress.guest) location.reload();
    else if (!progress.back()) { outcome.textContent = 'This browser has no room to change the two. All is as it was.'; outcome.scrollIntoView({ block: 'nearest' }); }
  };
  let href = null, turn = 0;
  // Made before the click: a browser copies only in the very moment of one.
  const prepare = async () => {
    const mine = ++turn;
    share.disabled = true;
    outcome.textContent = '';
    share.textContent = 'Copy progress link';
    field.hidden = true;
    href = null;
    const made = await progress.link();
    if (!panel.open || mine !== turn) return;      // closed meanwhile, or opened once more
    href = made.href ?? null;
    share.disabled = !href;
    share.textContent = made.why ?? 'Copy progress link';
  };
  share.onclick = async () => {
    try {
      await navigator.clipboard.writeText(href);
      outcome.textContent = `Copied. Whoever opens the link can look at this progress or go on from it.${href.length > 2000 ? ' It is long, and some chats cut it off.' : ''}`;
    } catch {
      field.value = href;
      field.hidden = false;
      field.select();
      outcome.textContent = 'This browser didn’t copy it. Here is the link to copy by hand.';
    }
    outcome.scrollIntoView({ block: 'nearest' });
  };
  panel.append(title, note, list, scale, contrast, ...(calms ? [reduce] : []), ...(progress ? [share, ...(progress.guest || progress.back ? [back] : []), outcome, field] : []), reset, done);
  document.body.append(open, panel);
  // Numbers are pad buttons. Keyboard and mouse codes are strings. A loading pause clears all taps together.
  const clear = () => {
    for (const code of taps) if (typeof code === 'number') taps.delete(code);
    pad = sample();
    previous.clear();
  };
  const cancel = () => {
    capture = null;
    note.textContent = 'Choose a key or button to replace it. Select opens controls. Escape or East goes back.';
  };
  const captureButton = (target, name, kind) => {
    target.onclick = () => {
      capture = { name, kind, target };
      note.textContent = 'Press a ' + (kind === 'keys' ? 'key' : 'pad button') + ' for ' + name + '. Escape cancels.';
    };
    target.setAttribute('aria-label', name + ' ' + (kind === 'keys' ? 'keys' : 'pad') + ': ' + target.textContent);
    return target;
  };
  const apply = () => {
    actions = about.actions.map((a) => ({ name: a.name, keys: prefs.keys.has(a.name) ? [prefs.keys.get(a.name)] : a.keys, pad: prefs.pads.get(a.name) ?? standard(a) }));
    words.scale = prefs.scale;
    words.contrast = prefs.contrast;
    scale.textContent = 'Text size ' + prefs.scale + '×';
    contrast.textContent = 'High contrast';
    reduce.textContent = 'Reduce motion';
    contrast.setAttribute('aria-pressed', prefs.contrast);
    say();
    list.replaceChildren(element('strong', 'Action'), element('strong', 'Keys'), element('strong', 'Pad'));
    for (const { name, keys, pad } of actions) {
      list.append(element('span', name), captureButton(element('button', keys.join(' / ') || '—'), name, 'keys'),
        captureButton(element('button', labels[pad] ?? '—'), name, 'pads'));
    }
    cancel();
  };
  apply();
  const change = () => {
    const index = [...list.children].indexOf(document.activeElement);
    const hadM = actions.some((a) => a.keys.includes('KeyM'));
    apply();
    if (hadM !== actions.some((a) => a.keys.includes('KeyM'))) api.onBindingsChanged?.();
    if (index >= 0) list.children[index].focus();
    try { localStorage.setItem(key, JSON.stringify({ ...prefs, keys: Object.fromEntries(prefs.keys), pads: Object.fromEntries(prefs.pads) })); }
    catch { note.textContent = 'This browser could not keep the settings for your next visit.'; }
  };
  reset.onclick = () => { prefs = bindings(about.actions); change(); };
  scale.onclick = () => { prefs.scale = scales[(scales.indexOf(prefs.scale) + 1) % scales.length]; change(); };
  contrast.onclick = () => { prefs.contrast = !prefs.contrast; change(); };
  reduce.onclick = () => { prefs.reduce = !calm(); change(); };
  open.onpointerdown = (e) => e.stopPropagation();
  open.onclick = () => {
    document.exitPointerLock?.();
    cancel();
    pause();
    taps.clear();
    panel.showModal();
    if (progress) prepare();
  };
  // A dialog's close event runs later and could erase the first tap back in the game.
  const close = () => {
    cancel();
    pause();
    for (const b of pad.held) spent.add(b);
    panel.close();
    document.querySelector('canvas').focus();
  };
  done.onclick = close;
  panel.oncancel = (e) => { e.preventDefault(); if (capture) cancel(); else close(); };
  panel.onkeydown = (e) => {
    e.stopPropagation();
    if (!capture) return;
    if (e.code === 'Escape') { e.preventDefault(); cancel(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || e.code === 'Tab') return;
    e.preventDefault();
    if (capture.kind === 'keys' && keyCode(e.code) && !e.repeat) { prefs.keys.set(capture.name, e.code); change(); }
  };
  panel.onfocusin = (e) => { if (capture && e.target !== capture.target) cancel(); };
  const move = (by) => {
    const items = [...panel.querySelectorAll('button:not(:disabled)')], at = items.indexOf(document.activeElement);
    items[(at + by + items.length) % items.length].focus();
  };
  const poll = () => {
    if (!active || document.hidden) { clear(); return; }
    let device;
    try { device = Array.from(navigator.getGamepads?.() ?? []).find((p) => p?.connected !== false && p?.mapping === 'standard'); } catch { /* access denied */ }
    if (!device) { clear(); return; }
    pad = sample(device);
    for (const b of spent) if (!pad.held.has(b)) spent.delete(b);
    const pressed = [...pad.held].filter((b) => !previous.has(b));
    previous = pad.held;
    if (pressed.includes(8)) { if (panel.open) close(); else open.click(); return; }
    if (!panel.open) { for (const b of pressed) if (!spent.has(b)) taps.add(b); return; }
    const b = pressed[0];
    if (capture?.kind === 'pads' && button(b)) { prefs.pads.set(capture.name, b); change(); }
    else if (b === 1) { if (capture) cancel(); else close(); }
    else if (!capture && b === 0) document.activeElement?.click();
    else if (!capture && b >= 12 && b <= 15) move(b === 12 || b === 14 ? -1 : 1);
  };
  const on = signal ? { signal } : undefined;
  for (const event of ['gamepadconnected', 'gamepaddisconnected']) addEventListener(event, clear, on);
  system.addEventListener('change', say, on);
  addEventListener('blur', () => { active = false; clear(); }, on);
  addEventListener('focus', () => { active = true; }, on);
  document.addEventListener('visibilitychange', clear, on);
  signal?.addEventListener('abort', () => { if (panel.open) panel.close(); open.remove(); panel.remove(); }, { once: true });
  const api = {
    show() { open.hidden = false; }, poll,
    get open() { return panel.open; }, get actions() { return actions; },
    get look() { return pad.look; },
    get calm() { return say(); },
    step() {
      let bits = 0;
      actions.forEach((a, i) => { if ((pad.held.has(a.pad) && !spent.has(a.pad)) || taps.has(a.pad)) bits |= 1 << i; });
      return bits;
    },
  };
  return api;
}
