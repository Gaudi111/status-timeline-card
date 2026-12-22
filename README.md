# Status Timeline Card

[![Open your Home Assistant instance and open this repository in HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Gaudi111&repository=status-timeline-card&category=plugin)

[![GitHub release](https://img.shields.io/github/v/release/Gaudi111/status-timeline-card)](https://github.com/Gaudi111/status-timeline-card/releases)
[![HACS](https://img.shields.io/badge/HACS-Default-41BDF5.svg)](https://hacs.xyz)
[![Validate](https://github.com/Gaudi111/status-timeline-card/actions/workflows/validate.yml/badge.svg)](https://github.com/Gaudi111/status-timeline-card/actions/workflows/validate.yml)

A Home Assistant Lovelace card that shows the recorded history of your entities as **one horizontal bar per day**:

- **Timeline mode**: up to 3 entities with ON / OFF periods, total on-time and duty cycle.
- **Multiple ranges mode**: one numeric entity split into colored statuses (e.g. *Idle / Running / Defrost / Fault*).

Based on the idea and layout of [schedule-timeline-card](https://github.com/andregoncalvespires/schedule-timeline-card) by andregoncalvespires, reworked to read recorded history.

## Screenshots

![On-Off Entity Dashboard Screenshot](images/tv-timeline.png)

![Numeric Entity Dashboard Screenshot](images/fridge-timeline.png)

## What's new in 2026.12.2

- **Fixed:** the status badge time now matches the bar. Short Unavailable gaps (e.g. a 2-second sensor reconnect) are bridged with `bridge_unavailable` (default 60 s) instead of splitting the period.
- **`background` color** for multiple-ranges statuses (e.g. OFF), with a **Background** checkbox in the range table.
- Full history in [CHANGELOG.md](CHANGELOG.md).

## Features

- **Configurable logical day**: `day_start` / `day_end` (e.g. 04:00 → 04:00). Windows crossing midnight and partial windows (e.g. 08:00 → 20:00) are supported.
- **1 to 10 days**, newest or oldest first, optionally excluding the current day.
- **Timeline mode**: up to 3 entities (grouped bars), each ON/OFF by state mapping or by a single threshold.
- **Multiple ranges mode**: one numeric entity split into below, up to 4 adjacent ranges and above, with colored statuses and an optional duty cycle.
- **Total on-time and duty cycle %** per bar, plus a summary footer.
- **How long ON / OFF** (or in the current status) shown in each state chip.
- **Running indicator** on today's total while the entity is ON.
- **Minimum duration** filter to hide short blips, and **bridging** of short Unavailable gaps.
- Hour axis, "now" marker, hatched unavailable periods, tooltips with start → end (duration), durations inside the bars.
- Time zone aware (server or browser time zone, following the user profile), DST safe.
- Visual editor, theme colors, English / Spanish / Portuguese texts.

## Installation

### Home Assistant Marketplace / HACS

1. Click the **Open in HACS** button above, or search for **Status Timeline Card** in HACS (Marketplace from Home Assistant 2026.11).
2. Install it and reload the browser (Ctrl+F5).

### HACS custom repository (until the card is listed in the store)

1. HACS → ⋮ → **Custom repositories**.
2. Add `https://github.com/Gaudi111/status-timeline-card` with category **Dashboard**.
3. Install **Status Timeline Card** and reload the browser (Ctrl+F5).

### Manual

1. Copy `status-timeline-card.js` to `/config/www/`.
2. Settings → Dashboards → ⋮ → **Resources** → add `/local/status-timeline-card.js?v=2026.12.2` as a **JavaScript module**.
3. Reload the browser (Ctrl+F5). Change the `?v=` value after each update.

## Card modes

| `mode` | Entities | Each entity | Duty cycle |
|---|---|---|---|
| `timeline` (default) | 1–3 | `display_mode: on_off` (state mapping) or `single_range` (threshold) | ON time |
| `multi_range` | 1 (numeric) | below + 1–4 adjacent ranges + above, each with a status and color | Optional: `duty_states` |

### Timeline

```yaml
type: custom:status-timeline-card
day_start: "04:00"
day_end: "04:00"
days: 7
entities:
  - entity: switch.water_pump                 # on_off (default)
  - entity: sensor.heater_power
    display_mode: single_range
    threshold: 10                             # ON when power > 10 W
  - entity: sensor.room_temperature
    display_mode: single_range
    threshold: 19
    threshold_op: ">="
    on_when: below                            # ON when temperature < 19
```

- **ON / OFF**: states listed in `on_states` count as ON; states in `off_states` count as OFF (e.g. map `unavailable` to OFF). `invert` counts OFF time instead.
- **Single range**: `threshold` with `threshold_op` (`>` or `>=`) and `on_when` (`above` or `below`).
- `on_above` / `invert` from earlier versions still work and are treated as Single range.

### Multiple ranges

```yaml
type: custom:status-timeline-card
mode: multi_range
entity: sensor.fridge_power
min_duration: 60
below: { status: Idle, color: "#9e9e9e" }                                  # x < 5
ranges:
  - { min: 5, max: 150, max_op: "<=", status: Running, color: "#2196f3" }  # 5 ≤ x ≤ 150
  - { max: 260, status: Defrost, color: "#ff5722" }                         # 150 < x < 260
above: { status: Fault, color: "#000000" }                                  # x ≥ 260
duty_states: [Running, Defrost]
```

- Only range 1 has a `min` (`min_op`: `<=` default, or `<`). Each later range starts where the previous one ends, so there are no gaps or overlaps.
- `max_op` is `<` (default) or `<=`. The value exactly at a limit belongs to the side that includes it: `max_op: "<="` puts 150 in range 1, and range 2 starts at `150 <`.
- `status` can be `ON`, `OFF` or any text. Rows with the same status share one color (the first one), one legend entry and one total.
- `duty_states` (optional) lists the statuses counted as ON for the total, duty cycle and running indicator. Without it, there is no total or duty cycle.
- `color: background` draws a status like the empty bar (e.g. OFF); in the editor, tick **Background** next to the color picker. `transparent` also works in YAML.
- Non-numeric states (e.g. `unavailable`) are shown hatched; gaps shorter than `bridge_unavailable` are bridged (see below).

**Visual editor:** choose *Card mode → Multiple ranges*. The range table shows one row per range, `[min] [≤] x [<] [max] ⇒ status ■`, with **+ Add range** (up to 4), **✕** to remove, and duty-cycle checkboxes.

## Short Unavailable gaps

Sensors sometimes drop to `unavailable` for a second or two (Wi-Fi reconnect, integration reload). Without handling, that splits a running period: the bar still looks continuous, but the status badge restarts its timer.

`bridge_unavailable` (seconds, default `60`) absorbs Unavailable gaps shorter than that into the state before them. Longer outages are still shown hatched and excluded from the `available` duty-cycle basis. Set `0` to show every gap. It can be set card-wide or per entity, in both modes.

## Current-state chips

Above the bars, each entity has a chip with its icon, name and current state. Click it to open the entity's more-info dialog.

| `state_display` | Badge text |
|---|---|
| `mapped` (default) | Raw state, unless it was remapped (`off_states`, `invert`) |
| `mapped_only` | Always On / Off |
| `raw` | Raw Home Assistant state |

Numeric threshold entities show their value and status, e.g. `Heater │ 152.3 W │ On`; the tooltip explains the rule (`152.3 W > 10 W (threshold) → On`). In Multiple ranges mode, the badge shows the current status in its color.

The badge can also show how long the entity has been in its current state, e.g. `On · 2h 15m`: `show_on_duration` (default `true`) and `show_off_duration` (default `false`), card-wide or per entity. For threshold entities the time counts from when the threshold was crossed, not from the last value change. If the period started before the loaded history, it is shown as `≥ 3d 4h`.

## Running indicator

While an entity is ON, its total for the current day keeps increasing. `running_indicator` highlights it:

| Value | Look |
|---|---|
| `box` (default) | Total inside a rounded box in the entity color |
| `badge` | Small `ON` pill left of the total |
| `none` | No indicator |

## Duty cycle

The duty cycle is the ON time divided by the considered time:

| `duty_cycle_basis` | Divides by |
|---|---|
| `elapsed` (default) | Time elapsed so far today; the full day for past days |
| `window` | The full day window, also for today |
| `available` | Elapsed time minus unavailable or unrecorded time |

States mapped to OFF count as off time. The summary footer uses the same basis across all displayed days.

## Options

### Card

| Option | Default | Description |
|---|---|---|
| `mode` | `timeline` | `timeline` or `multi_range`. |
| `entity` / `entities` | required | One entity, or a list of up to 3 (timeline). Items can be strings or objects with per-entity options. |
| `title` | – | Card title. |
| `day_start` | `00:00` | Start of the logical day. |
| `day_end` | `00:00` | End of the logical day. Equal to `day_start` = 24 h; earlier = ends the next day. |
| `partial_day` | `false` | Allow `day_end` later than `day_start` (same-day window). |
| `days` | `7` | Days to display (1–10). |
| `include_today` | `true` | `false` = show only completed days. |
| `order` | `newest_first` | `newest_first` or `oldest_first`. |
| `on_states` | on, open, home, playing, heat, cool, heating, cooling, active, detected, true | States counted as ON (case-insensitive). |
| `off_states` | – | States mapped to OFF (e.g. `unavailable`). |
| `invert` | `false` | Count OFF time instead. |
| `below`, `ranges`, `above`, `duty_states` | – | Multiple ranges settings (see Card modes). |
| `min_duration` | `0` | Seconds. Shorter changes are merged into the neighbouring state (unavailable periods are never merged). |
| `bridge_unavailable` | `60` | Seconds. Unavailable gaps shorter than this are absorbed into the previous state; `0` = off. |
| `show_total` | `true` | Total on-time column. |
| `total_format` | `hm` | `hm` (5h 07m) or `decimal` (5.12 h). |
| `running_indicator` | `box` | `box`, `badge` or `none`. |
| `show_duty_cycle` | `true` | Duty cycle column. |
| `duty_cycle_basis` | `elapsed` | `elapsed`, `window` or `available`. |
| `duty_cycle_decimals` | `0` | 0–2. |
| `show_state` | `true` | Current-state chips. |
| `state_display` | `mapped` | `mapped`, `mapped_only` or `raw`. |
| `show_value` | `true` | Show the value of numeric entities in the chip. |
| `show_on_duration` | `true` | Show how long the entity has been ON (or in its status). |
| `show_off_duration` | `false` | Show how long the entity has been OFF. |
| `show_block_values` | `true` | Duration inside the bars, when it fits. |
| `show_summary` | `true` | Summary footer. |
| `show_legend` | `true` | Legend with the status colors (multiple ranges). |
| `show_hours` / `show_now` / `show_unavailable` | `true` | Hour axis, "now" marker, hatched unavailable periods. |
| `hour_step` | `0` (auto) | Hours between axis labels. |
| `row_height` | `0` (auto) | Bar height in px. |
| `refresh_interval` | `300` | Seconds between history reloads (state changes are drawn live). |
| `time_zone` | `auto` | `auto` (user profile), `server` or `local`. |
| `on_color` / `off_color` / `unavailable_color` | theme | Color overrides (see Colors). |

### Per entity (timeline)

| Option | Description |
|---|---|
| `entity` | Entity ID (required). |
| `name` / `icon` / `color` | Overrides for the chip and bars. |
| `display_mode` | `on_off` (default) or `single_range`. |
| `threshold`, `threshold_op`, `on_when` | Single range settings. |
| `on_states`, `off_states`, `invert`, `show_value`, `show_on_duration`, `show_off_duration`, `min_duration`, `bridge_unavailable` | Override the card defaults. |

## Colors

Color options accept:

- Hex: `#2196f3`, `#29f`
- Named colors: `red`, `orange`
- `rgb()` / `hsl()`: `rgb(33,150,243)`
- Theme variables: `var(--accent-color)`
- `[r, g, b]` lists: `[33, 150, 243]`
- Multiple ranges statuses also accept Home Assistant theme color names (`red`, `primary`, …), `background` (same as the empty bar) and `transparent`.

Invalid values are ignored with a console warning and the default color is used.

## Notes

- Data comes from the recorder (`history/history_during_period`); entities excluded from the recorder show no history.
- Time with no recorded history (e.g. before the first record) is shown as unavailable.
- Days are DST safe: a day never overlaps the next day's start.

## License

MIT. See [LICENSE](LICENSE).
