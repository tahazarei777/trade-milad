<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true" focusable="false">
    <path :d="paths[name]" />
  </svg>
</template>

<script setup lang="ts">
const paths = {
  camera: 'M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  gear: 'm10 3-.7 2.4-2 .9-2.3-.7-2 3.5 1.7 1.8v2.2L3 15l2 3.5 2.4-.7 1.9 1 .7 2.2h4l.7-2.3 2-1 2.3.8 2-3.5-1.7-1.8v-2.3L21 9l-2-3.5-2.3.8-2-.9L14 3z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  undo: 'm8 4-5 5 5 5 M4 9h10a6 6 0 0 1 0 12',
  redo: 'm16 4 5 5-5 5 M20 9H10a6 6 0 0 0 0 12',
  watchlist: 'M5 3h14v18l-7-4-7 4z M8 7h8 M8 10h6',
  book: 'M3 4h18v16H3z M12 4v16 M6 8h3m-3 4h3m-3 4h3m6-8h3m-3 4h3m-3 4h3',
  data: 'M3 4h18v16H3z M3 9h18 M9 9v11 M12 13h6 M12 16h4',
  replay: 'm12 6-8 6 8 6z M21 6l-8 6 8 6z',
  play: 'm7 4 13 8-13 8z',
  pause: 'M8 4v16 M16 4v16',
  next: 'm5 4 11 8-11 8z M19 4v16',
  calendar: 'M3 6h18v15H3z M7 3v6m10-6v6 M3 11h18 M8 15h2m4 0h2',
  brush: 'm9 14 9-10a2 2 0 0 1 3 3L11 17 M9 14c-5-2-3 4-7 6 5 2 10 0 9-3z',
  search: 'M20.5 20.5l-5-5 M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12 M18 6 6 18',
  down: 'm6 9 6 6 6-6',
  check: 'm4 12 5 5L20 6',
  candles: 'M7 2v4m0 9v7 M4 6h6v9H4z M17 2v8m0 8v4 M14 10h6v8h-6z',
  volume: 'M3 20V13h3v7z M10.5 20V4h3v16z M18 20v-9h3v9z',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  collapse: 'M9 3v6H3m12-6v6h6m0 6h-6v6M3 15h6v6',
  panel: 'M3 5h18v14H3z M15 5v14',
  list: 'M4 6h16M4 12h16M4 18h11',
  crosshair: 'M12 2v7m0 6v7M2 12h7m6 0h7 M12 12h.01',
  lines: 'M5.5 17.5l13-12 M6.5 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z M21.5 4.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  measure: 'm3 16 13-13 5 5L8 21z M13 6l2.5 2.5M10 9l1.5 1.5M7 12l2.5 2.5',
  positions: 'M3 4h16v7H3z M3 11h16v9H3z M8 8l6 6m0-4v4h-4',
  annotation: 'M4 6V4h16v2m-8-2v16m-4 0h8',
  fibonacci: 'M3 5h18M3 9h13M3 14h18M3 19h10 M4 19 20 5',
  channels: 'm3 15 15-12M6 21 21 9M5 17 19 6',
  shapes: 'M5 6h14v13H5z M3 4h4v4H3z M17 17h4v4h-4z',
  patterns: 'm4 18 5-13 6 12 5-12 M2.5 18h3v3h-3z M7.5 2h3v3h-3z M13.5 17h3v3h-3z M18.5 2h3v3h-3z',
  advanced: 'M3 20h18M4 16l5-6 4 3 7-9m-5 0h5v5',
  management: 'M3 7h7m4 0h7M3 17h11m4 0h3 M14 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z M18 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  magnet: 'M5 4v10a7 7 0 1 0 14 0V4h-4v10a3 3 0 1 1-6 0V4z M5 8h4m6 0h4',
  layers: 'm2 8 10-5 10 5-10 5z M3 12.5l9 4.5 9-4.5M3 17l9 4.5 9-4.5',
  fit: 'M3 9V4h5 M16 4h5v5 M21 15v5h-5 M8 20H3v-5 M7 15l4-5 3 3 3-5',
  latest: 'm5 6 6 6-6 6m6-12 6 6-6 6 M20 5v14',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  market: 'M3 20h18 M5 16v-5m4 5V7m5 9v-6m5 6V4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z M12 6v6l4 2',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  copy: 'M9 9h12v12H9z M5 15V5h10',
  eyeOff: 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8 M9.9 5.2A10.7 10.7 0 0 1 12 5c5.5 0 9 7 9 7a15.7 15.7 0 0 1-3.1 3.8 M6.2 6.2C3.9 7.7 3 12 3 12s3.5 7 9 7a10.7 10.7 0 0 0 3-.4',
  lock: 'M6 10V7a6 6 0 0 1 12 0v3 M5 10h14v11H5z M12 14v3',
  unlock: 'M6 10V7a6 6 0 0 1 11.6-2 M5 10h14v11H5z M12 14v3',
  settings: 'M4 7h7m4 0h5M4 17h3m4 0h9 M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z M9 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  retry: 'M20 4v6h-6 M19 9a8 8 0 1 0 0 8',
  area: 'M3 17l6-8 5 4 7-9v16H3z',
  chart: 'M3 4v16h18 M6 15l4-5 4 2 6-7',
  plugin: 'M4 7h5a3 3 0 1 1 6 0h5v5a3 3 0 1 0 0 6v3H4z',
} as const

withDefaults(defineProps<{ name: keyof typeof paths, size?: number }>(), { size: 19 })
</script>