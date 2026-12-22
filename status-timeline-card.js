/*!
 * Status Timeline Card for Home Assistant
 * Daily on/off timelines for up to 3 entities (grouped bars), configurable
 * logical day (e.g. 04:00 -> 04:00), up to 10 days, total on-time and duty
 * cycle per bar, per-entity colors, OFF-state mapping and in-bar duration labels.
 * Range mode: one entity split into named states (numeric ranges and/or text
 * matches), each drawn in its own color, plus an "Outside range" state.
 *
 * Versioning: YYYY.MM for the first release of a month, YYYY.MM.S for later
 * releases in the same month (see CHANGELOG.md).
 *
 * Inspired by / derived from schedule-timeline-card by andregoncalvespires
 * https://github.com/andregoncalvespires/schedule-timeline-card
 */

const CARD_VERSION = "2026.12";
const CARD_TAG = "status-timeline-card";
const EDITOR_TAG = "status-timeline-card-editor";
const DAY_MS = 86400000;
const MAX_DAYS = 10;
const MAX_ENTITIES = 3;
const PALETTE = ["#2196f3", "#ff9800", "#4caf50"];
const DEFAULT_OFF_COLOR = "var(--secondary-background-color, rgba(127,127,127,.15))";
const DEFAULT_UNAV_COLOR = "var(--disabled-text-color, #9e9e9e)";
const UNAV_STATES = ["unavailable", "unknown", "none", ""];
const DEFAULT_ON_STATES = ["on", "open", "home", "playing", "heat", "cool", "heating", "cooling", "active", "detected", "true"];
const DUTY_BASES = ["elapsed", "window", "available"];
const RUNNING_INDICATORS = ["box", "badge", "none"];
const DISPLAY_MODES = ["on_off", "range"];
const MAX_EDITOR_STATES = 4;   // visual editor slots; YAML accepts any number of states
const RANGE_PALETTE = ["#2196f3", "#ff9800", "#4caf50", "#e91e63", "#9c27b0", "#00bcd4", "#795548", "#cddc39"];
const DEFAULT_OUTSIDE_COLOR = "var(--secondary-text-color, #727272)";

const DEFAULTS = {
  display_mode: "on_off",
  days: 7,
  include_today: true,
  day_start: "00:00",
  day_end: "00:00",
  partial_day: false,
  order: "newest_first",
  on_states: DEFAULT_ON_STATES,
  off_states: [],
  on_above: null,
  invert: false,
  show_total: true,
  total_format: "hm",
  running_indicator: "box",
  show_duty_cycle: true,
  duty_cycle_basis: "elapsed",
  duty_cycle_decimals: 0,
  show_summary: true,
  show_hours: true,
  show_now: true,
  show_unavailable: true,
  show_state: true,
  state_display: "mapped",
  show_value: true,
  show_on_duration: true,
  show_off_duration: false,
  show_block_values: true,
  block_value_min_ms: 0,
  hour_step: 0,
  row_height: 0,
  refresh_interval: 300,
  time_zone: "auto",
  off_color: "",
  unavailable_color: "",
  min_duration: 0,
  show_legend: true,
  outside_name: "",
  outside_color: "",
};

const I18N = {
  en: {
    total: "Total", avg: "avg/day", days: "days", loading: "Loading history…",
    error: "Error loading history", not_found: "Entity not found", on: "On", off: "Off",
    unavailable: "Unavailable", duty: "Duty cycle", threshold: "threshold", since: "since",
    on_short: "ON", running: "Running – total is increasing", outside: "Outside range",
    basis_elapsed: "of elapsed time", basis_window: "of full day", basis_available: "of available time",
  },
  es: {
    total: "Total", avg: "prom/día", days: "días", loading: "Cargando historial…",
    error: "Error al cargar el historial", not_found: "Entidad no encontrada", on: "Encendido",
    off: "Apagado", unavailable: "No disponible", duty: "Ciclo de trabajo", threshold: "umbral", since: "desde",
    on_short: "ON", running: "En marcha – el total está aumentando", outside: "Fuera de rango",
    basis_elapsed: "del tiempo transcurrido", basis_window: "del día completo", basis_available: "del tiempo disponible",
  },
  pt: {
    total: "Total", avg: "média/dia", days: "dias", loading: "A carregar histórico…",
    error: "Erro ao carregar histórico", not_found: "Entidade não encontrada", on: "Ligado",
    off: "Desligado", unavailable: "Indisponível", duty: "Ciclo de trabalho", threshold: "limiar", since: "desde",
    on_short: "ON", running: "Em funcionamento – o total está a aumentar", outside: "Fora do intervalo",
    basis_elapsed: "do tempo decorrido", basis_window: "do dia completo", basis_available: "do tempo disponível",
  },
};

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

const _dtfCache = {};
function _dtf(tz) {
  if (!_dtfCache[tz]) {
    _dtfCache[tz] = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  }
  return _dtfCache[tz];
}

