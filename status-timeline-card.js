/*!
 * Status Timeline Card for Home Assistant
 * Daily on/off timelines for up to 3 entities (grouped bars), configurable
 * logical day (e.g. 04:00 -> 04:00), up to 10 days, total on-time and duty
 * cycle per bar, per-entity colors, OFF-state mapping and in-bar duration labels.
 * Card modes:
 *  - timeline    : up to 3 entities, each ON/OFF by state mapping or by a single
 *                  numeric threshold (Single range); total and duty cycle per bar.
 *  - multi_range : one numeric entity split into below / up to 4 adjacent ranges /
 *                  above, each mapped to a status with its own color.
 *
 * Versioning: YYYY.MM for the first release of a month, YYYY.MM.S for later
 * releases in the same month (see CHANGELOG.md).
 *
 * Inspired by / derived from schedule-timeline-card by andregoncalvespires
 * https://github.com/andregoncalvespires/schedule-timeline-card
 */

const CARD_VERSION = "2026.12.2";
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
const DISPLAY_MODES = ["on_off", "single_range", "multi_range"];
const CARD_MODES = ["timeline", "multi_range"];
const MULTI_KEYS = ["below", "ranges", "above", "duty_states"];
const MAX_RANGES = 4;
const RANGE_OPS = ["<", "<="];
const RANGE_PALETTE = ["#2196f3", "#ff9800", "#4caf50", "#e91e63", "#9c27b0", "#00bcd4"];
// Home Assistant theme color names returned by the ui_color selector -> CSS variables
const UI_COLORS = ["primary", "accent", "red", "pink", "purple", "deep-purple", "indigo", "blue", "light-blue",
  "cyan", "teal", "green", "light-green", "lime", "yellow", "amber", "orange", "deep-orange", "brown",
  "light-grey", "grey", "dark-grey", "blue-grey", "black", "white", "disabled"];

const DEFAULTS = {
  mode: "timeline",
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
  bridge_unavailable: 60,
  show_legend: true,
};

const I18N = {
  en: {
    total: "Total", avg: "avg/day", days: "days", loading: "Loading history…",
    error: "Error loading history", not_found: "Entity not found", on: "On", off: "Off",
    unavailable: "Unavailable", duty: "Duty cycle", threshold: "threshold", since: "since",
    on_short: "ON", running: "Running – total is increasing",
    basis_elapsed: "of elapsed time", basis_window: "of full day", basis_available: "of available time",
  },
  es: {
    total: "Total", avg: "prom/día", days: "días", loading: "Cargando historial…",
    error: "Error al cargar el historial", not_found: "Entidad no encontrada", on: "Encendido",
    off: "Apagado", unavailable: "No disponible", duty: "Ciclo de trabajo", threshold: "umbral", since: "desde",
    on_short: "ON", running: "En marcha – el total está aumentando",
    basis_elapsed: "del tiempo transcurrido", basis_window: "del día completo", basis_available: "del tiempo disponible",
  },
  pt: {
    total: "Total", avg: "média/dia", days: "dias", loading: "A carregar histórico…",
    error: "Erro ao carregar histórico", not_found: "Entidade não encontrada", on: "Ligado",
    off: "Desligado", unavailable: "Indisponível", duty: "Ciclo de trabalho", threshold: "limiar", since: "desde",
    on_short: "ON", running: "Em funcionamento – o total está a aumentar",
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
  if (ec._bands) return classifyMulti(state, ec);
  const s = String(state ?? "").trim().toLowerCase();
  if (ec._offStates.includes(s)) return ec.invert ? "on" : "off";
  if (UNAV_STATES.includes(s)) return "unav";
  let on;
  if (hasThreshold(ec) && !isNaN(parseFloat(s)))
    on = ec._thrInc ? parseFloat(s) >= Number(ec.on_above) : parseFloat(s) > Number(ec.on_above);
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
/* Multiple ranges                                                     */
/* ------------------------------------------------------------------ */

function _numOpt(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}
function inBand(v, b) {
  return (v > b.lo || (b.loInc && v === b.lo)) && (v < b.hi || (b.hiInc && v === b.hi));
}
/** Band as text, e.g. "x < 5", "5 ≤ x < 150", "x ≥ 260". */
function bandText(b) {
  if (b.lo === -Infinity) return `x ${b.hiInc ? "≤" : "<"} ${b.hi}`;
  if (b.hi === Infinity) return `x ${b.loInc ? "≥" : ">"} ${b.lo}`;
  return `${b.lo} ${b.loInc ? "≤" : "<"} x ${b.hiInc ? "≤" : "<"} ${b.hi}`;
}
/** ui_color names (e.g. "red", "primary") -> theme variable; "none"/"state"/"" -> null (default). */
function resolveStatusColor(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return v;
  const s = v.trim().toLowerCase();
  if (!s || s === "none" || s === "state" || s === "default") return null;
  if (s === "background") return "var(--stc-off)";   // same color as the empty bar
  if (UI_COLORS.includes(s)) return `var(--${s}-color)`;
  return v.trim();
}
/**
 * multi_range: below + up to 4 adjacent ranges + above. Only range 1 has a min;
 * every later range starts where the previous one ends (its min operator is the
 * complement of the previous max operator), so there are no gaps or overlaps.
 * Statuses are case-insensitive; rows with the same status share one color (first wins).
 * Returns { bands, statuses, dutyKeys, notes }. Throws on invalid input.
 */
function parseMultiRange(e, label) {
  const list = Array.isArray(e.ranges) ? e.ranges : [];
  if (!list.length) throw new Error(`${label}: multi_range needs at least one range.`);
  if (list.length > MAX_RANGES) throw new Error(`${label}: up to ${MAX_RANGES} ranges are supported.`);
  const statuses = [];
  const statusIdx = (row, fallback, where) => {
    const r = row && typeof row === "object" ? row : {};
    const name = String(r.status ?? "").trim() || fallback;
    const key = name.toLowerCase();
    let k = statuses.findIndex((s) => s.key === key);
    if (k < 0) { statuses.push({ key, name, color: null, rows: [] }); k = statuses.length - 1; }
    const col = resolveStatusColor(r.color);
    if (statuses[k].color === null && col !== null) statuses[k].color = colorOr(col, null, `${label} ${where} color`);
    return k;
  };
  const op = (v, def, where) => {
    const o = v === undefined || v === null || v === "" ? def : String(v).trim();
    if (!RANGE_OPS.includes(o)) throw new Error(`${label}: ${where} must be "<" or "<=".`);
    return o;
  };
  const num = (v, where) => {
    const n = _numOpt(v);
    if (n === null || Number.isNaN(n)) throw new Error(`${label}: ${where} must be a number.`);
    return n;
  };
  const first = list[0] && typeof list[0] === "object" ? list[0] : {};
  const min = num(first.min, "range 1 min");
  const minOp = op(first.min_op, "<=", "range 1 min_op");
  const bands = [{ lo: -Infinity, loInc: false, hi: min, hiInc: minOp === "<", k: statusIdx(e.below, "Below range", "below") }];
  let lo = min, loInc = minOp === "<=";
  list.forEach((raw, j) => {
    const r = raw && typeof raw === "object" ? raw : {};
    const m = _numOpt(r.min);
    if (j > 0 && m !== null && m !== lo)
      throw new Error(`${label}: range ${j + 1} must start where range ${j} ends (${lo}). Ranges are adjacent: leave min empty from range 2 on.`);
    const max = num(r.max, `range ${j + 1} max`);
    const maxOp = op(r.max_op, "<", `range ${j + 1} max_op`);
    if (!(max > lo)) throw new Error(`${label}: range ${j + 1} max (${max}) must be greater than its min (${lo}).`);
    bands.push({ lo, loInc, hi: max, hiInc: maxOp === "<=", k: statusIdx(r, `Range ${j + 1}`, `range ${j + 1}`) });
    lo = max; loInc = maxOp === "<";
  });
  bands.push({ lo, loInc, hi: Infinity, hiInc: false, k: statusIdx(e.above, "Above range", "above") });
  statuses.forEach((s, k) => {
    if (s.color === null) s.color = RANGE_PALETTE[k % RANGE_PALETTE.length];
    s.bg = s.color === "var(--stc-off)" || s.color === "transparent";   // looks like the empty bar
  });
  bands.forEach((b) => statuses[b.k].rows.push(bandText(b)));
  const notes = [];
  for (let j = 1; j < bands.length; j++)
    if (bands[j].k === bands[j - 1].k) notes.push(`${label}: "${bandText(bands[j - 1])}" and "${bandText(bands[j])}" have the same status (${statuses[bands[j].k].name}); they could be one range.`);
  const dutyKeys = [];
  for (const n of toList(e.duty_states, [])) {
    const k = statuses.findIndex((s) => s.key === n);
    if (k < 0) throw new Error(`${label}: duty_states "${n}" is not one of the statuses (${statuses.map((s) => s.name).join(", ")}).`);
    if (!dutyKeys.includes(`s${k}`)) dutyKeys.push(`s${k}`);
  }
  return { bands, statuses, dutyKeys, notes };
}
/** multi_range classification -> "s<status index>" or "unav" (unavailable / non-numeric). */
function classifyMulti(state, ec) {
  const s = String(state ?? "").trim();
  if (s !== "" && Number.isFinite(Number(s))) {
    const v = Number(s);
    for (const b of ec._bands) if (inBand(v, b)) return `s${b.k}`;
  }
  return "unav";
}
/**
 * bridge_unavailable: an unavailable segment shorter than maxMs (e.g. a 2-second sensor
 * reconnect) is absorbed into the previous segment, or into the next one when it is the
 * first segment. The last (still running) segment is kept. Longer outages stay hatched.
 */
function bridgeUnavailable(intervals, maxMs) {
  if (!(maxMs > 0) || intervals.length < 2) return intervals;
  const out = [];
  intervals.forEach((it, i) => {
    const last = out[out.length - 1];
    const brief = it.c === "unav" && i < intervals.length - 1 && it.b - it.a < maxMs;
    if (brief && last && last.b === it.a) { last.b = it.b; return; }
    if (brief && !last) { const nx = intervals[i + 1]; out.push({ a: it.a, b: it.b, c: nx.c }); return; }
    if (last && last.c === it.c && last.b === it.a) { last.b = it.b; return; }
    out.push({ ...it });
  });
  return out;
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
  let pending = false;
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
      display_mode: e.display_mode ?? c.display_mode,
      _onStates: toList(e.on_states ?? c.on_states, DEFAULT_ON_STATES),
      _offStates: toList(e.off_states ?? c.off_states, []),
    };
  });
}

