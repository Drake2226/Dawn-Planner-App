import { h } from 'vue'

/**
 * Hand-drawn sport glyphs that lucide does not ship (racket sports, ball sports).
 *
 * They follow lucide's rendering contract: a 24x24 viewBox sized by `size`,
 * stroked with `currentColor` and rounded joins, so `AppIcon.vue` can render
 * them exactly like the lucide icons it already resolves.
 */
const GLYPH_PROPS = {
  size: { type: [Number, String], default: 20 },
  strokeWidth: { type: [Number, String], default: 2.2 }
}

function createGlyph(shapes) {
  const glyph = (props) =>
    h(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        width: props.size,
        height: props.size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': props.strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true'
      },
      shapes.map(([tag, attrs]) => h(tag, attrs))
    )
  glyph.props = GLYPH_PROPS
  glyph.displayName = 'SportGlyph'
  return glyph
}

// Racket with a strung head and a tapered grip.
export const BadmintonIcon = createGlyph([
  ['ellipse', { cx: 15, cy: 8.4, rx: 4.6, ry: 5.8 }],
  ['path', { d: 'M12.9 3.8v9.2' }],
  ['path', { d: 'M17.1 3.8v9.2' }],
  ['path', { d: 'M10.8 6.4h8.4' }],
  ['path', { d: 'M10.8 10.6h8.4' }],
  ['path', { d: 'M15 14.1 7.2 21.2' }],
  ['path', { d: 'M9.4 19.3 6.9 21.8', 'stroke-width': 4.6 }]
])

// Table-tennis paddle (upright blade, thick handle) with a ball.
export const TableTennisIcon = createGlyph([
  ['ellipse', { cx: 11.8, cy: 8.6, rx: 5.4, ry: 6.4 }],
  ['path', { d: 'M11.8 14.8 11.8 20.2', 'stroke-width': 5 }],
  ['circle', { cx: 19, cy: 5.4, r: 2.4 }]
])

// Basketball: ball with seams.
export const BasketballIcon = createGlyph([
  ['circle', { cx: 12, cy: 12, r: 9 }],
  ['path', { d: 'M12 3v18' }],
  ['path', { d: 'M3 12h18' }],
  ['path', { d: 'M5 6.5c3.2 2.9 3.2 8.1 0 11' }],
  ['path', { d: 'M19 6.5c-3.2 2.9-3.2 8.1 0 11' }]
])

// Football: ball with a centre pentagon and spokes.
export const SoccerIcon = createGlyph([
  ['circle', { cx: 12, cy: 12, r: 9 }],
  ['path', { d: 'M12 8.2 15.6 10.8 14.2 15 9.8 15 8.4 10.8Z' }],
  ['path', { d: 'M12 8.2V5.1' }],
  ['path', { d: 'M15.6 10.8 18.4 9.9' }],
  ['path', { d: 'M14.2 15 16 17.7' }],
  ['path', { d: 'M9.8 15 8 17.7' }],
  ['path', { d: 'M8.4 10.8 5.6 9.9' }]
])