function wallParts(epoch, tz) {
  const p = {};
  for (const { type, value } of _dtf(tz).formatToParts(new Date(epoch))) p[type] = value;
  return { y: +p.year, m: +p.month - 1, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}

function tzOffset(epoch, tz) {
  const w = wallParts(epoch, tz);
  return Date.UTC(w.y, w.m, w.d, w.h, w.mi, w.s) - Math.floor(epoch / 1000) * 1000;
}

function zonedToEpoch(y, m, d, minutes, tz) {
  const guess = Date.UTC(y, m, d, 0, minutes);
  const o1 = tzOffset(guess, tz);
  let t = guess - o1;
  const o2 = tzOffset(t, tz);
  if (o2 !== o1) t = guess - o2;
  return t;
}

function parseTime(v) {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Math.round(v * 60) % 1440;
  const m = String(v).trim().match(/^(\d{1,2})(?::(\d{1,2}))?(?::\d{1,2})?$/);
  if (!m) return NaN;
  const h = +m[1], mi = +(m[2] || 0);
  if (h > 24 || mi > 59) return NaN;
  return (h * 60 + mi) % 1440;
}

function fmtMin(min) {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/**
 * Validates the logical-day window. Returns { startMin, endMin, lenMin }.
 *  - day_end == day_start  -> full 24 h day
 *  - day_end <  day_start  -> ends on the following calendar day (< 24 h)
 *  - day_end >  day_start  -> only allowed with partial_day: true (same-day window);
 *    otherwise the day would overlap the next one and count records twice.
 */
function validateWindow(dayStart, dayEnd, partialDay) {
  const startMin = parseTime(dayStart);
  const endMin = parseTime(dayEnd);
  if (isNaN(startMin)) throw new Error(`Invalid day_start "${dayStart}". Use HH:MM (e.g. "04:00").`);
  if (isNaN(endMin)) throw new Error(`Invalid day_end "${dayEnd}". Use HH:MM (e.g. "04:00").`);
  if (endMin > startMin && !partialDay) {
    throw new Error(
      `day_end (${fmtMin(endMin)}) is later than day_start (${fmtMin(startMin)}): the day would overlap ` +
      `the next day's start by ${fmtMin(endMin - startMin)} h and duplicate records. ` +
      `Set day_end ≤ day_start (e.g. day_end: "${fmtMin(startMin)}"), ` +
      `or set partial_day: true to display only ${fmtMin(startMin)}–${fmtMin(endMin)} of each day.`);
  }
  let lenMin = endMin - startMin;
  if (lenMin <= 0) lenMin += 1440;
  return { startMin, endMin, lenMin };
}

function toList(v, fallback) {
  if (v === null || v === undefined) return fallback;
  if (typeof v === "string") v = v.split(",");
  if (!Array.isArray(v)) return fallback;
  return v.map((x) => String(x).trim().toLowerCase()).filter((x) => x.length);
}

function computeRows(now, tz, cfg) {
  const startMin = cfg._startMin, lenMin = cfg._lenMin;
  const w = wallParts(now, tz);
  let base = Date.UTC(w.y, w.m, w.d);
  if (w.h * 60 + w.mi < startMin) base -= DAY_MS;
  const rows = [];
  const offset = cfg.include_today ? 0 : 1;
  for (let i = 0; i < cfg.days; i++) {
    const k = i + offset;
    const dd = new Date(base - k * DAY_MS);
    const y = dd.getUTCFullYear(), m = dd.getUTCMonth(), d = dd.getUTCDate();
    const nx = new Date(base - (k - 1) * DAY_MS);
    const nextStart = zonedToEpoch(nx.getUTCFullYear(), nx.getUTCMonth(), nx.getUTCDate(), startMin, tz);
    rows.push({
      dateUtc: Date.UTC(y, m, d),
      start: zonedToEpoch(y, m, d, startMin, tz),
      // Safety net: a row never extends past the next day's start (no double counting, DST-safe)
      end: Math.min(zonedToEpoch(y, m, d, startMin + lenMin, tz), nextStart),
      current: k === 0,
    });
  }
  return { rows, startMin, lenMin };
}

function hasThreshold(ec) {
  const thr = ec.on_above;
  return thr !== null && thr !== undefined && thr !== "" && !isNaN(Number(thr));
}

/** True when the entity uses a numeric threshold AND the given state is numeric. */
function isNumericRule(state, ec) {
  if (!hasThreshold(ec)) return false;
  const s = String(state ?? "").trim().toLowerCase();
  if (ec._offStates.includes(s)) return false;
  return s !== "" && !isNaN(parseFloat(s)) && isFinite(Number(s));
}

/**
 * Classification order:
 *  1. state listed in off_states  -> "off"   (e.g. map "unavailable" to OFF)
 *  2. unavailable / unknown       -> "unav"
 *  3. on_above (numeric)          -> on/off
 *  4. on_states                   -> on/off
 *  invert swaps on/off (never unav).
 */
function classify(state, ec) {
  if (ec._states) return classifyRange(state, ec._states);
  const s = String(state ?? "").trim().toLowerCase();
  if (ec._offStates.includes(s)) return ec.invert ? "on" : "off";
  if (UNAV_STATES.includes(s)) return "unav";
  let on;
  if (hasThreshold(ec) && !isNaN(parseFloat(s))) on = parseFloat(s) > Number(ec.on_above);
  else on = ec._onStates.includes(s);
  if (ec.invert) on = !on;
  return on ? "on" : "off";
}

/** True when the raw state was re-interpreted by the mapping (so raw text would be misleading). */
function isRemapped(state, ec) {
  const s = String(state ?? "").trim().toLowerCase();
  return ec._offStates.includes(s) || !!ec.invert;
}

/** Merges consecutive records with the same class into intervals [{a, b, c}]. */
function buildIntervals(changes, now, ec) {
  const out = [];
  for (let i = 0; i < changes.length; i++) {
    const a = changes[i].t;
    const b = i + 1 < changes.length ? changes[i + 1].t : now;
    if (b <= a) continue;
    const c = classify(changes[i].s, ec);
    const last = out[out.length - 1];
    if (last && last.c === c && last.b === a) last.b = b;
    else out.push({ a, b, c });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Range mode                                                          */
/* ------------------------------------------------------------------ */
function _numOpt(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}
/** Human-readable range, e.g. "≥ 5 and < 150", "> 150", "= 0". */
function rangeText(r) {
  if (!r) return "";
  if (r.lo === r.hi) return `= ${r.lo}`;
  const p = [];
  if (r.lo !== -Infinity) p.push(`${r.loInc ? "≥" : ">"} ${r.lo}`);
  if (r.hi !== Infinity) p.push(`${r.hiInc ? "≤" : "<"} ${r.hi}`);
  return p.join(" and ") || "any value";
}
function inRange(v, r) {
  return (v > r.lo || (r.loInc && v === r.lo)) && (v < r.hi || (r.hiInc && v === r.hi));
}
/** True when two ranges share at least one value (a shared inclusive boundary counts). */
function rangesOverlap(a, b) {
  let lo, loInc, hi, hiInc;
  if (a.lo > b.lo) { lo = a.lo; loInc = a.loInc; } else if (b.lo > a.lo) { lo = b.lo; loInc = b.loInc; }
  else { lo = a.lo; loInc = a.loInc && b.loInc; }
  if (a.hi < b.hi) { hi = a.hi; hiInc = a.hiInc; } else if (b.hi < a.hi) { hi = b.hi; hiInc = b.hiInc; }
  else { hi = a.hi; hiInc = a.hiInc && b.hiInc; }
  if (lo < hi) return true;
  return lo === hi && loInc && hiInc && Number.isFinite(lo);
}
/**
 * Normalizes `states:` (range mode). Each state: name, color, and a numeric range
 * (gt | gte and/or lt | lte) and/or a `match` list of text states. Throws on invalid input.
 */
function normalizeStates(list) {
  if (list === null || list === undefined) return [];
  if (!Array.isArray(list)) throw new Error("states must be a list (see README → Range mode).");
  return list.map((raw, i) => {
    const s = raw && typeof raw === "object" ? raw : {};
    const name = String(s.name ?? "").trim() || `State ${i + 1}`;
    const label = `State ${i + 1} ("${name}")`;
    const v = { gt: _numOpt(s.gt), gte: _numOpt(s.gte), lt: _numOpt(s.lt), lte: _numOpt(s.lte) };
    for (const [k, x] of Object.entries(v)) if (Number.isNaN(x)) throw new Error(`${label}: ${k} must be a number.`);
    if (v.gt !== null && v.gte !== null) throw new Error(`${label}: use either gt (>) or gte (≥), not both.`);
    if (v.lt !== null && v.lte !== null) throw new Error(`${label}: use either lt (<) or lte (≤), not both.`);
    const match = toList(s.match, []);
    const hasRange = Object.values(v).some((x) => x !== null);
    if (!hasRange && !match.length)
      throw new Error(`${label}: define a numeric range (gt/gte and/or lt/lte) or a match list.`);
    let range = null;
    if (hasRange) {
      range = { lo: v.gt ?? v.gte ?? -Infinity, loInc: v.gte !== null, hi: v.lt ?? v.lte ?? Infinity, hiInc: v.lte !== null };
      if (range.lo > range.hi || (range.lo === range.hi && !(range.loInc && range.hiInc)))
        throw new Error(`${label}: the range is empty (${rangeText(range)}).`);
    }
    return { name, color: colorOr(s.color, RANGE_PALETTE[i % RANGE_PALETTE.length], `${label} color`), range, match };
  });
}
/** Throws when two numeric ranges overlap or the same text is matched by two states. */
function validateStates(states) {
  for (let i = 0; i < states.length; i++) {
    for (let j = i + 1; j < states.length; j++) {
      const a = states[i], b = states[j];
      if (a.range && b.range && rangesOverlap(a.range, b.range))
        throw new Error(`States "${a.name}" (${rangeText(a.range)}) and "${b.name}" (${rangeText(b.range)}) overlap. ` +
          "Ranges must not share any value: use > / ≥ and < / ≤ so a boundary belongs to only one state.");
      const dup = a.match.find((m) => b.match.includes(m));
      if (dup !== undefined) throw new Error(`Text state "${dup}" is matched by both "${a.name}" and "${b.name}".`);
    }
  }
}
/**
 * Range-mode classification -> "s<index>", "out" (outside range) or "unav".
 *  1. text listed in a state's match list   (can also map e.g. "unavailable")
 *  2. numeric value inside a state's range  (otherwise "out")
 *  3. unavailable / unknown                 -> "unav"
 *  4. any other text                        -> "out"
 */
function classifyRange(state, states) {
  const s = String(state ?? "").trim().toLowerCase();
  for (let i = 0; i < states.length; i++) if (states[i].match.includes(s)) return `s${i}`;
  if (s !== "" && Number.isFinite(Number(s))) {
    const v = Number(s);
    for (let i = 0; i < states.length; i++) if (states[i].range && inRange(v, states[i].range)) return `s${i}`;
    return "out";
  }
  if (UNAV_STATES.includes(s)) return "unav";
  return "out";
}
/**
 * min_duration smoothing: a segment shorter than minMs is absorbed into the previous
 * segment (or into the next one when there is no usable previous segment).
 * Unavailable segments are never absorbed and never absorb others. The last
 * (still running) segment is kept, so the bar always matches the current state.
 */
function smoothIntervals(intervals, minMs) {
  if (!(minMs > 0) || intervals.length < 2) return intervals;
  const out = [];
  let pending = false;   // last pushed segment is short and waiting to take the next class
  intervals.forEach((it, i) => {
    const last = out[out.length - 1];
    const contiguous = last && last.b === it.a;
    const short = it.c !== "unav" && i < intervals.length - 1 && it.b - it.a < minMs;
    if (contiguous && pending && it.c !== "unav") { last.c = it.c; last.b = it.b; pending = false; return; }
    pending = false;
    if (contiguous && (last.c === it.c || (short && last.c !== "unav"))) { last.b = it.b; return; }
    out.push({ ...it });
    if (short) pending = true;
  });
  // merge neighbours that ended up with the same class
  const merged = [];
  for (const it of out) {
    const last = merged[merged.length - 1];
    if (last && last.c === it.c && last.b === it.a) last.b = it.b; else merged.push(it);
  }
  return merged;
}

/**
 * Start of the current ON/OFF period, based on the classified intervals (not on
 * last_changed, which changes on every value update of a numeric sensor).
 * Returns { since, partial } or null. `partial` = the period started before the
 * loaded history, so the real duration is at least the computed one.
 */
function currentPeriod(intervals, cls, historyFrom) {
  const last = intervals[intervals.length - 1];
  if (!last || last.c !== cls) return null;
  return { since: last.a, partial: Number.isFinite(historyFrom) && last.a <= historyFrom + 1000 };
}

/** Clips intervals to a window. Returns blocks, on-time and unavailable-time (ms). */
function clipToWindow(intervals, start, end, now) {
  const limit = Math.min(end, now);
  const blocks = [];
  const ms = {};
  let onMs = 0, unavMs = 0;
  if (limit <= start) return { blocks, onMs, unavMs, ms };
  let covered = 0;
  for (const it of intervals) {
    if (it.b <= start || it.a >= limit) continue;
    const a = Math.max(it.a, start), b = Math.min(it.b, limit);
    blocks.push({ a, b, c: it.c });
    covered += b - a;
    ms[it.c] = (ms[it.c] || 0) + (b - a);
    if (it.c === "on") onMs += b - a;
    else if (it.c === "unav") unavMs += b - a;
  }
  // Time with no recorded history at all (before the first record) counts as unavailable
  unavMs += Math.max(0, (limit - start) - covered);
  return { blocks, onMs, unavMs, ms };
}

/**
 * Duty cycle = on-time / considered time.
 *  elapsed   : time of the day elapsed so far (full window for past days)   [default]
 *  window    : full day window, also for the current day (grows during the day)
 *  available : elapsed time minus unavailable / unrecorded time
 * Returns null when the considered time is 0.
 */
function dutyCycle(onMs, elapsedMs, spanMs, unavMs, basis) {
  const base = basis === "window" ? spanMs : basis === "available" ? elapsedMs - unavMs : elapsedMs;
  return base > 0 ? { pct: (onMs / base) * 100, base } : null;
}

function formatPct(pct, decimals) {
  const d = Math.min(2, Math.max(0, parseInt(decimals, 10) || 0));
  return `${Math.min(100, Math.max(0, pct)).toFixed(d)}%`;
}

function formatDuration(ms, fmt) {
  if (fmt === "decimal") return (ms / 3600000).toFixed(2) + " h";
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60), m = totalMin % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

/** Elapsed time for the state badge: "<1m", "45m", "2h 05m", "3d 4h". */
function formatElapsed(ms) {
  const totalMin = Math.floor(Math.max(0, ms) / 60000);
  if (totalMin < 1) return "<1m";
  const d = Math.floor(totalMin / 1440), h = Math.floor((totalMin % 1440) / 60), m = totalMin % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m`;
}

/* ------------------------------------------------------------------ */
/* Color sanitizing                                                    */
/* ------------------------------------------------------------------ */

// Characters that could end a CSS declaration/rule, an HTML attribute or a tag.
const COLOR_FORBIDDEN = /[<>"'`;{}\\\n\r\t@]/;
// Allow-list used when CSS.supports() is not available (e.g. tests / very old browsers).
const COLOR_PATTERN = new RegExp(
  "^(?:" +
    "#[0-9a-f]{3,8}" +
    "|[a-z]{3,30}" +
    "|(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\\([0-9a-z.,%\\s/+-]{1,80}\\)" +
    "|var\\(--[a-z0-9_-]{1,64}(?:\\s*,\\s*[#0-9a-z.,%\\s/()+-]{1,80})?\\)" +
  ")$", "i");

/**
 * Returns a safe CSS color, or null if the value is not a valid color.
 * Accepts [r, g, b] arrays (clamped integers) and CSS color strings.
 * Strings are rejected if they contain any character that could escape a CSS value,
 * and must then be a valid CSS color (CSS.supports) or match the allow-list.
 */
function sanitizeColor(v) {
  if (Array.isArray(v)) {
    if (v.length < 3) return null;
    const n = v.slice(0, 3).map((x) => Math.round(Number(x)));
    if (n.some((x) => !Number.isFinite(x))) return null;
    const [r, g, b] = n.map((x) => Math.min(255, Math.max(0, x)));
    return `rgb(${r},${g},${b})`;
  }
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > 120 || COLOR_FORBIDDEN.test(s)) return null;
  const css = typeof CSS !== "undefined" && typeof CSS.supports === "function" ? CSS : null;
  if (css ? !css.supports("color", s) : !COLOR_PATTERN.test(s)) return null;
  return s;
}

/** Sanitized color, or the fallback (with a console warning) when the value is invalid. */
function colorOr(v, fallback, label) {
  if (v === undefined || v === null || v === "") return fallback;
  const safe = sanitizeColor(v);
  if (safe === null) {
    console.warn(`${CARD_TAG}: ignoring invalid color for ${label}: ${JSON.stringify(v)}`);
    return fallback;
  }
  return safe;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/** Normalizes `entity` / `entities` into a list of per-entity configs (max 3). */
function normalizeEntities(c) {
  let list = [];
  if (Array.isArray(c.entities)) list = c.entities;
  else if (c.entity) list = [c.entity];
  list = list
    .map((e) => (typeof e === "string" ? { entity: e } : { ...(e || {}) }))
    .filter((e) => e.entity)
    .slice(0, MAX_ENTITIES);
  return list.map((e, i) => {
    const fallback = i === 0 && c.on_color ? colorOr(c.on_color, PALETTE[0], "on_color") : PALETTE[i];
    return {
      ...e,
      color: colorOr(e.color, fallback, `${e.entity} color`),
      invert: e.invert ?? c.invert,
      on_above: e.on_above ?? c.on_above,
      show_value: e.show_value ?? c.show_value,
      show_on_duration: (e.show_on_duration ?? c.show_on_duration) !== false,
      show_off_duration: (e.show_off_duration ?? c.show_off_duration) === true,
      _onStates: toList(e.on_states ?? c.on_states, DEFAULT_ON_STATES),
      _offStates: toList(e.off_states ?? c.off_states, []),
    };
  });
}

/** Returns a list of invalid color options (used by the visual editor). */
function invalidColors(cfg) {
  const bad = [];
  const check = (v, label) => { if (v !== undefined && v !== null && v !== "" && sanitizeColor(v) === null) bad.push(label); };
  check(cfg.on_color, "on_color");
  check(cfg.off_color, "off_color");
  check(cfg.unavailable_color, "unavailable_color");
  check(cfg.outside_color, "outside_color");
  if (Array.isArray(cfg.states))
    cfg.states.forEach((s, i) => { if (s && typeof s === "object") check(s.color, `State ${i + 1} color`); });
  const raw = Array.isArray(cfg.entities) ? cfg.entities : [];
  raw.forEach((e, i) => { if (e && typeof e === "object") check(e.color, `Entity ${i + 1} color`); });
  return bad;
}

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */

class StatusTimelineCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._history = null;
    this._fetching = false;
    this._lastFetch = 0;
    this._fetchedFrom = Infinity;
    this._error = null;
    this._lastStates = [];
  }

  static getConfigElement() { return document.createElement(EDITOR_TAG); }

  static getStubConfig(hass) {
    const ids = Object.keys(hass?.states || {});
    const entity = ids.find((e) => e.startsWith("binary_sensor.")) ||
      ids.find((e) => e.startsWith("switch.")) || ids.find((e) => e.startsWith("light.")) || "";
    return { entities: [{ entity }], days: 7, day_start: "00:00", day_end: "00:00", show_total: true };
  }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    const c = { ...DEFAULTS, ...config };
    c._entities = normalizeEntities(c);
    if (!c._entities.length) throw new Error("Please define at least one entity (entity or entities)");
    if (Array.isArray(config.entities) && config.entities.length > MAX_ENTITIES)
      console.warn(`${CARD_TAG}: only the first ${MAX_ENTITIES} entities are shown`);
    c.days = Math.min(MAX_DAYS, Math.max(1, parseInt(c.days, 10) || DEFAULTS.days));
    const win = validateWindow(c.day_start, c.day_end, c.partial_day);
    c._startMin = win.startMin; c._endMin = win.endMin; c._lenMin = win.lenMin;
    if (!DUTY_BASES.includes(c.duty_cycle_basis))
      throw new Error(`Invalid duty_cycle_basis "${c.duty_cycle_basis}". Use one of: ${DUTY_BASES.join(", ")}.`);
    if (!RUNNING_INDICATORS.includes(c.running_indicator))
      throw new Error(`Invalid running_indicator "${c.running_indicator}". Use one of: ${RUNNING_INDICATORS.join(", ")}.`);
    c.duty_cycle_decimals = Math.min(2, Math.max(0, parseInt(c.duty_cycle_decimals, 10) || 0));
    c.refresh_interval = Math.max(30, Number(c.refresh_interval) || DEFAULTS.refresh_interval);
    const autoH = c._entities.length === 1 ? 18 : 14;
    c.row_height = Math.min(48, Math.max(8, Number(c.row_height) || autoH));
    c._offColor = colorOr(c.off_color, DEFAULT_OFF_COLOR, "off_color");
    c._unavColor = colorOr(c.unavailable_color, DEFAULT_UNAV_COLOR, "unavailable_color");
    if (!DISPLAY_MODES.includes(c.display_mode))
      throw new Error(`Invalid display_mode "${c.display_mode}". Use one of: ${DISPLAY_MODES.join(", ")}.`);
    c._minDurMs = Math.max(0, Number(c.min_duration) || 0) * 1000;
    c._outsideColor = colorOr(c.outside_color, DEFAULT_OUTSIDE_COLOR, "outside_color");
    c._range = c.display_mode === "range";
    c._states = null;
    if (c._range) {
      if (c._entities.length > 1)
        throw new Error("display_mode: range supports a single entity. Remove the other entities or use display_mode: on_off.");
      c._states = normalizeStates(c.states);
      if (!c._states.length) throw new Error("display_mode: range needs at least one entry in states.");
      validateStates(c._states);
      for (const e of c._entities) { e._states = c._states; e.on_above = null; e.invert = false; }
    }

    const ids = c._entities.map((e) => e.entity).join("|");
    if (!this._config || this._ids !== ids) { this._history = null; this._fetchedFrom = Infinity; }
    this._ids = ids;
    this._config = c;
    this._lastFetch = 0;
    this._render();
    this._maybeFetch();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (!this._config) return;
    const states = this._config._entities.map((e) => hass.states[e.entity]);
    if (first || states.some((s, i) => s !== this._lastStates[i])) {
      this._lastStates = states;
      this._render();
    }
    this._maybeFetch();
  }

  connectedCallback() {
    clearInterval(this._timer);
    // Re-render every minute: keeps "now", running totals and on/off durations current.
    this._timer = setInterval(() => { this._render(); this._maybeFetch(); }, 60000);
    if (!this._ro && window.ResizeObserver) {
      this._ro = new ResizeObserver(() => this._fitLabels());
      this._ro.observe(this);
    }
    this._maybeFetch();
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
  }

  getCardSize() {
    const n = this._config?._entities?.length || 1;
    return 2 + Math.ceil((this._config?.days || 7) * (0.4 + 0.3 * n));
  }

  getGridOptions() { return { columns: 12, min_columns: 6 }; }

  _tz() {
    const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const server = this._hass?.config?.time_zone || browser;
    const mode = this._config?.time_zone || "auto";
    if (mode === "server") return server;
    if (mode === "local") return browser;
    return this._hass?.locale?.time_zone === "local" ? browser : server;
  }

  _t(key) {
    const lang = (this._hass?.locale?.language || this._hass?.language || "en").slice(0, 2);
    return (I18N[lang] || I18N.en)[key] ?? I18N.en[key];
  }

  _statusText(cls) { return this._t(cls === "unav" ? "unavailable" : cls); }
  /** Range mode: index into states (states.length = Outside range) or null (unavailable / on-off). */
  _stateIdx(cls) {
    const st = this._config._states;
    if (!st) return null;
    if (cls === "out") return st.length;
    const m = /^s(\d+)$/.exec(cls);
    return m ? Number(m[1]) : null;
  }
  _stateColor(idx) {
    const st = this._config._states;
    if (!st) return null;
    return idx < st.length ? st[idx]?.color : this._config._outsideColor;
  }
  _outsideName() { return String(this._config.outside_name || "").trim() || this._t("outside"); }
  /** Display text for any class: on / off / unav / s<n> / out. */
  _clsText(cls) {
    const idx = this._stateIdx(cls);
    if (idx === null) return this._statusText(cls);
    return idx < this._config._states.length ? this._config._states[idx].name : this._outsideName();
  }

  /** Formatted current value with unit and the entity's display precision (e.g. "152.3 W"). */
  _valueText(st) {
    const hass = this._hass;
    if (hass.formatEntityState) return hass.formatEntityState(st);
    const unit = st.attributes?.unit_of_measurement;
    return unit ? `${st.state} ${unit}` : st.state;
  }

  /** Threshold formatted with the entity unit (e.g. "10 W"). */
  _thresholdText(e) {
    const unit = e.st.attributes?.unit_of_measurement;
    return `${Number(e.ec.on_above)}${unit ? ` ${unit}` : ""}`;
  }

  /** Text for the current-state badge, honoring the configured mapping. */
  _stateText(e) {
    const raw = this._valueText(e.st);
    const mode = this._config.state_display;
    if (mode === "raw") return raw;
    if (mode === "mapped_only") return this._statusText(e.cur);
    return isRemapped(e.st.state, e.ec) ? this._statusText(e.cur) : raw;
  }

  /** "On for" / "Off for" duration of the current period, if enabled for this entity and state. */
  _periodInfo(e, now, tz) {
    const wanted = this._config._range ? (e.cur !== "unav" && e.ec.show_on_duration)
      : (e.cur === "on" && e.ec.show_on_duration) || (e.cur === "off" && e.ec.show_off_duration);
    if (!wanted || !this._history) return null;
    const p = currentPeriod(e.intervals, e.cur, this._fetchedFrom);
    if (!p) return null;
    const dur = `${p.partial ? "≥ " : ""}${formatElapsed(now - p.since)}`;
    const w = wallParts(now, tz);
    const sinceTxt = `${this._t("since")} ${this._fmtTime(p.since, tz, Date.UTC(w.y, w.m, w.d))}`;
    return { dur, sinceTxt: p.partial ? `${this._t("since")} ≤ ${this._fmtTime(p.since, tz, -1)}` : sinceTxt };
  }

  _maybeFetch() {
    if (!this._hass || !this._config || this._fetching || !this.isConnected) return;
    const now = Date.now();
    const { rows } = computeRows(now, this._tz(), this._config);
    const from = Math.min(...rows.map((r) => r.start));
    const fresh = now - this._lastFetch < this._config.refresh_interval * 1000;
    if (this._history && fresh && from >= this._fetchedFrom) return;
    this._fetch(from);
  }

  async _fetch(from) {
    const ids = this._config._entities.map((e) => e.entity);
    this._fetching = true;
    try {
      const res = await this._hass.callWS({
        type: "history/history_during_period",
        start_time: new Date(from).toISOString(),
        end_time: new Date().toISOString(),
        entity_ids: ids,
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
      });
      const hist = {};
      for (const id of ids) {
        hist[id] = ((res && res[id]) || []).map((it) => ({
          s: String(it.s ?? it.state),
          t: it.lc != null ? it.lc * 1000 : it.lu != null ? it.lu * 1000
            : Date.parse(it.last_changed || it.last_updated),
        })).filter((x) => !isNaN(x.t)).sort((a, b) => a.t - b.t);
      }
      this._history = hist;
      this._fetchedFrom = from;
      this._error = null;
    } catch (e) {
      this._error = e?.message || String(e);
      console.warn(`${CARD_TAG}:`, e);
    } finally {
      this._fetching = false;
      this._lastFetch = Date.now();
      this._render();
    }
  }

  _changes(id) {
    const h = ((this._history && this._history[id]) || []).slice();
    const st = this._hass?.states[id];
    if (st) {
      const t = Date.parse(st.last_changed);
      const last = h[h.length - 1];
      if (!last || t > last.t) h.push({ s: st.state, t });
      else if (last.s !== st.state) h.push({ s: st.state, t: last.t + 1 });
    }
    return h;
  }

  _fmtTime(epoch, tz, refDateUtc) {
    const w = wallParts(epoch, tz);
    const hm = `${String(w.h).padStart(2, "0")}:${String(w.mi).padStart(2, "0")}`;
    return Date.UTC(w.y, w.m, w.d) === refDateUtc
      ? hm : `${String(w.d).padStart(2, "0")}/${String(w.m + 1).padStart(2, "0")} ${hm}`;
  }

  /** Hides in-bar labels that do not fit inside their block. */
  _fitLabels() {
    const root = this.shadowRoot;
    if (!root || !root.querySelectorAll) return;
    for (const v of root.querySelectorAll(".blk .v")) {
      const blk = v.parentElement;
      v.style.visibility = "hidden";
      const fits = blk.clientWidth > 0 && v.scrollWidth + 4 <= blk.clientWidth;
      v.style.visibility = fits ? "visible" : "hidden";
    }
  }

  /**
   * Builds one current-state chip. Numeric threshold entities show "value | status".
   * Optional "· 2h 15m" duration of the current on/off period inside the status badge.
   * The entity color is NOT written into the HTML: elements carry data-e="<index>"
   * and the color is applied afterwards with style.setProperty() (see _applyStyles).
   */
  _chipHtml(e, i, now, tz) {
    if (!e.st) return `<div class="chip missing" data-e="${i}"><span class="dot"></span>${esc(this._t("not_found"))}: ${esc(e.ec.entity)}</div>`;
    const icon = e.ec.icon || e.st.attributes.icon || "";
    if (this._config._range) return this._rangeChipHtml(e, i, now, tz, icon);
    const numeric = isNumericRule(e.st.state, e.ec);
    let valueHtml = "", badge, tip;
    if (numeric) {
      const val = this._valueText(e.st);
      const cmp = parseFloat(e.st.state) > Number(e.ec.on_above) ? ">" : "≤";
      badge = this._statusText(e.cur);
      tip = `${e.ec.entity} · ${val} ${cmp} ${this._thresholdText(e)} (${this._t("threshold")})${e.ec.invert ? " · invert" : ""} → ${badge}`;
      if (e.ec.show_value !== false) valueHtml = `<span class="val">${esc(val)}</span>`;
    } else {
      badge = this._stateText(e);
      tip = `${e.ec.entity} · ${e.st.state}`;
    }
    const per = this._periodInfo(e, now, tz);
    if (per) tip += ` · ${this._statusText(e.cur)} ${per.sinceTxt} (${per.dur})`;
    const durHtml = per ? `<span class="dur">${esc(per.dur)}</span>` : "";
    return `<div class="chip ${e.cur}" data-i="${i}" data-e="${i}" title="${esc(tip)}">
        <span class="ico">${icon ? `<ha-icon icon="${esc(icon)}"></ha-icon>` : `<ha-state-icon data-i="${i}"></ha-state-icon>`}</span>
        <span class="nm">${esc(e.name)}</span>
        ${valueHtml}<span class="badge">${esc(badge)}${durHtml}</span>
      </div>`;
  }

  /** Range-mode chip: "value | <state name> · 2h 15m", badge in the state color. */
  _rangeChipHtml(e, i, now, tz, icon) {
    const idx = this._stateIdx(e.cur);
    const val = this._valueText(e.st);
    const raw = String(e.st.state ?? "").trim();
    const numeric = raw !== "" && Number.isFinite(Number(raw));
    const badge = this._clsText(e.cur);
    let tip = `${e.ec.entity} · ${val} → ${badge}`;
    const per = this._periodInfo(e, now, tz);
    if (per) tip += ` · ${per.sinceTxt} (${per.dur})`;
    const valueHtml = numeric && e.ec.show_value !== false ? `<span class="val">${esc(val)}</span>` : "";
    const durHtml = per ? `<span class="dur">${esc(per.dur)}</span>` : "";
    const badgeAttr = idx === null ? "" : ` data-s="${idx}"`;
    return `<div class="chip ${idx === null ? "unav" : "rng"}" data-i="${i}" data-e="${i}" title="${esc(tip)}">
        <span class="ico">${icon ? `<ha-icon icon="${esc(icon)}"></ha-icon>` : `<ha-state-icon data-i="${i}"></ha-state-icon>`}</span>
        <span class="nm">${esc(e.name)}</span>
        ${valueHtml}<span class="badge${idx === null ? "" : " st"}"${badgeAttr}>${esc(badge)}${durHtml}</span>
      </div>`;
  }
  /** Applies colors and numeric layout values through the CSSOM (never via HTML strings). */
  _applyStyles(root, ents) {
    const card = root.querySelector("ha-card");
    if (card && card.style) {
      card.style.setProperty("--stc-off", this._config._offColor);
      card.style.setProperty("--stc-un", this._config._unavColor);
      card.style.setProperty("--stc-h", `${Number(this._config.row_height)}px`);
    }
    for (const el of root.querySelectorAll("[data-e]")) {
      const e = ents[Number(el.dataset.e)];
      if (e && el.style) el.style.setProperty("--c", e.ec.color);
    }
    // Range-mode state colors (after data-e, so a block inherits/overrides its track color).
    for (const el of root.querySelectorAll("[data-s]")) {
      const col = this._stateColor(Number(el.dataset.s));
      if (col && el.style) el.style.setProperty("--c", col);
    }
    for (const el of root.querySelectorAll("[data-p]")) {
      const p = Number(el.dataset.p);
      if (Number.isFinite(p) && el.style) el.style.setProperty("--p", `${Math.min(100, Math.max(0, p))}%`);
    }
    for (const el of root.querySelectorAll("[data-r]")) {
      const r = Number(el.dataset.r);
      if (Number.isInteger(r) && el.style) el.style.gridRow = String(r);
    }
  }

  _render() {
    if (!this._config) return;
    const c = this._config;
    const root = this.shadowRoot;
    const hass = this._hass;
    if (!hass) { root.innerHTML = ""; return; }

    const ents = c._entities.map((ec) => ({ ec, st: hass.states[ec.entity] }));
    const tz = this._tz();
    const now = Date.now();
    const { rows, startMin, lenMin } = computeRows(now, tz, c);
    if (c.order === "oldest_first") rows.reverse();
    const lang = hass.locale?.language || hass.language || "en";
    const dateFmt = new Intl.DateTimeFormat(lang, { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
    const multi = ents.length > 1;
    const basisTxt = this._t(`basis_${c.duty_cycle_basis}`);
    const range = c._range;
    const showTotal = c.show_total && !range;        // range mode: no total / duty cycle columns
    const showDuty = c.show_duty_cycle && !range;
    // Range-mode classes in display order: states, outside range, unavailable
    const rangeKeys = range ? [...c._states.map((_, k) => `s${k}`), "out", "unav"] : [];
    const breakdown = (ms) => rangeKeys.filter((k) => ms[k] > 0)
      .map((k) => `${this._clsText(k)} ${formatDuration(ms[k], c.total_format)}`).join(" · ");

    for (const e of ents) {
      e.name = e.ec.name || e.st?.attributes?.friendly_name || e.ec.entity;
      e.intervals = this._history && e.st
        ? smoothIntervals(buildIntervals(this._changes(e.ec.entity), now, e.ec), c._minDurMs) : [];
      e.cur = e.st ? classify(e.st.state, e.ec) : "unav";
      e.totalOn = 0; e.totalBase = 0; e.days = 0; e.totalMs = {};
    }

    // Hour axis (all values below are numbers computed by the card)
    const hours = lenMin / 60;
    const step = Number(c.hour_step) > 0 ? Number(c.hour_step)
      : hours <= 6 ? 1 : hours <= 12 ? 2 : hours <= 18 ? 3 : 4;
    const ticks = [];
    const first = (60 - (startMin % 60)) % 60;
    for (let off = first; off <= lenMin; off += 60) {
      const idx = Math.round((off - first) / 60);
      if (idx % step === 0) ticks.push({ pct: (off / lenMin) * 100, label: String(((startMin + off) / 60) % 24).padStart(2, "0") });
    }
    const gridHtml = ticks.map((t) => `<div class="gl" style="left:${t.pct.toFixed(3)}%"></div>`).join("");

    const headerHtml = c.show_state ? `<div class="states">${ents.map((e, i) => this._chipHtml(e, i, now, tz)).join("")}</div>` : "";
    const titleHtml = c.title || (!multi && !c.show_state) ? `<div class="title">${esc(c.title || ents[0].name)}</div>` : "";

    // Day groups
    const daysHtml = rows.map((r) => {
      const span = r.end - r.start;
      const elapsed = Math.max(0, Math.min(r.end, now) - r.start);
      const live = now >= r.start && now < r.end;
      let futureHtml = "", nowHtml = "";
      if (now < r.end) {
        const p = Math.max(0, ((now - r.start) / span) * 100);
        futureHtml = `<div class="future" style="left:${p.toFixed(3)}%"></div>`;
        if (c.show_now && now >= r.start) nowHtml = `<div class="now" style="left:${p.toFixed(3)}%"></div>`;
      }

      const bars = ents.map((e, i) => {
        const { blocks, onMs, unavMs, ms } = clipToWindow(e.intervals, r.start, r.end, now);
        const dc = dutyCycle(onMs, elapsed, span, unavMs, c.duty_cycle_basis);
        if (elapsed > 0 && e.st) {
          e.totalOn += onMs; e.days++;
          if (dc) e.totalBase += dc.base;
          for (const [k, v] of Object.entries(ms)) e.totalMs[k] = (e.totalMs[k] || 0) + v;
        }
        const blocksHtml = blocks
          .filter((b) => (range ? b.c !== "unav" : b.c === "on") || (b.c === "unav" && c.show_unavailable))
          .map((b) => {
            const left = ((b.a - r.start) / span) * 100;
            const width = ((b.b - b.a) / span) * 100;
            const dur = formatDuration(b.b - b.a, "hm");
            const tip = `${e.name} · ${this._clsText(b.c)}: ${this._fmtTime(b.a, tz, r.dateUtc)} → ${this._fmtTime(b.b, tz, r.dateUtc)} (${dur})`;
            const filled = b.c !== "unav";
            const showV = c.show_block_values && filled && (b.b - b.a) >= Number(c.block_value_min_ms || 0);
            const sIdx = range ? this._stateIdx(b.c) : null;
            const cls = sIdx !== null ? "st" : b.c === "on" ? "on" : "unav";
            const sAttr = sIdx !== null ? ` data-s="${sIdx}"` : "";
            return `<div class="blk ${cls}"${sAttr} style="left:${left.toFixed(3)}%;width:${Math.max(width, 0.15).toFixed(3)}%" title="${esc(tip)}">${showV ? `<span class="v">${esc(dur)}</span>` : ""}</div>`;
          }).join("");

        const dcTxt = dc && elapsed > 0 ? formatPct(dc.pct, c.duty_cycle_decimals) : "–";
        const dcTip = dc ? `${e.name} · ${this._t("duty")}: ${formatDuration(onMs, "hm")} / ${formatDuration(dc.base, "hm")} ${basisTxt}` : "";
        const row = i + 1;

        // Running indicator: current period + entity currently ON -> total is increasing.
        const running = live && e.cur === "on" && !!this._history && c.running_indicator !== "none";
        const totalTxt = elapsed > 0 ? esc(formatDuration(onMs, c.total_format)) : "–";
        let totalInner = totalTxt, totalCls = "total";
        if (running && c.running_indicator === "box") { totalInner = `<span class="run-box">${totalTxt}</span>`; totalCls += " running"; }
        if (running && c.running_indicator === "badge") { totalInner = `<span class="run-badge">${esc(this._t("on_short"))}</span>${totalTxt}`; totalCls += " running"; }
        const totalTip = running ? `${this._t("running")}${dcTip ? ` · ${dcTip}` : ""}` : dcTip;
        const totalHtml = showTotal
          ? `<div class="${totalCls}" data-r="${row}" data-e="${i}" title="${esc(totalTip)}">${totalInner}</div>` : "";

        const pVal = dc ? Math.min(100, dc.pct).toFixed(1) : "0";
        const dutyHtml = showDuty
          ? `<div class="duty" data-r="${row}" data-e="${i}" data-p="${pVal}" title="${esc(dcTip)}">${esc(dcTxt)}</div>` : "";
        const trackTip = range && elapsed > 0 ? ` title="${esc(`${e.name} · ${breakdown(ms)}`)}"` : "";
        return `<div class="track" data-r="${row}" data-e="${i}"${trackTip}>${gridHtml}${blocksHtml}${futureHtml}${nowHtml}</div>${totalHtml}${dutyHtml}`;
      }).join("");

      return `<div class="day${r.current ? " current" : ""}" style="--n:${ents.length}">
          <div class="label">${esc(dateFmt.format(new Date(r.dateUtc)))}</div>${bars}
        </div>`;
    }).join("");

    const axisHtml = c.show_hours ? `<div class="axis"><div></div><div class="ticks">${
      ticks.map((t) => `<span style="left:${t.pct.toFixed(3)}%">${t.label}</span>`).join("")
    }</div>${showTotal ? "<div></div>" : ""}${showDuty ? "<div></div>" : ""}</div>` : "";

    let status = "";
    if (!this._history && !this._error) status = `<div class="status">${esc(this._t("loading"))}</div>`;
    if (this._error) status = `<div class="status err">${esc(this._t("error"))}: ${esc(this._error)}</div>`;

    const legendHtml = range && c.show_legend ? `<div class="legend">${[...c._states.map((_, k) => k), c._states.length].map((k) => {
        const st = c._states[k];
        const rule = st ? [st.range ? rangeText(st.range) : "", st.match.length ? st.match.join(", ") : ""].filter(Boolean).join(" | ") : "";
        return `<span class="lg" data-s="${k}" title="${esc(rule)}"><span class="dot"></span>${esc(st ? st.name : this._outsideName())}</span>`;
      }).join("")}</div>` : "";
    const rangeSummary = (e) => {
      const items = rangeKeys.filter((k) => k !== "unav" && e.totalMs[k] > 0).map((k) => {
        const idx = this._stateIdx(k);
        return `<span class="sitem" data-s="${idx}" title="${esc(`${this._t("avg")}: ${formatDuration(e.totalMs[k] / e.days, c.total_format)}`)}"><span class="dot"></span>${esc(this._clsText(k))} <b>${esc(formatDuration(e.totalMs[k], c.total_format))}</b></span>`;
      }).join("");
      return `<div class="srow rng">${esc(this._t("total"))} (${e.days} ${esc(this._t("days"))}):${items}</div>`;
    };
    const summaryHtml = c.show_summary && this._history && range ? `<div class="summary">${
      ents.map((e) => (e.days > 0 ? rangeSummary(e) : "")).join("")}</div>`
      : c.show_summary && this._history ? `<div class="summary">${ents.map((e, i) => e.days > 0 ? `
        <div class="srow" data-e="${i}"><span class="dot"></span>${multi ? `<span class="nm">${esc(e.name)}</span>` : ""}
        ${esc(this._t("total"))} (${e.days} ${esc(this._t("days"))}): <b>${esc(formatDuration(e.totalOn, c.total_format))}</b>
        · ${esc(this._t("avg"))}: <b>${esc(formatDuration(e.totalOn / e.days, c.total_format))}</b>
        · <span title="${esc(this._t("duty"))} ${esc(basisTxt)}">${e.totalBase > 0 ? esc(formatPct((e.totalOn / e.totalBase) * 100, c.duty_cycle_decimals)) : "–"}</span></div>` : "").join("")}</div>` : "";

    // Only numbers are interpolated into the stylesheet; colors are set via setProperty().
    const dutyW = 38 + 7 * Number(c.duty_cycle_decimals);
    const totalW = c.running_indicator === "badge" ? 94 : c.running_indicator === "box" ? 74 : 64;
    const cols = `78px 1fr${showTotal ? ` ${totalW}px` : ""}${showDuty ? ` ${dutyW}px` : ""}`;

    root.innerHTML = `
      <style>
        ha-card { padding: 12px 16px 14px; }
        .title { font-size:16px; font-weight:500; margin-bottom:8px; }
        .states { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:10px; }
        .chip { display:flex; align-items:center; gap:6px; padding:3px 4px 3px 4px; border-radius:16px; cursor:pointer;
                border:1px solid var(--c); background: color-mix(in srgb, var(--c) 8%, transparent); min-width:0; }
        .chip .ico { display:flex; align-items:center; justify-content:center; width:26px; height:26px; border-radius:50%;
                     background: color-mix(in srgb, var(--c) 18%, transparent); color: var(--c); --mdc-icon-size:18px; flex:none; }
        .chip.off .ico { background: var(--stc-off); color: var(--secondary-text-color); }
        .chip.unav .ico { background: repeating-linear-gradient(45deg, var(--stc-un) 0 2px, transparent 2px 5px); color: var(--disabled-text-color); }
        .chip .nm { font-size:13px; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-right:2px; }
        .chip .val { font-size:12px; font-weight:500; white-space:nowrap; font-variant-numeric: tabular-nums;
                     color: var(--primary-text-color); padding-left:6px; border-left:1px solid color-mix(in srgb, var(--c) 40%, transparent); }
        .chip .badge { font-size:12px; padding:1px 8px; border-radius:10px; white-space:nowrap;
                       background: var(--stc-off); color: var(--secondary-text-color); }
        .chip .badge .dur { font-variant-numeric: tabular-nums; opacity:.9; }
        .chip .badge .dur::before { content:"·"; margin:0 4px; }
        .chip.on .badge, .chip .badge.st { background: var(--c); color: #fff; }
        .legend { display:flex; flex-wrap:wrap; gap:4px 12px; margin:-2px 0 10px; font-size:12px; color: var(--secondary-text-color); }
        .legend .lg { display:inline-flex; align-items:center; gap:5px; white-space:nowrap; }
        .srow .sitem { display:inline-flex; align-items:center; gap:4px; margin-left:10px; white-space:nowrap; }
        .chip.unav .badge { font-style: italic; }
        .chip.missing { color: var(--error-color); padding:3px 10px; }
        .dot { display:inline-block; width:10px; height:10px; border-radius:50%; background: var(--c); flex:none; }
        .day { display:grid; grid-template-columns:${cols}; grid-auto-rows: var(--stc-h); align-items:center;
               column-gap:8px; row-gap:2px; margin:0 0 7px; }
        .day .label { grid-row: 1 / span var(--n); grid-column:1; align-self:center; font-size:12px;
                      color: var(--secondary-text-color); white-space:nowrap; text-transform:capitalize; }
        .day.current .label { color: var(--primary-text-color); font-weight:600; }
        .track { grid-column:2; position:relative; height:var(--stc-h); background:var(--stc-off); border-radius:4px; overflow:hidden; }
        .day.current .track { box-shadow: 0 0 0 1px color-mix(in srgb, var(--c) 60%, transparent) inset; }
        .gl { position:absolute; top:0; bottom:0; width:1px; background: var(--divider-color, rgba(127,127,127,.25)); }
        .blk { position:absolute; top:0; bottom:0; overflow:hidden; display:flex; align-items:center; justify-content:center; }
        .blk.on, .blk.st { background: var(--c); }
        .blk.unav { background: repeating-linear-gradient(45deg, var(--stc-un) 0 3px, transparent 3px 6px); opacity:.6; }
        .blk .v { font-size: clamp(9px, calc(var(--stc-h) - 5px), 11px); line-height:1; color:#fff; white-space:nowrap;
                  font-variant-numeric: tabular-nums; text-shadow: 0 0 2px rgba(0,0,0,.55); pointer-events:none; visibility:hidden; }
        .future { position:absolute; top:0; bottom:0; right:0; background: var(--card-background-color, #fff); opacity:.55; }
        .now { position:absolute; top:0; bottom:0; width:2px; margin-left:-1px; background: var(--error-color, #db4437); }
        .total { grid-column:3; display:flex; align-items:center; justify-content:flex-end; gap:4px; height: var(--stc-h);
                 font-size:12px; font-variant-numeric: tabular-nums; white-space:nowrap;
                 color: var(--primary-text-color); border-right: 3px solid var(--c); padding-right:5px; }
        .total .run-box { background: var(--c); color:#fff; border-radius: 8px; padding: 0 6px;
                          line-height: calc(var(--stc-h) - 2px); font-weight:500; }
        .total .run-badge { background: var(--c); color:#fff; border-radius: 8px; padding: 0 5px; font-size:9px; font-weight:700;
                            letter-spacing:.4px; line-height: calc(var(--stc-h) - 4px); }
        .total.running { font-weight:500; }
        .duty { grid-column:-2 / -1; position:relative; font-size:11px; text-align:right; font-variant-numeric: tabular-nums;
                white-space:nowrap; color: var(--secondary-text-color); line-height: var(--stc-h); padding-right:2px; }
        .duty::after { content:""; position:absolute; left:0; bottom:1px; height:2px; width:var(--p, 0%); max-width:100%;
                       background: var(--c); opacity:.55; border-radius:1px; }
        .axis { display:grid; grid-template-columns:${cols}; column-gap:8px; }
        .ticks { position:relative; height:14px; font-size:10px; color: var(--secondary-text-color); }
        .ticks span { position:absolute; transform:translateX(-50%); }
        .summary { margin-top:8px; font-size:12px; color: var(--secondary-text-color); }
        .srow { display:flex; justify-content:flex-end; align-items:center; gap:4px; flex-wrap:wrap; }
        .srow .nm { color: var(--primary-text-color); margin-right:4px; }
        .status { font-size:12px; color: var(--secondary-text-color); margin:4px 0; }
        .status.err { color: var(--error-color); }
      </style>
      <ha-card>
        ${titleHtml}
        ${headerHtml}
        ${legendHtml}
        ${status}
        ${daysHtml}
        ${axisHtml}
        ${summaryHtml}
      </ha-card>`;

    this._applyStyles(root, ents);
    for (const si of root.querySelectorAll("ha-state-icon")) {
      const e = ents[Number(si.dataset.i)];
      si.hass = hass; si.stateObj = e.st;
    }
    for (const chip of root.querySelectorAll(".chip[data-i]")) {
      chip.addEventListener("click", () => {
        const id = ents[Number(chip.dataset.i)].ec.entity;
        this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: id }, bubbles: true, composed: true }));
      });
    }
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => this._fitLabels());
  }
}