/**
 * Resolves the entity display mode (entity keys override card-level defaults).
 *  on_off       : state mapping (on_states / off_states / invert)
 *  single_range : threshold + threshold_op (> or >=) + on_when (above | below)
 *                 Legacy on_above / invert map here automatically.
 *  multi_range  : below / ranges (1-4, adjacent) / above, each with a status; duty_states optional
 */
function prepareEntityMode(e, i, c) {
  const label = `Entity ${i + 1} (${e.entity})`;
  let mode = e.display_mode;
  if (mode === undefined || mode === null || mode === "")
    mode = hasThreshold(e) || _numOpt(e.threshold) !== null ? "single_range" : "on_off";
  if (!DISPLAY_MODES.includes(mode))
    throw new Error(`${label}: invalid display_mode "${mode}". Use one of: ${DISPLAY_MODES.join(", ")}.`);
  e.display_mode = mode;
  e._minDurMs = Math.max(0, Number(e.min_duration ?? c.min_duration) || 0) * 1000;
  e._bridgeMs = Math.max(0, Number(e.bridge_unavailable ?? c.bridge_unavailable) || 0) * 1000;
  e._bands = null; e._states = null; e._dutyKeys = null; e._notes = []; e._thrInc = false;
  if (mode === "on_off") {
    e.on_above = null;
  } else if (mode === "single_range") {
    const t = _numOpt(e.threshold ?? e.on_above);
    if (t === null || Number.isNaN(t)) throw new Error(`${label}: single_range needs a numeric threshold.`);
    const op = String(e.threshold_op ?? ">").trim();
    if (op !== ">" && op !== ">=") throw new Error(`${label}: threshold_op must be ">" or ">=".`);
    const when = e.on_when !== undefined && e.on_when !== null && e.on_when !== ""
      ? String(e.on_when).trim().toLowerCase() : (e.invert ? "below" : "above");
    if (when !== "above" && when !== "below") throw new Error(`${label}: on_when must be "above" or "below".`);
    e.on_above = t; e._thrInc = op === ">="; e.invert = when === "below";
  } else {
    const m = parseMultiRange(e, label);
    e._bands = m.bands; e._states = m.statuses; e._dutyKeys = m.dutyKeys; e._notes = m.notes;
    e.on_above = null; e.invert = false;
  }
  return e;
}

/**
 * Card mode: explicit `mode`, otherwise multi_range when an entity (or the card default)
 * uses display_mode: multi_range (2026.12 configs), otherwise timeline.
 */
function resolveCardMode(config, ents) {
  const m = config.mode;
  if (m !== undefined && m !== null && m !== "") {
    if (!CARD_MODES.includes(m)) throw new Error(`Invalid mode "${m}". Use one of: ${CARD_MODES.join(", ")}.`);
    return m;
  }
  return ents.some((e) => e.display_mode === "multi_range") ? "multi_range" : "timeline";
}

/** Validates and resolves a card config (used by the card and by the editor's validation). */
function resolveConfig(config) {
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
  c._mode = resolveCardMode(config, c._entities);
  if (c._mode === "multi_range") {
    if (c._entities.length > 1)
      throw new Error("mode: multi_range shows a single entity. Remove the other entities, or use mode: timeline (up to 3 ON/OFF entities).");
    const e = c._entities[0];
    for (const k of MULTI_KEYS) if (config[k] !== undefined) e[k] = config[k];   // card-level keys win
    e.display_mode = "multi_range";
  } else {
    c._entities.forEach((e, i) => {
      if (e.display_mode === "multi_range")
        throw new Error(`Entity ${i + 1} (${e.entity}): Multiple ranges is a card mode. Set mode: multi_range on the card (single entity).`);
    });
  }
  const autoH = c._mode === "multi_range" ? 24 : c._entities.length === 1 ? 18 : 14;
  c.row_height = Math.min(48, Math.max(8, Number(c.row_height) || autoH));
  c._offColor = colorOr(c.off_color, DEFAULT_OFF_COLOR, "off_color");
  c._unavColor = colorOr(c.unavailable_color, DEFAULT_UNAV_COLOR, "unavailable_color");
  c._entities.forEach((e, i) => prepareEntityMode(e, i, c));
  // Total / duty columns exist when at least one entity has a duty cycle
  c._anyDuty = c._entities.some((e) => !e._bands || e._dutyKeys.length > 0);
  c._anyMulti = c._entities.some((e) => !!e._bands);
  return c;
}

