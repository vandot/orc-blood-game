// A stick and keys on a phone's screen, for a game that asks for them with `thumbs` (CONTRACT.md, "Actions"). One thumb comes down
// anywhere on the lower left, and the stick is there; the keys lie round the corner of the other one. In a game that looks with the
// mouse, a finger beside them turns the view.

/** The keys, the first in the corner and the largest: in from the right, up from below, radius. CSS pixels, as all lengths here. */
const ARC = [[50, 50, 46], [56, 156, 36], [138, 106, 33], [157, 32, 30], [222, 104, 26], [232, 34, 26]];
const HIGH = 192, TOP = 0.37;      // how high the arc is, and where on the screen it ends at the latest
const SLOP = 12, REACH = 22;      // so far beside a key it still counts, and so far between the first two it is both
const DRAG = 0.006;      // radians the view turns for a pixel

/** Where all of it lies on a screen of this size, or on the part of one that begins at `left` and `top`. */
export function layout(many, width, height, left = 0, top = 0) {
  const foot = height - 8, arc = ARC.slice(0, many), size = Math.max(0, Math.min(1, (foot - TOP * height) / HIGH, (width / 2 - 10) / Math.max(1, ...arc.map(([x, , r]) => x + r))));
  return {
    keys: arc.map(([x, y, r]) => ({ x: left + width - 10 - x * size, y: top + foot - y * size, r: r * size })),
    // How far a thumb reaches doesn't grow with the longer side, nor on a tablet.
    stick: { r: Math.min(70, 0.15 * Math.min(width, height)), x: left + Math.min(174, width / 4), y: top + foot - 74 },
    isLeft: (x, y) => x - left < width / 2 && y - top >= height * 0.22,
  };
}