/* ------------------------------------------------------------------ */
/* Visual editor                                                       */
/* ------------------------------------------------------------------ */

const E_FIELDS = ["entity", "name", "color", "icon", "on_states", "off_states", "on_above", "invert",
  "show_value", "show_on_duration", "show_off_duration"];

const S_FIELDS = ["name", "color", "lower_op", "lower", "upper_op", "upper", "match"];
/** YAML state -> editor slot fields. */
function stateToForm(s) {
  const o = {};
  if (!s || typeof s !== "object") return o;
  if (s.name !== undefined) o.name = s.name;
  if (s.color !== undefined) o.color = s.color;
  if (s.gte !== undefined && s.gte !== null && s.gte !== "") { o.lower_op = "gte"; o.lower = Number(s.gte); }
  else if (s.gt !== undefined && s.gt !== null && s.gt !== "") { o.lower_op = "gt"; o.lower = Number(s.gt); }
  if (s.lte !== undefined && s.lte !== null && s.lte !== "") { o.upper_op = "lte"; o.upper = Number(s.lte); }
  else if (s.lt !== undefined && s.lt !== null && s.lt !== "") { o.upper_op = "lt"; o.upper = Number(s.lt); }
  if (s.match !== undefined) o.match = Array.isArray(s.match) ? s.match : toList(s.match, []);
  return o;
}
/** Editor slot fields -> YAML state, or null when the slot is empty. */
function formToState(f) {
  const s = {};
  const has = (v) => v !== undefined && v !== null && v !== "";
  if (has(f.name)) s.name = f.name;
  if (has(f.color)) s.color = f.color;
  if (has(f.lower) && (f.lower_op === "gt" || f.lower_op === "gte")) s[f.lower_op] = Number(f.lower);
  if (has(f.upper) && (f.upper_op === "lt" || f.upper_op === "lte")) s[f.upper_op] = Number(f.upper);
  if (Array.isArray(f.match) && f.match.length) s.match = f.match;
  return Object.keys(s).length ? s : null;
}
function toFormData(cfg) {
  const d = { ...cfg };
  const states = Array.isArray(cfg.states) ? cfg.states : [];
  delete d.states;
  for (let k = 0; k < MAX_EDITOR_STATES; k++) {
    const f = stateToForm(states[k]);
    for (const n of S_FIELDS) if (f[n] !== undefined) d[`s${k + 1}_${n}`] = f[n];
  }
  const raw = Array.isArray(cfg.entities) ? cfg.entities : cfg.entity ? [cfg.entity] : [];
  const ents = raw.slice(0, MAX_ENTITIES).map((e) => (typeof e === "string" ? { entity: e } : { ...(e || {}) }));
  delete d.entities; delete d.entity;
  for (let i = 0; i < MAX_ENTITIES; i++) {
    const e = ents[i] || {};
    for (const f of E_FIELDS) if (e[f] !== undefined) d[`e${i + 1}_${f}`] = e[f];
  }
  return d;
}

