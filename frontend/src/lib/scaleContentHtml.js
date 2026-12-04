// Adjusts saved content HTML (a post's or page's content_html, or a settings
// page's text) for the public site's large-screen scaling, which grows the
// page with the window from 1536px up to 1766px; see the
// large-screen scaling rule at the top of index.css. Two things in saved HTML
// can't follow that from CSS alone, so they're rewritten here when the page
// renders. Prerender and the browser run the same function on the same
// string, so hydration still matches.
//
// 1. Image `sizes`. exportDOM writes the column width in px (740px, or 1040px
//    for galleries), which is right up to 1536px. Between 1536px and the cap
//    the images display wider in step with the window (48.18vw = 740 / 1536,
//    67.71vw = 1040 / 1536), so without a vw entry the browser would fetch a
//    variant that's too small and upscale it. From the cap up they stop
//    growing (851px and 1196px at 1766px), so the hint stops there too;
//    an open-ended vw hint would make wide windows download the full-size
//    original for an image shown at 1200px or less. Older posts gave every
//    single image the 740px value regardless of its width setting, so a
//    full-width image fetched an 800px file and was stretched; those are
//    corrected from the enclosing figure's data-width first.
//
// 2. Split / linear-split header text size. exportDOM bakes each heading's
//    fitted size as --hdr-* custom properties made entirely of vw terms, so
//    it would keep growing past 1766px while everything else stops.
//    Replacing each `Nvw` with `min(Nvw, N * 17.66px)` (17.66px = 1vw at
//    1766px) gives exactly the same size up to 1766px and freezes it there.
//
// Only attributes of real tags are changed, never text: a post can show the
// same strings in a code block (`--hdr-heading-fs: 4.6875vw`, an <img> with
// that sizes value), and those must display exactly as written. Saved HTML
// stores a "<" in text as &lt;, so a literal "<" followed by a letter always
// starts a real tag.

// Must match the cap in index.css's large-screen scaling rule (calc(1766px / 96)).
export const SCALE_CAP_WIDTH = 1766

// Width at which the scaling starts (Tailwind's 2xl).
const SCALE_START_WIDTH = 1536

// The sizes value exportDOM writes for an image `base` px wide, and the one
// to show instead. The media conditions are checked in order, so the cap
// entry must come before the scaling one.
function scaledSizes(base) {
  const vw = (base / SCALE_START_WIDTH * 100).toFixed(2)
  const capped = Math.ceil(base * SCALE_CAP_WIDTH / SCALE_START_WIDTH)
  return [
    `(max-width: ${base}px) 100vw, ${base}px`,
    `(max-width: ${base}px) 100vw, (min-width: ${SCALE_CAP_WIDTH}px) ${capped}px, (min-width: ${SCALE_START_WIDTH}px) ${vw}vw, ${base}px`,
  ]
}

// regular 740, narrow 524, wide and galleries 1040.
const SIZES_REWRITES = Object.fromEntries([740, 524, 1040].map(scaledSizes))

// Before exportDOM wrote a per-width value, every single image got the 740px
// one, whatever its figure's data-width. Correct those from the figure first.
const LEGACY_SIZES = '(max-width: 740px) 100vw, 740px'
const SIZES_FOR_WIDTH = {
  full: '100vw',
  wide: '(max-width: 1040px) 100vw, 1040px',
  narrow: '(max-width: 524px) 100vw, 524px',
}

// An opening tag, reading quoted attribute values whole so a ">" inside one
// can't end the match early, or a closing </figure>.
const TAG = /<[a-zA-Z][^\s/>]*(?:\s+[^\s"'=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*\s*\/?>|<\/figure\s*>/gi
const FIGURE_OPEN = /^<figure[\s>]/i
const DATA_WIDTH = /\sdata-width\s*=\s*"([^"]*)"/i
// A sizes or style attribute inside one tag (double-quoted, as the browser
// serializes them).
const ATTR = /(\s(sizes|style)\s*=\s*")([^"]*)"/gi
// A --hdr-* declaration inside a style value: up to the next ;.
const HDR_DECL = /(--hdr-[a-z-]+\s*:\s*)([^;]+)/g
const VW = /(\d*\.?\d+)vw\b/g

function capVw(value) {
  return value.replace(VW, (match, n) => {
    const px = Number((Number(n) * SCALE_CAP_WIDTH / 100).toFixed(4))
    return `min(${n}vw, ${px}px)`
  })
}

// figureWidth: data-width of the <figure> this tag is inside, if any.
function rewriteAttrs(tag, figureWidth) {
  return tag.replace(ATTR, (match, start, name, value) => {
    if (name.toLowerCase() === 'sizes') {
      let sizes = value
      if (sizes === LEGACY_SIZES && SIZES_FOR_WIDTH[figureWidth]) sizes = SIZES_FOR_WIDTH[figureWidth]
      sizes = SIZES_REWRITES[sizes] || sizes
      return sizes === value ? match : `${start}${sizes}"`
    }
    if (!value.includes('--hdr-')) return match
    return `${start}${value.replace(HDR_DECL, (m, prop, v) => prop + capVw(v))}"`
  })
}

export function scaleContentHtml(html) {
  if (!html) return html
  if (!html.includes('sizes') && !html.includes('--hdr-')) return html
  // Tags come in document order, so track the figure we're inside (content
  // never nests figures).
  let figureWidth = null
  return html.replace(TAG, (tag) => {
    if (tag[1] === '/') {
      figureWidth = null
      return tag
    }
    if (FIGURE_OPEN.test(tag)) figureWidth = tag.match(DATA_WIDTH)?.[1] ?? null
    return rewriteAttrs(tag, figureWidth)
  })
}
