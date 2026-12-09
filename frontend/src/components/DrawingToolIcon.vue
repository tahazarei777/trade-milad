<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <g v-html="iconMarkup" />
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  kind: string
  size?: number
  strokeWidth?: number
}>(), {
  size: 20,
  strokeWidth: 1.6,
})

/**
 * هر آیکون از یک یا چند <path>، <line>، <circle>، <rect> یا <polyline> ساخته می‌شود.
 * سبک: خطوط نازک، بدون fill، مینیمال — دقیقاً شبیه TradingView.
 */
const ICONS: Record<string, string> = {
  // ─── خطوط و روندها ──────────────────────────────────────────
  line: '<path d="M4 20 20 4"/>',
  segment: '<path d="M5 19 19 5"/><circle cx="5" cy="19" r="1.5"/><circle cx="19" cy="5" r="1.5"/>',
  trend_line: '<path d="M3 20 21 4"/><circle cx="4" cy="19" r="1.8"/><circle cx="20" cy="5" r="1.8"/>',
  ray: '<path d="M4 19 20 5"/><path d="M20 5l-3 0m3 0 0 3"/><circle cx="4" cy="19" r="1.8"/>',
  horizontal_ray: '<path d="M4 12h16"/><path d="M20 12l-3-2m3 2-3 2"/><circle cx="4" cy="12" r="1.8"/>',
  horizontal_line: '<path d="M3 12h18"/><circle cx="4" cy="12" r="1.6"/><circle cx="20" cy="12" r="1.6"/>',
  vertical_line: '<path d="M12 3v18"/><circle cx="12" cy="4" r="1.6"/><circle cx="12" cy="20" r="1.6"/>',
  cross_line: '<path d="M3 12h18M12 3v18"/>',

  // ─── اندازه‌گیری ─────────────────────────────────────────────
  measure: '<path d="M4 18 18 4"/><path d="M6 16l2 2m2-4 2 2m2-4 2 2"/><path d="M4 18v2m14-16h2"/>',
  price_range: '<path d="M12 4v16"/><path d="M9 6h6M9 18h6"/><path d="M10 9l2-2 2 2M10 15l2 2 2-2"/>',
  date_range: '<path d="M4 12h16"/><path d="M6 9v6M18 9v6"/><path d="M9 10l-2 2 2 2M15 10l2 2-2 2"/>',
  date_price_range: '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M8 12h8M12 8v8"/>',

  // ─── موقعیت‌های معاملاتی ─────────────────────────────────────
  long_position: '<rect x="4" y="10" width="16" height="9" rx="1"/><path d="M12 4v10"/><path d="m9 7 3-3 3 3"/>',
  short_position: '<rect x="4" y="5" width="16" height="9" rx="1"/><path d="M12 20V10"/><path d="m9 17 3 3 3-3"/>',

  // ─── یادداشت‌گذاری ───────────────────────────────────────────
  text: '<path d="M5 5h14M12 5v14M9 19h6"/>',
  note: '<path d="M4 4h16v12l-4 4H4z"/><path d="M16 16v4l4-4"/>',
  anchored_note: '<path d="M4 4h12v12H4z"/><path d="M16 16l4 4V8h-4"/>',
  callout: '<path d="M3 5h18v10H9l-4 4v-4H3z"/>',
  comment: '<path d="M3 5h18v12H9l-4 4v-4H3z"/><path d="M7 9h10M7 12h6"/>',
  price_label: '<path d="M4 12h10l4-4v8l-4-4"/><path d="M14 8h6M14 16h6"/>',
  price_note: '<path d="M4 5h12v14H4z"/><path d="M16 12h4"/><circle cx="20" cy="12" r="1.5"/>',
  signpost: '<path d="M12 3v18"/><path d="M5 6h10l3 3-3 3H5z"/><path d="M5 15h8"/>',
  flag_mark: '<path d="M5 21V4"/><path d="M5 4h12l-3 4 3 4H5"/>',

  // ─── فیبوناچی و گن ───────────────────────────────────────────
  fib_retracement: '<path d="M3 6h18M3 10h18M3 14h18M3 18h18"/><path d="M3 6h18" stroke-dasharray="2 2"/>',
  trend_based_fib_extension: '<path d="M3 18 21 6"/><path d="M3 10h6M3 14h10M3 6h4"/>',
  fib_channel: '<path d="M3 18 21 6M3 22 21 10M3 14 21 2"/>',
  fib_time_zone: '<path d="M6 3v18M10 3v18M14 3v18M18 3v18"/>',
  fib_circles: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="2"/>',
  fib_spiral: '<path d="M12 12m-1 0a1 1 0 1 1 2 0 2 2 0 1 1-4 0 3 3 0 1 1 6 0 4 4 0 1 1-8 0 5 5 0 1 1 10 0"/>',
  fib_speed_resistance_fan: '<path d="M4 20 20 4M4 20 20 9M4 20 20 14M4 20 20 19"/>',
  fib_speed_resistance_arcs: '<path d="M4 20a16 16 0 0 0 16-16M4 20a12 12 0 0 0 12-12M4 20a8 8 0 0 0 8-8"/>',
  fib_wedge: '<path d="M3 20 21 4M3 20 21 12M3 20 21 20"/>',
  gann_fan: '<path d="M4 20 20 4M4 20 20 9M4 20 20 14M4 20 20 19M4 20 9 4"/>',
  gann_box: '<rect x="4" y="4" width="16" height="16"/><path d="M4 12h16M12 4v16M4 4l16 16M20 4 4 20"/>',
  gann_square: '<rect x="4" y="4" width="16" height="16"/><path d="M4 12h16M12 4v16"/>',
  gann_square_fixed: '<rect x="4" y="4" width="16" height="16"/><path d="M8 4v16M16 4v16M4 8h16M4 16h16"/>',
  pitchfan: '<path d="M4 20 20 4M4 20 20 10M4 20 20 16M4 20 20 22"/>',

  // ─── کانال‌ها و چنگال‌ها ─────────────────────────────────────
  parallel_channel: '<path d="M3 18 21 6M3 22 21 10"/>',
  regression_trend: '<path d="M3 18 21 6"/><path d="M3 18h18" stroke-dasharray="2 2"/>',
  disjoint_channel: '<path d="M3 18 11 10M13 14 21 6M3 22 11 14M13 18 21 10"/>',
  flat_top_bottom: '<path d="M3 6h18M3 18h18M3 6v12M21 6v12"/>',
  pitchfork: '<path d="M4 20 20 4M4 20 20 12M4 20 20 20"/>',
  schiff_pitchfork: '<path d="M6 18 20 4M6 18 20 11M6 18 20 18"/>',
  modified_schiff_pitchfork: '<path d="M8 16 20 4M8 16 20 10M8 16 20 16"/>',
  inside_pitchfork: '<path d="M6 18 18 6M6 18 18 12M6 18 18 18M8 14 16 14"/>',

  // ─── اشکال و فلش‌ها ──────────────────────────────────────────
  rectangle: '<rect x="4" y="6" width="16" height="12" rx="0.5"/>',
  rotated_rectangle: '<path d="M5 15 9 5l10 4-4 10z"/>',
  circle: '<circle cx="12" cy="12" r="8"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6"/>',
  triangle: '<path d="M12 4 21 20H3z"/>',
  arrow: '<path d="M4 20 20 4"/><path d="M20 4h-5m5 0v5"/>',
  arrow_marker: '<path d="M5 19 19 5"/><path d="m19 5-4 0m4 0 0 4"/><circle cx="5" cy="19" r="1.5"/>',
  arrow_mark_up: '<path d="M12 20V4"/><path d="m6 10 6-6 6 6"/>',
  arrow_mark_down: '<path d="M12 4v16"/><path d="m6 14 6 6 6-6"/>',
  brush: '<path d="M8 16c-2-4 2-8 6-6s4 6 0 8c-2 1-5 1-6-2z"/><path d="M16 12l4-4"/>',
  highlighter: '<path d="M4 20h6l10-10-6-6L4 14z"/><path d="M4 20h6"/>',
  polyline: '<path d="M4 18 9 8l4 6 7-10"/>',
  path: '<path d="M4 18c3-8 5 4 8-4s5 4 8-4"/>',
  arc: '<path d="M4 20a16 16 0 0 0 16-16"/>',
  curve: '<path d="M4 20C8 4 16 4 20 20"/>',
  double_curve: '<path d="M3 20C6 4 9 4 12 12s6 8 9-8"/>',

  // ─── الگوها و امواج ──────────────────────────────────────────
  abcd_pattern: '<path d="M4 16 8 6l4 10 4-6 4 6"/><circle cx="4" cy="16" r="1.4"/><circle cx="8" cy="6" r="1.4"/><circle cx="12" cy="16" r="1.4"/><circle cx="16" cy="10" r="1.4"/><circle cx="20" cy="16" r="1.4"/>',
  xabcd_pattern: '<path d="M3 14 6 6l3 10 4-8 4 10 4-6"/><circle cx="3" cy="14" r="1.2"/><circle cx="6" cy="6" r="1.2"/><circle cx="9" cy="16" r="1.2"/><circle cx="13" cy="8" r="1.2"/><circle cx="17" cy="18" r="1.2"/><circle cx="21" cy="12" r="1.2"/>',
  cypher_pattern: '<path d="M3 16 7 5l5 11 4-7 5 7"/><circle cx="3" cy="16" r="1.2"/><circle cx="7" cy="5" r="1.2"/><circle cx="12" cy="16" r="1.2"/><circle cx="16" cy="9" r="1.2"/><circle cx="21" cy="16" r="1.2"/>',
  head_and_shoulders: '<path d="M3 16c2-4 3-8 5-8s3 6 5 6 3-8 5-8 3 4 3 8"/><path d="M3 16h18" stroke-dasharray="2 2"/>',
  triangle_pattern: '<path d="M3 18 12 6l9 12z"/><path d="M7 18 12 10l5 8"/>',
  three_drives_pattern: '<path d="M4 18 8 6l4 12 4-12 4 12"/>',
  elliott_impulse: '<path d="M3 18 6 8l4 10 4-12 4 10 3-4"/>',
  elliott_correction: '<path d="M3 8 8 18l5-8 4 8 4-4"/>',
  elliott_triangle: '<path d="M3 18 12 6l9 12M6 18 12 10l6 8M9 18l3-6 3 6"/>',
  elliott_double_combo: '<path d="M3 16 7 6l4 10 3-6 4 8 3-6"/>',
  elliott_triple_combo: '<path d="M2 16 5 7l3 9 3-6 3 7 3-6 3 7"/>',
  cyclic_lines: '<path d="M4 12a8 8 0 1 1 16 0 8 8 0 1 1-16 0"/><path d="M12 4v16M4 12h16"/>',
  time_cycles: '<path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18"/><path d="M12 7v5l3 2"/>',
  sine_line: '<path d="M3 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0"/>',

  // ─── پیش‌بینی و یادداشت ──────────────────────────────────────
  position_forecast: '<path d="M3 16 9 8l6 6 6-10"/><path d="M18 4h3v3"/>',
  bar_pattern: '<path d="M6 4v16M10 6v12M14 5v14M18 7v10"/>',
  ghost_feed: '<path d="M3 18 8 8l4 8 4-6 5 8" stroke-dasharray="3 2"/>',
  sector: '<path d="M12 12 12 2a10 10 0 0 1 10 10z"/>',
  pin: '<path d="M12 21V9"/><path d="M12 9c-3 0-5-2-5-5s2-4 5-4 5 1 5 4-2 5-5 5z"/>',
}

const iconMarkup = computed(() => {
  if (ICONS[props.kind]) return ICONS[props.kind]
  const dashed = props.kind.replace(/_/g, '-')
  if (ICONS[dashed]) return ICONS[dashed]
  const underscored = props.kind.replace(/-/g, '_')
  if (ICONS[underscored]) return ICONS[underscored]
  return '<circle cx="12" cy="12" r="3"/>'
})
</script>