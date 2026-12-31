// Live performance and memory statistics (?stats overlay and window.orcStats()). Pure JS core; no Node imports.

export const STATS_CADENCE = 250;
export const STATS_WINDOW = 30;
const LEVEL_NAMES = ['low', 'medium', 'high'];
const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : 0);
const mb1 = (n) => ((n || 0) / 1e6).toFixed(1);

/** Parses optional `<script type="application/json" id="orc-weights">` safely. */
export function readWeights(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

/** Ranks loaded `.glb` files at `level` (0 low, 1 medium, 2 high) from precomputed `#orc-weights`. */
export function rankLoadedModels(weights, loadedFiles, level = 1, limit = 5) {
  if (!weights || !Array.isArray(loadedFiles) || !loadedFiles.length) return [];
  const idx = level === 0 || level === 2 ? level : 1;
  const seen = new Set(), out = [];
  for (const rel of loadedFiles) {
    if (typeof rel !== 'string' || seen.has(rel)) continue;
    seen.add(rel);
    const w = Object.hasOwn(weights, rel) ? weights[rel] : null;
    if (!w || !Array.isArray(w.bytes)) continue;
    const bytes = Number(w.bytes[idx]) || 0;
    const textureBytes = Array.isArray(w.textureBytes) ? (Number(w.textureBytes[idx]) || 0) : 0;
    out.push({
      path: `assets/${rel}`,
      bytes,
      textureBytes,
      geometryBytes: Number(w.geometryBytes) || 0,
      pictures: Number(w.pictures) || 0,
      maxSide: Number(w.maxSide) || 0,
    });
  }
  return out
    .sort((a, b) => b.bytes - a.bytes || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .slice(0, limit);
}

/** Tracks rolling frame timing, draw counts, lights, and live GPU/WASM memory for `window.orcStats()` and `?stats`. */
export class Stats {
  constructor({ level = 1, weights = null, windowSize = STATS_WINDOW } = {}) {
    this.level = level;
    this.weights = weights && typeof weights === 'object' && !Array.isArray(weights) ? weights : null;
    this.windowSize = Math.max(1, windowSize);
    this.intervals = [];
    this.intervalSum = 0;
    this.between = 0;
    this.work = 0;
    this.stepMs = 0;
    this.drawMs = 0;
    this.passes = 0;
    this.draws = 0;
    this.instances = 0;
    this.triangles = 0;
    this.lights = null;
    this.memory = { textureBytes: 0, screenBytes: 0, bufferBytes: 0, wasmBytes: 0, waitingBytes: 0, peakWaitingBytes: 0 };
    this.loadedCount = -1;
    this.loadedLast = null;
    this.cachedLevel = -1;
    this.cachedHeavy = [];
    this.lastPanelAt = -Infinity;
  }
  /** Records one live frame. `valid` matches `measure()`'s pause/visibility filter. */
  recordFrame({ between = 0, valid = false, work = 0, stepMs = 0, drawMs = 0, drawn = null, level } = {}) {
    if (level !== undefined) this.level = level;
    this.stepMs = r2(stepMs);
    this.drawMs = r2(drawMs);
    if (drawn) {
      this.passes = drawn.passes ?? 0;
      this.draws = drawn.draws ?? 0;
      this.instances = drawn.instances ?? 0;
      this.triangles = drawn.triangles ?? 0;
    }
    if (valid && Number.isFinite(between) && between > 0) {
      this.intervals.push(between);
      this.intervalSum += between;
      if (this.intervals.length > this.windowSize) this.intervalSum -= this.intervals.shift();
      this.between = r2(between);
      this.work = r2(work);
    }
  }
  /** Updates live memory, optional lights, and cached loaded-model ranking (only when `loadedFiles` or `level` changes). */
  updateMemory({ gpu = null, wasmBytes, waitingBytes, loadedFiles = null, lights, level } = {}) {
    if (level !== undefined) this.level = level;
    if (gpu) {
      this.memory.textureBytes = gpu.textureBytes ?? 0;
      this.memory.screenBytes = gpu.screenBytes ?? 0;
      this.memory.bufferBytes = gpu.bufferBytes ?? 0;
      this.memory.peakWaitingBytes = gpu.peakWaitingBytes ?? 0;
    }
    if (wasmBytes !== undefined) this.memory.wasmBytes = wasmBytes;
    if (waitingBytes !== undefined) this.memory.waitingBytes = waitingBytes;
    if (lights !== undefined) this.lights = lights ? { ...lights } : null;
    if (Array.isArray(loadedFiles)) {
      const last = loadedFiles.length ? loadedFiles[loadedFiles.length - 1] : null;
      if (loadedFiles.length !== this.loadedCount || last !== this.loadedLast || this.level !== this.cachedLevel) {
        this.loadedCount = loadedFiles.length;
        this.loadedLast = last;
        this.cachedLevel = this.level;
        this.cachedHeavy = rankLoadedModels(this.weights, loadedFiles, this.level, 5);
      }
    }
  }
  /** Rolling FPS from total valid frame intervals. */
  fps() {
    if (!this.intervals.length || !(this.intervalSum > 0)) return 0;
    return Math.round((1000 * this.intervals.length / this.intervalSum) * 10) / 10;
  }
  /** True when at least `cadence` ms have elapsed since the last panel render. */
  due(now, cadence = STATS_CADENCE) {
    if (now - this.lastPanelAt < cadence) return false;
    this.lastPanelAt = now;
    return true;
  }
  /** Detached snapshot safe for external callers to mutate freely. */
  snapshot() {
    return {
      fps: this.fps(),
      between: this.between,
      work: this.work,
      stepMs: this.stepMs,
      drawMs: this.drawMs,
      passes: this.passes,
      draws: this.draws,
      instances: this.instances,
      triangles: this.triangles,
      lights: this.lights ? { ...this.lights } : null,
      memory: {
        textureBytes: this.memory.textureBytes,
        screenBytes: this.memory.screenBytes,
        bufferBytes: this.memory.bufferBytes,
        wasmBytes: this.memory.wasmBytes,
        waitingBytes: this.memory.waitingBytes,
        peakWaitingBytes: this.memory.peakWaitingBytes,
        heaviestModels: this.cachedHeavy.map((m) => ({ ...m })),
      },
    };
  }
}

/** Abbreviates long asset paths for narrow overlay display while snapshots keep full paths. */
function shortModelPath(p, max = 28) {
  if (typeof p !== 'string' || p.length <= max) return p;
  const tail = p.slice(-(max - 3));
  return `...${tail}`;
}

/** Formats a snapshot as plain text for `#orc-stats` (MB = 1,000,000 bytes). */
export function formatStatsText(s, level = 1) {
  const lv = LEVEL_NAMES[level] ?? 'medium', m = s.memory;
  const lines = [
    `${s.fps.toFixed(1)} FPS  frame ${s.between.toFixed(1)} ms  queue ${s.work.toFixed(1)} ms (${lv})`,
    `cpu: step ${s.stepMs.toFixed(2)} ms  draw ${s.drawMs.toFixed(2)} ms`,
    `draw: ${s.passes} passes  ${s.draws} draws  ${s.triangles} tris`,
  ];
  if (s.lights) lines.push(`lights: ${s.lights.selected}/${s.lights.total} (cap ${s.lights.cap}${s.lights.rejected ? `, ${s.lights.rejected} out` : ''})`);
  lines.push(`mem (MB): ${mb1(m.textureBytes)} tex  ${mb1(m.screenBytes)} screen  ${mb1(m.bufferBytes)} buf  ${mb1(m.wasmBytes)} wasm`);
  lines.push(`pending: ${mb1(m.waitingBytes)} MB  largest hand-over: ${mb1(m.peakWaitingBytes)} MB`);
  if (m.heaviestModels.length) {
    lines.push('est top models:');
    for (const x of m.heaviestModels.slice(0, 3)) lines.push(`  ${shortModelPath(x.path)} ${mb1(x.bytes)} MB`);
  }
  return lines.join('\n');
}

/** Creates the non-interactive `?stats` overlay element (never uses innerHTML). */
export function createStatsPanel(doc, beforeEl = null) {
  const el = doc.createElement('pre');
  el.id = 'orc-stats';
  el.setAttribute('aria-live', 'off');
  el.style.cssText = 'position:fixed;top:calc(10px + env(safe-area-inset-top,0px));right:calc(10px + env(safe-area-inset-right,0px));max-width:min(360px,calc(100vw - 20px));box-sizing:border-box;margin:0;padding:8px 10px;border-radius:6px;background:#07080ccc;color:#d6dce6;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;font-variant-numeric:tabular-nums;pointer-events:none;user-select:none;white-space:pre-wrap;overflow-wrap:anywhere;overflow:hidden;z-index:8';
  if (beforeEl) beforeEl.before(el);
  else doc.body.appendChild(el);
  return el;
}
