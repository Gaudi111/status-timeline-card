# Changelog

Versioning scheme:
- **`YYYY.MM`** for the first release of a month (e.g. `2026.11`).
- **`YYYY.MM.S`** for later releases in the same month (e.g. `2026.11.1`, `2026.11.2`).

GitHub releases use the same number (HACS / Marketplace read them).
Releases up to `2026.10.6` used `YYYY.MM.S` from the first release of the month and are kept unchanged.

## 2026.12.2

### Fixed
- **Status badge time didn't match the bar.** A 2-second Unavailable gap (e.g. a sensor reconnect) split one period in two: the bar looked continuous, but the badge counted only from the gap.

### Added
- **`bridge_unavailable`** (seconds, default `60`, card-wide or per entity, both modes): Unavailable gaps shorter than this are absorbed into the state before them, so the bar, its labels, the badge, totals and duty cycle all see one period. Longer outages are still shown hatched. `0` turns it off (2026.12.1 behaviour).
- **`background` color** for multiple-ranges statuses: draws the status like the empty bar (theme background), e.g. for OFF. Its chip badge and bar labels use neutral text colors so they stay readable.
- Range table: **Background** checkbox next to each color picker (the picker can't choose transparent).

### Changed
- Legend and summary color dots have a thin outline, so background / transparent statuses stay visible.

## 2026.12.1

### Changed
- **Card mode** (`mode`): `timeline` (default) or `multi_range`.
  - `timeline`: up to 3 entities, each ON / OFF by state mapping (`display_mode: on_off`) or by a single threshold (`display_mode: single_range`). Total, duty cycle and running indicator as before.
  - `multi_range`: one numeric entity split into *below*, 1–4 adjacent ranges and *above*, each with a status and color. `below`, `ranges`, `above` and `duty_states` are set at card level.
- Multiple ranges is no longer a per-entity `display_mode` in a timeline. 2026.12 configs with a single `display_mode: multi_range` entity keep working; the visual editor moves their range settings to card level on the first edit.
- Default bar height in `multi_range` mode is 24 px.

### Added
- **Range table in the visual editor**: one compact row per range with number boxes, `<` / `≤` operators, status and a color picker, e.g. `[5] [≤] x [≤] [150] ⇒ Running ■`.
  - Range 2–4 start automatically where the previous range ends (shown read-only, e.g. `150 <`); *Below* and *Above* limits are shown automatically too.
  - **+ Add range** (up to 4) and **✕** to remove a range. Removing range 1 keeps its start on the next range.
  - Status suggestions `ON` / `OFF`, any text allowed. Rows with the same status show the color of the first one (locked).
  - Duty cycle: checkboxes with the defined statuses; none selected = no duty cycle.
- Validation messages for the whole card in the editor (same checks as the card).

### Fixed
- Range rows were rendered by the standard form as one full-width field per value, instead of one row per range.

## 2026.12

### Added
- **Display mode per entity** (`display_mode`): `on_off`, `single_range` or `multi_range`. Modes can be mixed on one card.
- **Single range** (numeric): `threshold`, `threshold_op` (`>` default, or `>=`) and `on_when` (`above` default, or `below`). Duty cycle counts ON time.
- **Multiple ranges** (numeric): a *below* status, 1–4 adjacent ranges, and an *above* status.
  - Only range 1 has a `min`. Each later range starts where the previous one ends, and the value at a limit goes to the other side of the operator chosen, so there are no gaps or overlaps.
  - Operators `<` / `<=` per limit. Gaps, empty ranges and more than 4 ranges are rejected with a clear message.
  - Each row has a status (`ON`, `OFF` or any text) and a color. Rows with the same status (case-insensitive) share one color (the first one defined), one legend entry and one total.
  - Optional duty cycle: `duty_states` lists the statuses counted as ON for total, duty cycle and the running indicator. Without it, the entity has no total or duty cycle.
  - Legend (`show_legend`), status chip with time in the current status, per-status bar tooltip and summary totals.
  - Colors accept CSS colors or Home Assistant theme color names (`red`, `primary`, …) from the visual editor's color selector.
- **`min_duration`** (seconds, per entity or card-wide, default `0`): changes shorter than this are merged into the neighbouring state. Unavailable periods are never merged, and the current period is always kept.
- **Visual editor**: the entity section shows only the fields for the selected mode. Multiple ranges have a *Number of ranges* selector (1–4) and labels that show each row's limits (e.g. *Range 2: 150 < x … max*). Same-status adjacent rows show an info note.

### Changed
- `on_above` / `invert` keep working and are treated as Single range. The visual editor saves them as `threshold` / `on_when`.
- `on_above` is no longer in *Defaults for all entities* in the visual editor (it is set per entity under Single range); it is still accepted in YAML.
- Text states are only mapped in ON/OFF mode; range modes are numeric (non-numeric states are shown as unavailable).

## 2026.11.2
### Added
- **ON / OFF duration in the state chip**: the status badge shows how long the entity has been in its current
  state, e.g. `On · 2h 15m`. Tooltip shows the start time (`On since 09:37 (2h 15m)`).
  - `show_on_duration` (default `true`) and `show_off_duration` (default `false`), selectable independently,
    card-wide (visual editor) or per entity (YAML).
  - Calculated from the classified history, so numeric threshold sensors show the time since the threshold was
    crossed, not since the last value change. OFF-mapped states (`off_states`) count as OFF.
  - Shown as `≥ 3d 4h` when the period started before the loaded history.
- **Running indicator** for the current day when the entity is ON (its total is increasing):
  `running_indicator: box` (default, total in a rounded box in the entity color), `badge` (small `ON` pill left of
  the total) or `none`. Tooltip: *Running – total is increasing*.
### Changed
- Total column widened slightly when a running indicator is enabled.
- Durations and running indicator refresh every minute.

## 2026.11.1
### Security
- **Color options can no longer inject markup or CSS** (reported in the HACS default-repository review).
  - New `sanitizeColor()`: accepts `[r, g, b]` (clamped integers) or a CSS color string; strings containing
    `; { } < > " ' \` `` ` `` `@` or line breaks are rejected, and the value must pass `CSS.supports("color", …)`
    (allow-list regex fallback when `CSS.supports` is unavailable).
  - Invalid `color`, `on_color`, `off_color` and `unavailable_color` values are ignored with a console warning and the default is used.
  - Colors are no longer interpolated into HTML or the `<style>` block: they are applied after rendering with
    `element.style.setProperty("--c" | "--stc-off" | "--stc-un", value)`.
  - Duty-cycle width (`--p`), bar height (`--stc-h`) and grid rows are also applied via the CSSOM from validated numbers.
  - Visual editor shows an alert for invalid colors (rendered with `textContent`).
### Changed
- README: new *Colors* section with accepted formats.

## 2026.11
### Added
- README: "Open in HACS / Marketplace" button and installation steps for the Home Assistant Marketplace (2026.11+) and the HACS store.
- README: **Screenshots** section (on/off entity and numeric entity examples).
### Changed
- Versioning moved to `YYYY.MM` / `YYYY.MM.S`.
- README installation section reordered: Marketplace / HACS first, custom repository and manual install as alternatives.
### Removed
- Mock-up preview image (`images/preview.png`, `images/preview.svg`); replaced by real screenshots.

## 2026.10.6
### Added
- Numeric threshold entities show their current value in the state chip: `Heater │ 152.3 W │ On`.
- Chip tooltip explains the rule, e.g. `152.3 W > 10 W (threshold) → On`.
- `show_value` option (card default `true`, overridable per entity).
### Changed
- For threshold entities the status badge is always the evaluated On / Off (independent of `state_display`).
- If the state is non-numeric (e.g. `unavailable`), the chip shows only the status, following `off_states`.

## 2026.10.5
### Fixed
- `LICENSE` recreated from GitHub's MIT template so the license is detected (HACS license check).

## 2026.10.4
### Added
- Duty cycle column right of each bar's total, with a thin proportional color bar and breakdown tooltip.
- `show_duty_cycle`, `duty_cycle_basis` (`elapsed` | `window` | `available`), `duty_cycle_decimals` (0–2).
- Summary footer percentage uses the same duty-cycle basis and decimals.

## 2026.10.3
### Added
- Day window validation (`day_end` later than `day_start` rejected unless `partial_day: true`).
- Row clamping to the next day's start (DST-safe), `state_display` option, `CHANGELOG.md`.
### Changed
- Current-state chips honor the configured mapping (`off_states`, `invert`).
### Breaking
- Configs with `day_end` > `day_start` now need `partial_day: true`.

## 2026.10.2 (formerly 1.1.0)
### Added
- Up to 3 entities with grouped bars and per-entity color, `off_states`, current-state chips,
  in-bar duration labels, per-entity summary, visual editor with one section per entity.

## 2026.10.1 (formerly 1.0.0)
### Added
- Initial release: recorder history of any entity, configurable logical day, 1–10 days, total on-time,
  summary, hour axis, now marker, unavailable hatching, `on_states`, `on_above`, `invert`, time zone / DST aware, ES/EN/PT.