/** Returns a list of invalid color options (used by the visual editor). */
function invalidColors(cfg) {
  const bad = [];
  const check = (v, label) => { if (v !== undefined && v !== null && v !== "" && sanitizeColor(v) === null) bad.push(label); };
  check(cfg.on_color, "on_color");
  check(cfg.off_color, "off_color");
  check(cfg.unavailable_color, "unavailable_color");
  const cardRows = [["below", cfg.below], ...(Array.isArray(cfg.ranges) ? cfg.ranges : []).map((r, k) => [`range ${k + 1}`, r]), ["above", cfg.above]];
  for (const [w, r] of cardRows) if (r && typeof r === "object") check(resolveStatusColor(r.color) ?? undefined, `${w} color`);
  const raw = Array.isArray(cfg.entities) ? cfg.entities : [];
  raw.forEach((e, i) => {
    if (!e || typeof e !== "object") return;
    check(e.color, `Entity ${i + 1} color`);
    const rows = [["below", e.below], ...(Array.isArray(e.ranges) ? e.ranges : []).map((r, k) => [`range ${k + 1}`, r]), ["above", e.above]];
    for (const [w, r] of rows) if (r && typeof r === "object") check(resolveStatusColor(r.color) ?? undefined, `Entity ${i + 1} ${w} color`);
  });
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
    const c = resolveConfig(config);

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
  /** Multiple ranges: status index for a class ("s<k>"), or null. */
  _stateIdx(ec, cls) {
    if (!ec?._states) return null;
    const m = /^s(\d+)$/.exec(cls);
    return m ? Number(m[1]) : null;
  }
  _stateColor(ec, idx) {
    const st = ec?._states;
    return st && Number.isInteger(idx) && idx >= 0 && idx < st.length ? st[idx].color : null;
  }
  /** Display text for any class of an entity: on / off / unav / s<k>. */
  _clsText(ec, cls) {
    const idx = this._stateIdx(ec, cls);
    return idx === null ? this._statusText(cls) : ec._states[idx].name;
  }
  _rangeKeys(ec) { return ec?._states ? [...ec._states.map((_, k) => `s${k}`), "unav"] : []; }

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
    const wanted = e.ec._bands ? (e.cur !== "unav" && e.ec.show_on_duration)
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
    if (e.ec._bands) return this._rangeChipHtml(e, i, now, tz, icon);
    const numeric = isNumericRule(e.st.state, e.ec);
    let valueHtml = "", badge, tip;
    if (numeric) {
      const val = this._valueText(e.st);
      const v = parseFloat(e.st.state), t = Number(e.ec.on_above), inc = !!e.ec._thrInc;
      const cmp = (inc ? v >= t : v > t) ? (inc ? "≥" : ">") : (inc ? "<" : "≤");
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

  /** Multiple-ranges chip: "value | <status> · 2h 15m", badge in the status color. */
  _rangeChipHtml(e, i, now, tz, icon) {
    const idx = this._stateIdx(e.ec, e.cur);
    const val = this._valueText(e.st);
    const raw = String(e.st.state ?? "").trim();
    const numeric = raw !== "" && Number.isFinite(Number(raw));
    const badge = this._clsText(e.ec, e.cur);
    let tip = `${e.ec.entity} · ${val} → ${badge}`;
    const per = this._periodInfo(e, now, tz);
    if (per) tip += ` · ${per.sinceTxt} (${per.dur})`;
    const valueHtml = numeric && e.ec.show_value !== false ? `<span class="val">${esc(val)}</span>` : "";
    const durHtml = per ? `<span class="dur">${esc(per.dur)}</span>` : "";
    const bg = idx !== null && e.ec._states[idx].bg;   // background-colored status: neutral badge
    const badgeAttr = idx === null || bg ? "" : ` data-s="${i}:${idx}"`;
    return `<div class="chip ${idx === null ? "unav" : "rng"}" data-i="${i}" data-e="${i}" title="${esc(tip)}">
        <span class="ico">${icon ? `<ha-icon icon="${esc(icon)}"></ha-icon>` : `<ha-state-icon data-i="${i}"></ha-state-icon>`}</span>
        <span class="nm">${esc(e.name)}</span>
        ${valueHtml}<span class="badge${idx === null || bg ? "" : " st"}"${badgeAttr}>${esc(badge)}${durHtml}</span>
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
    // Status colors (after data-e, so a block overrides its track color). data-s = "<entity>:<status>"
    for (const el of root.querySelectorAll("[data-s]")) {
      const [ei, k] = String(el.dataset.s).split(":").map(Number);
      const col = this._stateColor(ents[ei]?.ec, k);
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
    const showTotal = c.show_total && c._anyDuty;
    const showDuty = c.show_duty_cycle && c._anyDuty;
    const breakdown = (ec, ms) => this._rangeKeys(ec).filter((k) => ms[k] > 0)
      .map((k) => `${this._clsText(ec, k)} ${formatDuration(ms[k], c.total_format)}`).join(" · ");

    for (const e of ents) {
      e.name = e.ec.name || e.st?.attributes?.friendly_name || e.ec.entity;
      e.intervals = this._history && e.st
        ? smoothIntervals(bridgeUnavailable(buildIntervals(this._changes(e.ec.entity), now, e.ec), e.ec._bridgeMs),
          e.ec._minDurMs) : [];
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
        const multiR = !!e.ec._bands;
        const hasDuty = !multiR || e.ec._dutyKeys.length > 0;
        const { blocks, onMs: rawOn, unavMs, ms } = clipToWindow(e.intervals, r.start, r.end, now);
        // Multiple ranges: "on" time = time in the statuses selected in duty_states
        const onMs = multiR ? e.ec._dutyKeys.reduce((s, k) => s + (ms[k] || 0), 0) : rawOn;
        const dc = hasDuty ? dutyCycle(onMs, elapsed, span, unavMs, c.duty_cycle_basis) : null;
        if (elapsed > 0 && e.st) {
          e.totalOn += onMs; e.days++;
          if (dc) e.totalBase += dc.base;
          for (const [k, v] of Object.entries(ms)) e.totalMs[k] = (e.totalMs[k] || 0) + v;
        }
        const blocksHtml = blocks
          .filter((b) => (multiR ? b.c !== "unav" : b.c === "on") || (b.c === "unav" && c.show_unavailable))
          .map((b) => {
            const left = ((b.a - r.start) / span) * 100;
            const width = ((b.b - b.a) / span) * 100;
            const dur = formatDuration(b.b - b.a, "hm");
            const tip = `${e.name} · ${this._clsText(e.ec, b.c)}: ${this._fmtTime(b.a, tz, r.dateUtc)} → ${this._fmtTime(b.b, tz, r.dateUtc)} (${dur})`;
            const showV = c.show_block_values && b.c !== "unav" && (b.b - b.a) >= Number(c.block_value_min_ms || 0);
            const sIdx = multiR ? this._stateIdx(e.ec, b.c) : null;
            const cls = sIdx !== null ? (e.ec._states[sIdx].bg ? "st bg" : "st") : b.c === "on" ? "on" : "unav";
            const sAttr = sIdx !== null ? ` data-s="${i}:${sIdx}"` : "";
            return `<div class="blk ${cls}"${sAttr} style="left:${left.toFixed(3)}%;width:${Math.max(width, 0.15).toFixed(3)}%" title="${esc(tip)}">${showV ? `<span class="v">${esc(dur)}</span>` : ""}</div>`;
          }).join("");

        const dcTxt = dc && elapsed > 0 ? formatPct(dc.pct, c.duty_cycle_decimals) : "–";
        const dcTip = dc ? `${e.name} · ${this._t("duty")}: ${formatDuration(onMs, "hm")} / ${formatDuration(dc.base, "hm")} ${basisTxt}` : "";
        const row = i + 1;

        // Running indicator: current period + entity currently ON -> total is increasing.
        const isOn = multiR ? e.ec._dutyKeys.includes(e.cur) : e.cur === "on";
        const running = hasDuty && live && isOn && !!this._history && c.running_indicator !== "none";
        const totalTxt = elapsed > 0 ? esc(formatDuration(onMs, c.total_format)) : "–";
        let totalInner = totalTxt, totalCls = "total";
        if (running && c.running_indicator === "box") { totalInner = `<span class="run-box">${totalTxt}</span>`; totalCls += " running"; }
        if (running && c.running_indicator === "badge") { totalInner = `<span class="run-badge">${esc(this._t("on_short"))}</span>${totalTxt}`; totalCls += " running"; }
        const totalTip = running ? `${this._t("running")}${dcTip ? ` · ${dcTip}` : ""}` : dcTip;
        const totalHtml = showTotal && hasDuty
          ? `<div class="${totalCls}" data-r="${row}" data-e="${i}" title="${esc(totalTip)}">${totalInner}</div>` : "";

        const pVal = dc ? Math.min(100, dc.pct).toFixed(1) : "0";
        const dutyHtml = showDuty && hasDuty
          ? `<div class="duty" data-r="${row}" data-e="${i}" data-p="${pVal}" title="${esc(dcTip)}">${esc(dcTxt)}</div>` : "";
        const trackTip = multiR && elapsed > 0 ? ` title="${esc(`${e.name} · ${breakdown(e.ec, ms)}`)}"` : "";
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

    // Legend: one line per Multiple-ranges entity (entity name shown when the card has several entities)
    const legendHtml = c.show_legend && c._anyMulti ? `<div class="legends">${ents.map((e, i) => {
      if (!e.ec._states) return "";
      const items = e.ec._states.map((s, k) =>
        `<span class="lg" data-s="${i}:${k}" title="${esc(s.rows.join(" | "))}"><span class="dot"></span>${esc(s.name)}</span>`).join("");
      return `<div class="legend" data-e="${i}">${multi ? `<span class="lgn">${esc(e.name)}:</span>` : ""}${items}</div>`;
    }).join("")}</div>` : "";

    const dutyTxt = (e) => (e.totalBase > 0 ? esc(formatPct((e.totalOn / e.totalBase) * 100, c.duty_cycle_decimals)) : "–");
    const rangeSummary = (e, i) => {
      const items = this._rangeKeys(e.ec).filter((k) => k !== "unav" && e.totalMs[k] > 0).map((k) => {
        const idx = this._stateIdx(e.ec, k);
        return `<span class="sitem" data-s="${i}:${idx}" title="${esc(`${this._t("avg")}: ${formatDuration(e.totalMs[k] / e.days, c.total_format)}`)}"><span class="dot"></span>${esc(this._clsText(e.ec, k))} <b>${esc(formatDuration(e.totalMs[k], c.total_format))}</b></span>`;
      }).join("");
      const duty = e.ec._dutyKeys.length
        ? ` · <span class="sitem" title="${esc(this._t("duty"))} ${esc(basisTxt)}">${esc(this._t("duty"))}: <b>${dutyTxt(e)}</b></span>` : "";
      return `<div class="srow rng" data-e="${i}">${multi ? `<span class="nm">${esc(e.name)}</span>` : ""}${esc(this._t("total"))} (${e.days} ${esc(this._t("days"))}):${items}${duty}</div>`;
    };
    const onOffSummary = (e, i) => `
        <div class="srow" data-e="${i}"><span class="dot"></span>${multi ? `<span class="nm">${esc(e.name)}</span>` : ""}
        ${esc(this._t("total"))} (${e.days} ${esc(this._t("days"))}): <b>${esc(formatDuration(e.totalOn, c.total_format))}</b>
        · ${esc(this._t("avg"))}: <b>${esc(formatDuration(e.totalOn / e.days, c.total_format))}</b>
        · <span title="${esc(this._t("duty"))} ${esc(basisTxt)}">${dutyTxt(e)}</span></div>`;
    const summaryHtml = c.show_summary && this._history ? `<div class="summary">${ents.map((e, i) =>
      (e.days > 0 ? (e.ec._bands ? rangeSummary(e, i) : onOffSummary(e, i)) : "")).join("")}</div>` : "";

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
        .legends { margin:-2px 0 10px; }
        .legend { display:flex; flex-wrap:wrap; gap:4px 12px; font-size:12px; color: var(--secondary-text-color); }
        .legend + .legend { margin-top:3px; }
        .legend .lg { display:inline-flex; align-items:center; gap:5px; white-space:nowrap; }
        .legend .lgn { color: var(--primary-text-color); font-weight:500; }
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
        .blk.bg .v { color: var(--secondary-text-color); text-shadow: none; }
        .dot { box-shadow: 0 0 0 1px var(--divider-color, rgba(127,127,127,.35)); }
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

const E_FIELDS = ["entity", "name", "color", "icon", "show_value", "show_on_duration", "show_off_duration", "min_duration", "bridge_unavailable"];
const _has = (v) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length);
const _clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const DEFAULT_MULTI = {
  below: { status: "Low" },
  ranges: [{ min: 0, max: 100, status: "Normal" }],
  above: { status: "High" },
};

function _entList(cfg) {
  const raw = Array.isArray(cfg.entities) ? cfg.entities : cfg.entity ? [cfg.entity] : [];
  return raw.slice(0, MAX_ENTITIES).map((e) => (typeof e === "string" ? { entity: e } : { ...(e || {}) }));
}
/** Card mode as the card resolves it (explicit mode, or a 2026.12 entity with display_mode: multi_range). */
function cardMode(cfg) {
  if (CARD_MODES.includes(cfg.mode)) return cfg.mode;
  return _entList(cfg).some((e) => (e.display_mode ?? cfg.display_mode) === "multi_range") ? "multi_range" : "timeline";
}
/** Timeline entity mode: explicit on_off / single_range, or legacy on_above -> single_range. */
function inferMode(e, cfg) {
  const m = e.display_mode ?? cfg.display_mode;
  if (m === "on_off" || m === "single_range") return m;
  return _has(e.threshold) || _has(e.on_above ?? cfg.on_above) ? "single_range" : "on_off";
}
/** Range settings: card level first, then entity 1 (2026.12 layout), then defaults. */
function multiSource(cfg) {
  const e = _entList(cfg)[0] || {};
  const out = {};
  for (const k of MULTI_KEYS) {
    const v = cfg[k] !== undefined ? cfg[k] : e[k];
    if (v !== undefined) out[k] = _clone(v);
  }
  if (!Array.isArray(out.ranges) || !out.ranges.length) Object.assign(out, _clone(DEFAULT_MULTI));
  out.ranges = out.ranges.slice(0, MAX_RANGES).map((r) => (r && typeof r === "object" ? r : {}));
  return out;
}
/** Unique statuses (first spelling wins), in row order: below, ranges, above. */
function multiStatuses(m) {
  const out = [];
  const add = (r, fb) => {
    const n = String((r && r.status) ?? "").trim() || fb;
    if (!out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n);
  };
  add(m.below, "Below range");
  (m.ranges || []).forEach((r, k) => add(r, `Range ${k + 1}`));
  add(m.above, "Above range");
  return out;
}

function toFormData(cfg) {
  const d = { ...cfg };
  const mode = cardMode(cfg);
  d.mode = mode;
  const ents = _entList(cfg);
  delete d.entities; delete d.entity;
  for (const k of MULTI_KEYS) delete d[k];          // edited in the range table, not in ha-form
  for (let i = 0; i < MAX_ENTITIES; i++) {
    const e = ents[i] || {};
    const p = `e${i + 1}_`;
    const set = (k, v) => { if (v !== undefined && v !== null) d[p + k] = v; };
    for (const f of E_FIELDS) set(f, e[f]);
    if (!e.entity || mode !== "timeline") continue;
    const em = inferMode(e, cfg);
    set("display_mode", em);
    set("on_states", e.on_states); set("off_states", e.off_states); set("invert", e.invert);
    if (em === "single_range") {
      const t = _has(e.threshold) ? e.threshold : e.on_above ?? cfg.on_above;
      if (_has(t)) set("threshold", Number(t));
      set("threshold_op", e.threshold_op ?? ">");
      set("on_when", _has(e.on_when) ? String(e.on_when).toLowerCase() : (e.invert ?? cfg.invert) ? "below" : "above");
    }
  }
  return d;
}

/** ha-form data -> YAML config. Range settings come from `prev` (they are edited in the range table). */
function fromFormData(d, prev = {}) {
  const cfg = {};
  for (const [k, v] of Object.entries(d)) {
    if (/^e\d_/.test(k) || MULTI_KEYS.includes(k) || k === "display_mode" || v === undefined || v === "") continue;
    if (k in DEFAULTS && JSON.stringify(v) === JSON.stringify(DEFAULTS[k])) continue; // keep YAML clean
    cfg[k] = v;
  }
  const mode = CARD_MODES.includes(d.mode) ? d.mode : "timeline";
  const ents = [];
  for (let i = 1; i <= (mode === "multi_range" ? 1 : MAX_ENTITIES); i++) {
    const p = `e${i}_`;
    const g = (k) => d[p + k];
    const e = {};
    for (const f of E_FIELDS) if (_has(g(f))) e[f] = g(f);
    if (e.show_value === true) delete e.show_value;
    if (!e.entity) continue;
    if (mode === "timeline") {
      const em = g("display_mode") === "single_range" ? "single_range" : "on_off";
      if (em === "single_range" || _has(cfg.on_above)) e.display_mode = em;
      if (em === "on_off") {
        if (_has(g("on_states"))) e.on_states = g("on_states");
        if (_has(g("off_states"))) e.off_states = g("off_states");
        if (g("invert") === true) e.invert = true;
      } else {
        if (_has(g("threshold"))) e.threshold = Number(g("threshold"));
        if (g("threshold_op") === ">=") e.threshold_op = ">=";
        if (g("on_when") === "below") e.on_when = "below";
      }
    }
    ents.push(e);
  }
  const out = { type: cfg.type, entities: ents };
  for (const [k, v] of Object.entries(cfg)) if (k !== "type") out[k] = v;
  // Range settings live at card level; kept in timeline mode too (ignored there) so switching back restores them.
  const hasPrevMulti = MULTI_KEYS.some((k) => prev[k] !== undefined) ||
    _entList(prev).some((e) => MULTI_KEYS.some((k) => e[k] !== undefined));
  if (mode === "multi_range" || hasPrevMulti) {
    const m = multiSource(prev);
    for (const k of MULTI_KEYS) if (_has(m[k])) out[k] = m[k];
  }
  return out;
}

/** Entity section for ha-form. Timeline: ON/OFF or Single range. Multiple ranges: entity basics only. */
function entitySection(i, e, cfg, labels, mode) {
  const p = `e${i}_`;
  e = e || {};
  const schema = [
    { name: `${p}entity`, required: i === 1, selector: { entity: {} } },
    { type: "grid", name: "", flatten: true, schema: [
      { name: `${p}name`, selector: { text: {} } },
      { name: `${p}icon`, selector: { icon: {} } },
    ] },
  ];
  if (mode === "multi_range") {
    schema.push({ type: "grid", name: "", flatten: true, schema: [
      { name: `${p}min_duration`, selector: { number: { min: 0, max: 86400, step: 1, mode: "box", unit_of_measurement: "s" } } },
      { name: `${p}bridge_unavailable`, selector: { number: { min: 0, max: 3600, step: 1, mode: "box", unit_of_measurement: "s" } } },
    ] });
    return { type: "expandable", name: "", flatten: true, expanded: true, title: "Entity", schema };
  }
  const em = e.entity ? inferMode(e, cfg) : "on_off";
  schema.push({ type: "grid", name: "", flatten: true, schema: [
    { name: `${p}display_mode`, selector: { select: { mode: "dropdown", options: [
      { value: "on_off", label: "ON / OFF (state mapping)" },
      { value: "single_range", label: "Single range (threshold)" }] } } },
    { name: `${p}min_duration`, selector: { number: { min: 0, max: 86400, step: 1, mode: "box", unit_of_measurement: "s" } } },
    { name: `${p}bridge_unavailable`, selector: { number: { min: 0, max: 3600, step: 1, mode: "box", unit_of_measurement: "s" } } },
  ] });
  if (em === "on_off") {
    schema.push(
      { name: `${p}on_states`, selector: { select: { multiple: true, custom_value: true, options: DEFAULT_ON_STATES } } },
      { name: `${p}off_states`, selector: { select: { multiple: true, custom_value: true, options: ["unavailable", "unknown"] } } },
      { type: "grid", name: "", flatten: true, schema: [
        { name: `${p}color`, selector: { text: {} } },
        { name: `${p}invert`, selector: { boolean: {} } },
      ] });
  } else {
    schema.push(
      { type: "grid", name: "", flatten: true, schema: [
        { name: `${p}threshold_op`, selector: { select: { mode: "dropdown", options: [
          { value: ">", label: "Value > threshold" }, { value: ">=", label: "Value ≥ threshold" }] } } },
        { name: `${p}threshold`, selector: { number: { mode: "box", step: "any" } } },
        { name: `${p}on_when`, selector: { select: { mode: "dropdown", options: [
          { value: "above", label: "Above ⇒ ON (below ⇒ OFF)" }, { value: "below", label: "Below ⇒ ON (above ⇒ OFF)" }] } } },
      ] },
      { name: `${p}color`, selector: { text: {} } });
  }
  labels[`${p}color`] = "ON color (CSS, e.g. #2196f3)";
  return { type: "expandable", name: "", flatten: true, expanded: i === 1, title: `Entity ${i}${i > 1 ? " (optional)" : ""}`, schema };
}

/** Editor schemas: `top` (title, mode, entities) and `bottom` (general settings); the range table sits between. */
function buildSchemas(cfg, labels = {}) {
  const mode = cardMode(cfg || {});
  const ents = _entList(cfg || {});
  const top = [
    { name: "title", selector: { text: {} } },
    { name: "mode", selector: { select: { mode: "dropdown", options: [
      { value: "timeline", label: "Timeline – up to 3 ON/OFF entities" },
      { value: "multi_range", label: "Multiple ranges – 1 numeric entity" }] } } },
  ];
  if (mode === "multi_range") top.push(entitySection(1, ents[0], cfg, labels, mode));
  else for (let i = 1; i <= MAX_ENTITIES; i++) top.push(entitySection(i, ents[i - 1], cfg, labels, mode));
  const bottom = [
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
      { name: "show_legend", selector: { boolean: {} } },
      { name: "show_hours", selector: { boolean: {} } },
      { name: "show_now", selector: { boolean: {} } },
      { name: "show_unavailable", selector: { boolean: {} } },
    ] },
    { name: "order", selector: { select: { mode: "dropdown", options: [
      { value: "newest_first", label: "Newest first" }, { value: "oldest_first", label: "Oldest first" }] } } },
    { type: "expandable", name: "", flatten: true, title: "Defaults for all entities", schema: [
      { name: "on_states", selector: { select: { multiple: true, custom_value: true, options: DEFAULT_ON_STATES } } },
      { name: "off_states", selector: { select: { multiple: true, custom_value: true, options: ["unavailable", "unknown"] } } },
      { name: "invert", selector: { boolean: {} } },
      { name: "min_duration", selector: { number: { min: 0, max: 86400, step: 1, mode: "box", unit_of_measurement: "s" } } },
      { name: "bridge_unavailable", selector: { number: { min: 0, max: 3600, step: 1, mode: "box", unit_of_measurement: "s" } } },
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
  return { top, bottom };
}
function buildSchema(cfg, labels = {}) { const s = buildSchemas(cfg, labels); return [...s.top, ...s.bottom]; }

const LABELS = {
  title: "Title", mode: "Card mode", day_start: "Day start", day_end: "Day end (≤ start = next day)",
  partial_day: "Partial day (end later than start, same day)", days: "Days (1–10)",
  include_today: "Include current day", order: "Order", show_state: "Show current state",
  state_display: "Current state text", show_value: "Show value for numeric entities",
  show_on_duration: "Show how long it has been ON / in its status", show_off_duration: "Show how long it has been OFF",
  show_total: "Total on-time (right)", total_format: "Total format",
  running_indicator: "Running indicator (current day, entity ON)",
  show_duty_cycle: "Duty cycle % (right of total)", duty_cycle_basis: "Duty cycle basis",
  duty_cycle_decimals: "Duty cycle decimals (0–2)",
  show_block_values: "Duration inside bars (if it fits)",
  show_summary: "Summary footer", show_legend: "Legend (multiple ranges)", show_hours: "Hour axis",
  show_now: "'Now' marker", show_unavailable: "Hatch unavailable",
  on_states: "States = ON", off_states: "States mapped to OFF",
  invert: "Invert (count OFF)", off_color: "OFF bar color", unavailable_color: "Unavailable color",
  row_height: "Bar height px (0 = auto)", hour_step: "Hour step (0 = auto)",
  refresh_interval: "History refresh (s)", time_zone: "Time zone",
  entity: "Entity", name: "Name", icon: "Icon", color: "Color (CSS, e.g. #2196f3)",
  display_mode: "Display mode", min_duration: "Min. duration (s, shorter changes are merged)",
  bridge_unavailable: "Bridge unavailable gaps shorter than (s, 0 = off)",
  threshold_op: "Condition", threshold: "Threshold", on_when: "Status",
};

const RT_STYLE = `
.stc-rt { margin: 4px 0 16px; padding: 12px; border: 1px solid var(--divider-color, #ddd); border-radius: 12px; }
.stc-rt .hd { font-size: 15px; font-weight: 500; margin: 0 0 4px; }
.stc-rt .sub { font-size: 12px; color: var(--secondary-text-color); margin: 0 0 8px; }
.stc-rt .row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 7px 0;
  border-bottom: 1px dashed var(--divider-color, #ddd); }
.stc-rt .tag { min-width: 64px; font-size: 12px; font-weight: 500; color: var(--secondary-text-color); }
.stc-rt input, .stc-rt select { font: inherit; font-size: 14px; color: var(--primary-text-color);
  background: var(--card-background-color, var(--primary-background-color, #fff));
  border: 1px solid var(--divider-color, #ccc); border-radius: 6px; padding: 5px 6px; box-sizing: border-box; min-width: 0; }
.stc-rt input[type=number] { width: 86px; }
.stc-rt input[type=text] { width: 130px; }
.stc-rt input[type=color] { width: 38px; height: 32px; padding: 2px; cursor: pointer; }
.stc-rt input[type=color]:disabled { opacity: .45; cursor: not-allowed; }
.stc-rt input:focus-visible, .stc-rt select:focus-visible, .stc-rt button:focus-visible {
  outline: 2px solid var(--primary-color, #03a9f4); outline-offset: 1px; }
.stc-rt .x { font-weight: 600; padding: 0 2px; }
.stc-rt .auto { font-size: 13px; padding: 5px 8px; border-radius: 6px; white-space: nowrap;
  background: var(--secondary-background-color, rgba(127,127,127,.12)); font-variant-numeric: tabular-nums; }
.stc-rt .arr { color: var(--secondary-text-color); font-weight: 600; }
.stc-rt button { font: inherit; font-size: 13px; cursor: pointer; border-radius: 6px; padding: 5px 12px;
  border: 1px solid var(--divider-color, #ccc); background: transparent; color: var(--primary-color, #03a9f4); }
.stc-rt button:disabled { opacity: .45; cursor: not-allowed; }
.stc-rt button.rm { color: var(--error-color, #db4437); padding: 4px 9px; }
.stc-rt .add { margin-top: 10px; }
.stc-rt .duty { margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--divider-color, #ddd); }
.stc-rt .duty .opts { display: flex; flex-wrap: wrap; gap: 6px 16px; margin-top: 6px; font-size: 14px; }
.stc-rt .duty label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
.stc-rt label.bgc { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--secondary-text-color); cursor: pointer; }
`;

/** Small DOM helper: never uses innerHTML, all text goes through textContent / value. */
function _el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked" || k === "disabled") n[k] = v;
    else n.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) n.append(c);
  return n;
}
/** #rgb / #rrggbb -> #rrggbb, anything else -> null (the native color input only takes hex). */
function _toHex(v) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(s);
  return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase() : null;
}

class StatusTimelineCardEditor extends HTMLElement {
  setConfig(config) {
    // Ignore the echo of our own config-changed event (keeps focus in the range table).
    if (this._lastSent && JSON.stringify(config) === this._lastSent) return;
    this._config = config;
    this._m = null;
    this._render();
  }
  set hass(hass) {
    this._hass = hass;
    if (this._formTop) { this._formTop.hass = hass; this._formBottom.hass = hass; } else this._render();
  }

  _render() {
    if (!this._config || !this._hass) return;
    if (!this._formTop) {
      this.append(_el("style", { text: RT_STYLE }));
      this._warn = _el("ha-alert", { "alert-type": "error", style: "display:none;margin-bottom:8px" });
      this._note = _el("ha-alert", { "alert-type": "info", style: "display:none;margin-bottom:8px" });
      this._formTop = document.createElement("ha-form");
      this._rt = _el("div", { class: "stc-rt" });
      this._formBottom = document.createElement("ha-form");
      for (const f of [this._formTop, this._formBottom]) {
        f.computeLabel = (s) => this._labels?.[s.name] ?? LABELS[s.name.replace(/^e\d_/, "")] ?? s.name;
        f.addEventListener("value-changed", (ev) => this._onFormChange(ev));
      }
      this.append(this._warn, this._note, this._formTop, this._rt, this._formBottom);
    }
    this._formTop.hass = this._hass;
    this._formBottom.hass = this._hass;
    this._refreshForms();
    this._buildRangeTable();
    this._validate();
  }

  _onFormChange(ev) {
    ev.stopPropagation();
    const before = cardMode(this._config);
    const cfg = fromFormData({ ...ev.detail.value }, this._config);
    this._config = cfg;
    this._send();
    this._refreshForms();
    if (cardMode(cfg) !== before) { this._m = null; this._buildRangeTable(); }
    this._validate();
  }

  _send() {
    this._lastSent = JSON.stringify(this._config);
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._config }, bubbles: true, composed: true }));
  }

  _refreshForms() {
    this._labels = {};
    const { top, bottom } = buildSchemas(this._config, this._labels);
    const data = { ...DEFAULTS, ...toFormData(this._config) };
    this._formTop.schema = top; this._formTop.data = data;
    this._formBottom.schema = bottom; this._formBottom.data = data;
  }

  /* ---------------- range table (multi_range mode) ---------------- */

  _buildRangeTable() {
    const host = this._rt;
    host.replaceChildren();
    if (cardMode(this._config) !== "multi_range") { host.style.display = "none"; return; }
    host.style.display = "";
    if (!this._m) this._m = multiSource(this._config);
    const m = this._m;
    this._rows = [];
    const dl = _el("datalist", { id: "stc-status-options" }, _el("option", { value: "ON" }), _el("option", { value: "OFF" }));
    host.append(dl,
      _el("div", { class: "hd", text: "Ranges" }),
      _el("div", { class: "sub", text: "Each range starts where the previous one ends. Status can be ON, OFF or any text; rows with the same status share the color of the first one." }));

    const num = (val, label, set) => _el("input", { type: "number", step: "any", value: _has(val) ? String(val) : "", "aria-label": label,
      onchange: (ev) => { const t = ev.target.value.trim(); const n = Number(t); if (t === "") set(undefined); else if (Number.isFinite(n)) set(n); else return; this._commit(); } });
    const op = (val, label, set) => {
      const s = _el("select", { "aria-label": label, onchange: (ev) => { set(ev.target.value); this._commit(); } },
        _el("option", { value: "<", text: "<" }), _el("option", { value: "<=", text: "≤" }));
      s.value = val === "<=" ? "<=" : "<";
      return s;
    };
    const statusIn = (row, fb, label) => _el("input", { type: "text", list: "stc-status-options", value: row.status ?? "", placeholder: fb, "aria-label": label,
      onchange: (ev) => { const v = ev.target.value.trim(); if (v) row.status = v; else delete row.status; this._commit(true); } });
    const colorIn = (row, k, label) => _el("input", { type: "color", value: _toHex(resolveStatusColor(row.color)) || RANGE_PALETTE[k % RANGE_PALETTE.length], "aria-label": label,
      onchange: (ev) => { row.color = ev.target.value; this._commit(); } });
    const isBg = (row) => ["background", "transparent"].includes(String(row.color ?? "").trim().toLowerCase());
    const addRow = (key, row, fb, kids) => {
      const st = statusIn(row, fb, `${fb} status`);
      const col = colorIn(row, this._rows.length, `${fb} color`);
      const bgc = _el("input", { type: "checkbox", checked: isBg(row), "aria-label": `${fb}: background color`,
        onchange: (ev) => { if (ev.target.checked) row.color = "background"; else row.color = col.value; this._commit(); } });
      this._rows.push({ key, row, fb, col, bgc, isBg });
      host.append(_el("div", { class: "row" }, ...kids, _el("span", { class: "arr", text: "⇒" }), st, col,
        _el("label", { class: "bgc", title: "Draw this status like the empty bar (background color)" }, bgc, document.createTextNode("Background"))));
    };

    m.below = m.below && typeof m.below === "object" ? m.below : {};
    m.above = m.above && typeof m.above === "object" ? m.above : {};
    addRow("below", m.below, "Below range", [_el("span", { class: "tag", text: "Below" }), _el("span", { class: "auto", "data-auto": "below" })]);
    m.ranges.forEach((r, k) => {
      const kids = [_el("span", { class: "tag", text: `Range ${k + 1}` })];
      if (k === 0) {
        kids.push(num(r.min, "Range 1 min", (v) => { if (v === undefined) delete r.min; else r.min = v; }),
          op(r.min_op ?? "<=", "Range 1 min operator", (v) => { if (v === "<") r.min_op = "<"; else delete r.min_op; }));
      } else {
        kids.push(_el("span", { class: "auto", "data-auto": `r${k}` }));
      }
      kids.push(_el("span", { class: "x", text: "x" }),
        op(r.max_op ?? "<", `Range ${k + 1} max operator`, (v) => { if (v === "<=") r.max_op = "<="; else delete r.max_op; }),
        num(r.max, `Range ${k + 1} max`, (v) => { if (v === undefined) delete r.max; else r.max = v; }));
      addRow(`r${k}`, r, `Range ${k + 1}`, kids);
      if (m.ranges.length > 1) {
        host.lastChild.append(_el("button", { type: "button", class: "rm", text: "✕", title: `Remove range ${k + 1}`, "aria-label": `Remove range ${k + 1}`,
          onclick: () => this._removeRange(k) }));
      }
    });
    addRow("above", m.above, "Above range", [_el("span", { class: "tag", text: "Above" }), _el("span", { class: "auto", "data-auto": "above" })]);
    host.append(_el("button", { type: "button", class: "add", text: "+ Add range", disabled: m.ranges.length >= MAX_RANGES,
      title: `Up to ${MAX_RANGES} ranges`, onclick: () => this._addRange() }));
    this._dutyHost = _el("div", { class: "duty" });
    host.append(this._dutyHost);
    this._updateAuto();
    this._buildDuty();
  }

  /** Recomputes the read-only limit texts and the shared-color state without rebuilding inputs. */
  _updateAuto() {
    const m = this._m;
    const f = (v) => (_has(v) && Number.isFinite(Number(v)) ? String(Number(v)) : "?");
    const set = (key, txt) => { const n = this._rt.querySelector(`[data-auto="${key}"]`); if (n) n.textContent = txt; };
    const r0 = m.ranges[0] || {};
    set("below", `x ${(r0.min_op ?? "<=") === "<" ? "≤" : "<"} ${f(r0.min)}`);
    m.ranges.forEach((r, k) => {
      if (k === 0) return;
      const p = m.ranges[k - 1];
      set(`r${k}`, `${f(p.max)} ${(p.max_op ?? "<") === "<=" ? "<" : "≤"}`);
    });
    const last = m.ranges[m.ranges.length - 1] || {};
    set("above", `x ${(last.max_op ?? "<") === "<=" ? ">" : "≥"} ${f(last.max)}`);
    // Same status -> same color: later rows show (and cannot change) the first row's color
    const firstOf = {};
    for (const r of this._rows) {
      const name = (String(r.row.status ?? "").trim() || r.fb).toLowerCase();
      const owner = firstOf[name];
      if (owner) {
        r.col.disabled = true; r.bgc.disabled = true;
        r.col.value = owner.col.value; r.bgc.checked = owner.bgc.checked;
        r.col.title = `Same status as ${owner.fb}: uses its color`;
      } else {
        firstOf[name] = r;
        r.bgc.disabled = false;
        r.col.disabled = r.isBg(r.row);
        r.col.title = r.col.disabled ? "Background color selected" : "";
      }
    }
  }

  _buildDuty() {
    const host = this._dutyHost;
    if (!host) return;
    const m = this._m;
    const statuses = multiStatuses(m);
    const sel = toList(m.duty_states, []);
    host.replaceChildren(_el("div", { class: "hd", text: "Duty cycle (optional)" }),
      _el("div", { class: "sub", text: "Statuses counted as ON for the total, duty cycle and running indicator. None selected = no duty cycle." }));
    const opts = _el("div", { class: "opts" });
    for (const s of statuses) {
      const cb = _el("input", { type: "checkbox", checked: sel.includes(s.toLowerCase()), onchange: () => {
        const chosen = [...opts.querySelectorAll("input")].filter((x) => x.checked).map((x) => x.dataset.s);
        if (chosen.length) m.duty_states = chosen; else delete m.duty_states;
        this._commit(false, false);
      } });
      cb.dataset.s = s;
      opts.append(_el("label", {}, cb, document.createTextNode(s)));
    }
    host.append(opts);
  }

  _addRange() {
    const m = this._m;
    if (m.ranges.length >= MAX_RANGES) return;
    const last = m.ranges[m.ranges.length - 1] || {};
    const prevEdge = m.ranges.length > 1 ? m.ranges[m.ranges.length - 2].max : last.min;
    const step = Number.isFinite(last.max - prevEdge) && last.max > prevEdge ? last.max - prevEdge : 10;
    m.ranges.push({ ...(Number.isFinite(last.max) ? { max: last.max + step } : {}), status: `Range ${m.ranges.length + 1}` });
    this._buildRangeTable();
    this._commit(true);
  }

  _removeRange(k) {
    const m = this._m;
    if (m.ranges.length <= 1) return;
    if (k === 0) {   // the next range becomes range 1 and keeps the start of the removed one
      const next = m.ranges[1];
      if (_has(m.ranges[0].min)) next.min = m.ranges[0].min;
      if (m.ranges[0].min_op === "<") next.min_op = "<"; else delete next.min_op;
    }
    m.ranges.splice(k, 1);
    m.ranges.forEach((r, j) => { if (j > 0) { delete r.min; delete r.min_op; } });
    this._buildRangeTable();
    this._commit(true);
  }

  /** Writes the range table into the config (card level) and notifies Home Assistant. */
  _commit(statusesChanged = false, rebuildDuty = true) {
    const m = this._m;
    if (statusesChanged && m.duty_states) {   // drop duty statuses that no longer exist
      const known = multiStatuses(m).map((x) => x.toLowerCase());
      const list = Array.isArray(m.duty_states) ? m.duty_states : String(m.duty_states).split(",");
      const kept = list.map((s) => String(s).trim()).filter((s) => s && known.includes(s.toLowerCase()));
      if (kept.length) m.duty_states = kept; else delete m.duty_states;
    }
    const cfg = { ...this._config, mode: "multi_range" };
    for (const k of MULTI_KEYS) {
      const v = _clone(m[k]);
      if (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length) delete cfg[k];
      else if (_has(v)) cfg[k] = v; else delete cfg[k];
    }
    // 2026.12 layout: range keys and display_mode under the entity -> moved to card level
    cfg.entities = _entList(cfg).slice(0, 1).map((e) => {
      const o = { ...e };
      for (const k of [...MULTI_KEYS, "display_mode"]) delete o[k];
      return o;
    });
    delete cfg.entity;
    this._config = cfg;
    this._send();
    this._updateAuto();
    if (rebuildDuty && statusesChanged) this._buildDuty();
    this._validate();
  }

  _validate() {
    if (!this._warn) return;
    const msgs = [], notes = [];
    try {
      const c = resolveConfig(this._config);
      for (const e of c._entities) notes.push(...(e._notes || []));
    } catch (err) {
      msgs.push(err.message);
    }
    const bad = invalidColors(this._config);
    if (bad.length) msgs.push(`Invalid color (ignored, default used): ${bad.join(", ")}. Use e.g. #2196f3, red, rgb(33,150,243) or var(--accent-color).`);
    this._warn.textContent = msgs.join(" ");   // textContent: never parsed as HTML
    this._warn.style.display = msgs.length ? "block" : "none";
    this._note.textContent = notes.join(" ");
    this._note.style.display = notes.length ? "block" : "none";
  }
}

StatusTimelineCard._helpers = {
  parseTime, validateWindow, computeRows, classify, isRemapped, isNumericRule, buildIntervals, clipToWindow,
  currentPeriod, dutyCycle, formatPct, formatDuration, formatElapsed, normalizeEntities, toFormData, fromFormData,
  sanitizeColor, invalidColors, prepareEntityMode, parseMultiRange, classifyMulti, bandText, smoothIntervals,
  resolveStatusColor, buildSchema, resolveConfig, cardMode, multiSource, bridgeUnavailable,
};

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, StatusTimelineCard);
  customElements.define(EDITOR_TAG, StatusTimelineCardEditor);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: CARD_TAG,
    name: "Status Timeline Card",
    description: "Daily timelines: up to 3 ON/OFF entities (state mapping or threshold) with total and duty cycle, or one entity split into colored ranges.",
    preview: true,
    documentationURL: "https://github.com/Gaudi111/status-timeline-card",
  });
  console.info(`%c STATUS-TIMELINE-CARD %c ${CARD_VERSION} `,
    "color:white;background:#03a9f4;font-weight:700", "color:#03a9f4;background:white;font-weight:700");
}