export class Thumbs {
  /** `area()`: the part of the screen that is free of notch and home bar, { left, top, width, height }. */
  constructor({ mouse, thumbs }, settings, canvas, signal, area = () => ({ left: 0, top: 0, width: page.innerWidth, height: page.innerHeight }), page = globalThis) {
    const { document } = page;
    Object.assign(this, { page, area, settings, looks: mouse === 'look', fingers: new Map(), taps: new Set(), on: new Set(), turned: [0, 0], keys: thumbs });
    const disc = (says = '') => { const e = document.createElement('div'); e.textContent = says; e.style.cssText = 'position:absolute;border-radius:50%;display:grid;place-content:center;text-align:center;transform:translate(-50%,-50%);font-weight:600;text-transform:uppercase'; return e; };
    this.place = document.createElement('div');
    this.place.id = 'thumbs';
    signal.addEventListener('abort', () => this.place.remove(), { once: true });
    this.place.setAttribute('aria-hidden', 'true');
    this.place.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;font-family:Own,Letters,system-ui,sans-serif';
    this.discs = thumbs.map((k) => disc(settings.actions[k].name.replace(/[-_]/g, ' ')));
    this.ring = disc();
    this.knob = disc();
    this.place.append(this.ring, this.knob, ...this.discs);
    // Over the game's words, so that none of them hides a key.
    document.querySelector('#words').after(this.place);
    // A finger that stays on the picture selects nothing and opens no menu.
    Object.assign(document.documentElement.style, { userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none' });
    this.fit();
    this.show(page.matchMedia('(any-pointer: coarse)').matches && !page.matchMedia('(any-pointer: fine)').matches);

    // What is taken here the page's own mouse and finger never hear of.
    const mine = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    canvas.addEventListener('pointerdown', (e) => {
      if (settings.open) { mine(e); return; }
      if (e.pointerType !== 'touch') { this.show(false); return; }
      // No other finger is down with this one: of those before nobody told that they went up.
      if (e.isPrimary) { this.fingers.clear(); this.on.clear(); }
      const f = this.take(e.clientX, e.clientY);
      if (!f) return;
      mine(e);
      this.fingers.set(e.pointerId, f);
      this.paint();
    }, { capture: true, signal });
    const of = (type, then) => page.addEventListener(type, (e) => { const f = this.fingers.get(e.pointerId); if (f) { mine(e); then(f, e); this.paint(); } }, { capture: true, signal });
    of('pointermove', (f, e) => this.move(f, e.clientX, e.clientY));
    of('pointerup', (f, e) => this.lift(e.pointerId));
    // The system took it away, for a call or a gesture of its own: then it was no press either.
    of('pointercancel', (f, e) => { for (const k of [f.key, f.also]) this.taps.delete(k); this.lift(e.pointerId); });
    page.addEventListener('keydown', () => { if (!settings.open) this.show(false); }, { signal });
    // A phone tells of it also when nothing has changed, and then a press must not get lost.
    page.addEventListener('resize', () => this.resized(), { signal });
  }
  // Use the page's live bindings. Its buttons 12 to 15 are up, down, left and right.
  get sticks() { return this.settings.actions.some(({ pad }) => pad >= 12 && pad <= 15); }
  /** Lays it out for its part of the screen. False when it was so already. */
  fit() {
    const { left, top, width, height } = this.area(), size = `${left} ${top} ${width} ${height}`;
    if (size === this.size) return false;
    this.size = size;
    this.at = layout(this.keys.length, width, height, left, top);
    return true;
  }
  resized() { if (this.fit()) this.none(); }
  /** Seen only while fingers play. */
  show(yes) {
    if (yes === this.shown) return;
    this.shown = yes;
    this.place.hidden = !yes;
    this.place.style.display = yes ? '' : 'none';
    this.none();
  }
  /** The key at a place, two between the first two, 'stick', or null. */
  under(x, y) {
    const near = this.at.keys.map((k, i) => [Math.hypot(x - k.x, y - k.y) - k.r, i]).filter(([d]) => d <= REACH).sort((a, b) => a[0] - b[0]), [a, b] = near;
    if (a && b && a[0] > 0 && a[1] < 2 && b[1] < 2) return [a[1], b[1]];
    if (a && a[0] <= SLOP) return [a[1], null];
    return [this.sticks && this.at.isLeft(x, y) ? 'stick' : null, null];
  }
  /** What a finger that comes down there does. Null when it isn't ours. */
  take(x, y) {
    // The first one after keys and mouse only brings all of it up.
    if (!this.shown) { this.show(true); return { is: 'nothing' }; }
    const [key, also] = this.under(x, y), at = { x0: x, y0: y, x, y };
    if (key === 'stick') return [...this.fingers.values()].some((f) => f.is === 'stick') ? { is: 'nothing' } : { is: 'stick', ...at };
    if (key !== null) { this.taps.add(key); if (also !== null) this.taps.add(also); return { is: 'key', key, also }; }
    return this.looks ? { is: 'look', ...at } : null;
  }
  move(f, x, y) {
    if (f.is === 'key') {
      // From key to key it may slide. Over the stick's place it keeps the one it had.
      const [key, also] = this.under(x, y), was = [f.key, f.also];
      f.also = also;
      if (also !== null && !was.includes(also)) this.taps.add(also);
      if (key !== 'stick' && key !== f.key) { f.key = key; if (key !== null && !was.includes(key)) this.taps.add(key); }
      return;
    }
    if (f.is === 'look') { this.turned[0] += (x - f.x) * DRAG; this.turned[1] -= (y - f.y) * DRAG; }
    f.x = x;
    f.y = y;
    if (f.is !== 'stick') return;
    // Past the rim the middle comes along, so that the way back is never long.
    const { r } = this.at.stick, far = Math.hypot(x - f.x0, y - f.y0);
    if (far > r) { f.x0 = x - (x - f.x0) / far * r; f.y0 = y - (y - f.y0) / far * r; }
    const dx = (x - f.x0) / r, dy = (y - f.y0) / r;
    [-dy, dy, -dx, dx].forEach((v, i) => {
      const pad = 12 + i;
      // Let go a little nearer the centre so a resting thumb doesn't flicker.
      if (v <= 0.3) this.on.delete(pad);
      else if (v > 0.4 && !this.on.has(pad)) { this.on.add(pad); this.taps.add(pad); }
    });
  }
  lift(id) { if (this.fingers.get(id)?.is === 'stick') this.on.clear(); this.fingers.delete(id); }
  isHeld(key) { return [...this.fingers.values()].some((f) => f.is === 'key' && (f.key === key || f.also === key)); }
  /** The actions held with fingers, as orc_step takes them. */
  held() {
    let bits = 0;
    this.keys.forEach((k, i) => { if (this.isHeld(i) || this.taps.has(i)) bits |= 1 << k; });
    this.settings.actions.forEach(({ pad }, k) => { if (pad >= 12 && pad <= 15 && (this.on.has(pad) || this.taps.has(pad))) bits |= 1 << k; });
    return bits;
  }
  /** What fingers turned the view since the last step: radians right and up. */
  look() { return this.turned; }
  stepped() { this.taps.clear(); this.turned = [0, 0]; }
  /** Lets go of everything. A finger that is still down does nothing more, and stays ours until it goes up. */
  none() { for (const f of this.fingers.values()) f.is = 'nothing'; this.on.clear(); this.stepped(); this.paint(); }
  paint() {
    if (!this.shown) return;
    const put = (e, { x, y, r }, on, plain) => Object.assign(e.style, { left: `${x}px`, top: `${y}px`, width: `${2 * r}px`, height: `${2 * r}px`, background: on ? '#f2f2f2d9' : plain, color: on ? '#111' : '#fff', boxShadow: '0 0 14px #0007', textShadow: on ? 'none' : '0 1px 3px #000c' });
    this.discs.forEach((e, i) => { const k = this.at.keys[i]; put(e, k, this.isHeld(i), '#2b2b2b8c'); e.style.fontSize = `${Math.min(k.r * 0.42, k.r * 2.7 / e.textContent.length)}px`; });
    const sticks = this.sticks;
    for (const part of [this.ring, this.knob]) part.style.display = sticks ? 'grid' : 'none';
    if (!sticks) return;
    const { stick } = this.at, f = [...this.fingers.values()].find((g) => g.is === 'stick');
    put(this.ring, f ? { x: f.x0, y: f.y0, r: stick.r } : stick, false, f ? '#2b2b2b8c' : '#2b2b2b59');
    put(this.knob, { x: f?.x ?? stick.x, y: f?.y ?? stick.y, r: stick.r * 0.42 }, !!f, '#c8c8c859');
  }
}