function fromFormData(d, prev) {
  const cfg = {};
  const ents = [];
  for (const [k, v] of Object.entries(d)) {
    if (/^[es]\d_/.test(k) || k === "states" || v === undefined || v === "") continue;
    if (k in DEFAULTS && JSON.stringify(v) === JSON.stringify(DEFAULTS[k])) continue; // keep YAML clean
    cfg[k] = v;
  }
  for (let i = 1; i <= MAX_ENTITIES; i++) {
    const e = {};
    for (const f of E_FIELDS) {
      const v = d[`e${i}_${f}`];
      if (v !== undefined && v !== "" && v !== null && !(Array.isArray(v) && !v.length)) e[f] = v;
    }
    if (e.show_value === true) delete e.show_value; // default, keep YAML clean
    if (e.entity) ents.push(e);
  }
  const out = { type: cfg.type, entities: ents };
  for (const [k, v] of Object.entries(cfg)) if (k !== "type") out[k] = v;
  // Range states: editor slots 1..4, plus any extra states defined in YAML (kept as they are)
  const states = [];
  for (let k = 1; k <= MAX_EDITOR_STATES; k++) {
    const f = {};
    for (const n of S_FIELDS) f[n] = d[`s${k}_${n}`];
    const s = formToState(f);
    if (s) states.push(s);
  }
  const extra = Array.isArray(prev?.states) ? prev.states.slice(MAX_EDITOR_STATES) : [];
  states.push(...extra);
  if (states.length) out.states = states;
  return out;
}

function entitySection(i) {
  const p = `e${i}_`;
  return {
    type: "expandable", name: "", flatten: true, expanded: i === 1,
    title: `Entity ${i}${i > 1 ? " (optional)" : ""}`,
    schema: [
      { name: `${p}entity`, required: i === 1, selector: { entity: {} } },
      { type: "grid", name: "", flatten: true, schema: [
        { name: `${p}name`, selector: { text: {} } },
        { name: `${p}icon`, selector: { icon: {} } },
      ] },
      { name: `${p}color`, selector: { text: {} } },
      { name: `${p}on_states`, selector: { select: { multiple: true, custom_value: true, options: DEFAULT_ON_STATES } } },
      { name: `${p}off_states`, selector: { select: { multiple: true, custom_value: true, options: ["unavailable", "unknown"] } } },
      { type: "grid", name: "", flatten: true, schema: [
        { name: `${p}on_above`, selector: { number: { mode: "box", step: "any" } } },
        { name: `${p}invert`, selector: { boolean: {} } },
      ] },
    ],
  };
}

function stateSection(k) {
  const p = `s${k}_`;
  return {
    type: "expandable", name: "", flatten: true, expanded: false,
    title: `Range state ${k}${k > 1 ? " (optional)" : ""}`,
    schema: [
      { type: "grid", name: "", flatten: true, schema: [
        { name: `${p}name`, selector: { text: {} } },
        { name: `${p}color`, selector: { text: {} } },
      ] },
      { type: "grid", name: "", flatten: true, schema: [
        { name: `${p}lower_op`, selector: { select: { mode: "dropdown", options: [
          { value: "none", label: "No lower limit" }, { value: "gt", label: "> (above)" }, { value: "gte", label: "≥ (from)" }] } } },
        { name: `${p}lower`, selector: { number: { mode: "box", step: "any" } } },
        { name: `${p}upper_op`, selector: { select: { mode: "dropdown", options: [
          { value: "none", label: "No upper limit" }, { value: "lt", label: "< (below)" }, { value: "lte", label: "≤ (up to)" }] } } },
        { name: `${p}upper`, selector: { number: { mode: "box", step: "any" } } },
      ] },
      { name: `${p}match`, selector: { select: { multiple: true, custom_value: true, options: [] } } },
    ],
  };
}
const EDITOR_SCHEMA = [
  { name: "title", selector: { text: {} } },
  { name: "display_mode", selector: { select: { mode: "dropdown", options: [
    { value: "on_off", label: "On / Off (up to 3 entities, duty cycle)" },
    { value: "range", label: "Range (1 entity, named states)" }] } } },
  entitySection(1), entitySection(2), entitySection(3),
  ...Array.from({ length: MAX_EDITOR_STATES }, (_, k) => stateSection(k + 1)),
  { type: "grid", name: "", flatten: true, schema: [
    { name: "min_duration", selector: { number: { min: 0, max: 86400, step: 1, mode: "box", unit_of_measurement: "s" } } },
    { name: "show_legend", selector: { boolean: {} } },
    { name: "outside_name", selector: { text: {} } },
    { name: "outside_color", selector: { text: {} } },
  ] },
  { type: "grid", name: "", flatten: true, schema: [
    { name: "day_start", selector: { time: {} } },
    { name: "day_end", selector: { time: {} } },
    { name: "partial_day", selector: { boolean: {} } },
    { name: "days", selector: { number: { min: 1, max: MAX_DAYS, step: 1, mode: "slider" } } },
    { name: "include_today", selector: { boolean: {} } },
  ] },
  { type: "grid", name: "", flatten: true, schema: [
    { name: "show_total", selector: { boolean: {} } },
    { name: "total_format", selector: { select: { mode: "dropdown", options: [
      { value: "hm", label: "5h 07m" }, { value: "decimal", label: "5.12 h" }] } } },
    { name: "running_indicator", selector: { select: { mode: "dropdown", options: [
      { value: "box", label: "Colored box around the total" },
      { value: "badge", label: "Small 'ON' badge left of the total" },
      { value: "none", label: "None" }] } } },
  ] },
  { type: "grid", name: "", flatten: true, schema: [
    { name: "show_duty_cycle", selector: { boolean: {} } },
    { name: "duty_cycle_basis", selector: { select: { mode: "dropdown", options: [
      { value: "elapsed", label: "Elapsed time (current day so far)" },
      { value: "window", label: "Full day window" },
      { value: "available", label: "Available time (excl. unavailable)" }] } } },
    { name: "duty_cycle_decimals", selector: { number: { min: 0, max: 2, step: 1, mode: "box" } } },
  ] },
  { type: "grid", name: "", flatten: true, schema: [
    { name: "show_state", selector: { boolean: {} } },
    { name: "state_display", selector: { select: { mode: "dropdown", options: [
      { value: "mapped", label: "Mapped (raw unless remapped)" },
      { value: "mapped_only", label: "Always On / Off" },
      { value: "raw", label: "Raw HA state" }] } } },
    { name: "show_on_duration", selector: { boolean: {} } },
    { name: "show_off_duration", selector: { boolean: {} } },
    { name: "show_value", selector: { boolean: {} } },
    { name: "show_block_values", selector: { boolean: {} } },
    { name: "show_summary", selector: { boolean: {} } },
    { name: "show_hours", selector: { boolean: {} } },
    { name: "show_now", selector: { boolean: {} } },
    { name: "show_unavailable", selector: { boolean: {} } },
  ] },
  { name: "order", selector: { select: { mode: "dropdown", options: [
    { value: "newest_first", label: "Newest first" }, { value: "oldest_first", label: "Oldest first" }] } } },
  { type: "expandable", name: "", flatten: true, title: "Defaults for all entities", schema: [
    { name: "on_states", selector: { select: { multiple: true, custom_value: true, options: DEFAULT_ON_STATES } } },
    { name: "off_states", selector: { select: { multiple: true, custom_value: true, options: ["unavailable", "unknown"] } } },
    { name: "on_above", selector: { number: { mode: "box", step: "any" } } },
    { name: "invert", selector: { boolean: {} } },
  ] },
  { type: "expandable", name: "", flatten: true, title: "Appearance & advanced", schema: [
    { name: "off_color", selector: { text: {} } },
    { name: "unavailable_color", selector: { text: {} } },
    { name: "row_height", selector: { number: { min: 0, max: 48, step: 1, mode: "box" } } },
    { name: "hour_step", selector: { number: { min: 0, max: 12, step: 1, mode: "box" } } },
    { name: "refresh_interval", selector: { number: { min: 30, max: 3600, step: 30, mode: "box" } } },
    { name: "time_zone", selector: { select: { mode: "dropdown", options: [
      { value: "auto", label: "Follow user profile" }, { value: "server", label: "Server time zone" },
      { value: "local", label: "Browser time zone" }] } } },
  ] },
];

const LABELS = {
  title: "Title", day_start: "Day start", day_end: "Day end (≤ start = next day)",
  partial_day: "Partial day (end later than start, same day)", days: "Days (1–10)",
  include_today: "Include current day", order: "Order", show_state: "Show current state",
  state_display: "Current state text", show_value: "Show value for numeric (threshold) entities",
  show_on_duration: "Show how long it has been ON", show_off_duration: "Show how long it has been OFF",
  show_total: "Total on-time (right)", total_format: "Total format",
  running_indicator: "Running indicator (current day, entity ON)",
  show_duty_cycle: "Duty cycle % (right of total)", duty_cycle_basis: "Duty cycle basis",
  duty_cycle_decimals: "Duty cycle decimals (0–2)",
  show_block_values: "Duration inside bars (if it fits)",
  show_summary: "Summary footer", show_hours: "Hour axis", show_now: "'Now' marker",
  show_unavailable: "Hatch unavailable",
  on_states: "States = ON", off_states: "States mapped to OFF", on_above: "Numeric: ON above",
  invert: "Invert (count OFF)", off_color: "OFF bar color", unavailable_color: "Unavailable color",
  row_height: "Bar height px (0 = auto)", hour_step: "Hour step (0 = auto)",
  refresh_interval: "History refresh (s)", time_zone: "Time zone",
  entity: "Entity", name: "Name", icon: "Icon", color: "Color (CSS, e.g. #2196f3)",
  display_mode: "Display mode", min_duration: "Min. duration (s, shorter changes are merged)",
  show_legend: "Legend (range mode)", outside_name: "'Outside range' name", outside_color: "'Outside range' color",
  lower_op: "Lower limit", lower: "Lower value", upper_op: "Upper limit", upper: "Upper value",
  match: "Text states (match)",
};

class StatusTimelineCardEditor extends HTMLElement {
  setConfig(config) { this._config = config; this._render(); }
  set hass(hass) { this._hass = hass; if (this._form) this._form.hass = hass; else this._render(); }

  _render() {
    if (!this._config || !this._hass) return;
    if (!this._form) {
      this._warn = document.createElement("ha-alert");
      this._warn.setAttribute("alert-type", "error");
      this._warn.style.cssText = "display:none;margin-bottom:8px";
      this.appendChild(this._warn);
      this._form = document.createElement("ha-form");
      this._form.computeLabel = (s) => LABELS[s.name.replace(/^[es]\d_/, "")] ?? s.name;
      this._form.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        const cfg = fromFormData(ev.detail.value, this._config);
        this._config = cfg;
        this._validate();
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: cfg }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    this._form.hass = this._hass;
    this._form.schema = EDITOR_SCHEMA;
    this._form.data = { ...DEFAULTS, ...toFormData(this._config) };
    this._validate();
  }

  _validate() {
    if (!this._warn) return;
    const msgs = [];
    try {
      validateWindow(this._config.day_start ?? DEFAULTS.day_start, this._config.day_end ?? DEFAULTS.day_end, this._config.partial_day);
    } catch (e) {
      msgs.push(e.message);
    }
    if ((this._config.display_mode ?? DEFAULTS.display_mode) === "range") {
      const n = (Array.isArray(this._config.entities) ? this._config.entities.filter((e) => e && (e.entity || typeof e === "string")) : []).length;
      if (n > 1) msgs.push("Range mode supports a single entity: clear Entity 2 and 3.");
      try {
        const st = normalizeStates(this._config.states);
        if (!st.length) msgs.push("Range mode: define at least one range state.");
        validateStates(st);
      } catch (e) { msgs.push(e.message); }
    }
    const bad = invalidColors(this._config);
    if (bad.length) msgs.push(`Invalid color (ignored, default used): ${bad.join(", ")}. Use e.g. #2196f3, red, rgb(33,150,243) or var(--accent-color).`);
    this._warn.textContent = msgs.join(" ");   // textContent: never parsed as HTML
    this._warn.style.display = msgs.length ? "block" : "none";
  }
}

StatusTimelineCard._helpers = {
  parseTime, validateWindow, computeRows, classify, isRemapped, isNumericRule, buildIntervals, clipToWindow,
  currentPeriod, dutyCycle, formatPct, formatDuration, formatElapsed, normalizeEntities, toFormData, fromFormData,
  sanitizeColor, invalidColors, normalizeStates, validateStates, rangesOverlap, rangeText, classifyRange, smoothIntervals,
};

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, StatusTimelineCard);
  customElements.define(EDITOR_TAG, StatusTimelineCardEditor);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: CARD_TAG,
    name: "Status Timeline Card",
    description: "Daily on/off timelines for up to 3 entities (total on-time, duty cycle) or range timelines with named, colored states.",
    preview: true,
    documentationURL: "https://github.com/Gaudi111/status-timeline-card",
  });
  console.info(`%c STATUS-TIMELINE-CARD %c ${CARD_VERSION} `,
    "color:white;background:#03a9f4;font-weight:700", "color:#03a9f4;background:white;font-weight:700");
}
