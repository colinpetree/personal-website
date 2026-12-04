import { describe, expect, it } from 'vitest'
import { scaleContentHtml } from './scaleContentHtml'

describe('scaleContentHtml', () => {
  it('passes empty input through', () => {
    expect(scaleContentHtml('')).toBe('')
    expect(scaleContentHtml(null)).toBe(null)
    expect(scaleContentHtml(undefined)).toBe(undefined)
  })

  it('leaves HTML without sizes or header vars unchanged', () => {
    const html = '<p style="width: 100vw">Hi</p><figure style="max-width: 740px"></figure>'
    expect(scaleContentHtml(html)).toBe(html)
  })

  it('adds a large-screen entry to image and gallery sizes', () => {
    const html =
      '<img sizes="(max-width: 740px) 100vw, 740px" srcset="a 800w">' +
      '<img sizes="(max-width: 1040px) 100vw, 1040px" srcset="b 1200w">'
    expect(scaleContentHtml(html)).toBe(
      '<img sizes="(max-width: 740px) 100vw, (min-width: 1766px) 851px, (min-width: 1536px) 48.18vw, 740px" srcset="a 800w">' +
      '<img sizes="(max-width: 1040px) 100vw, (min-width: 1766px) 1196px, (min-width: 1536px) 67.71vw, 1040px" srcset="b 1200w">',
    )
  })

  it('gives older single images the sizes for their figure width', () => {
    const img = '<img src="a.webp" srcset="a_800w.webp 800w, a.webp 2400w" sizes="(max-width: 740px) 100vw, 740px">'
    const fig = (width) => `<figure data-width="${width}" style="x"><div>${img}</div><figcaption>c</figcaption></figure>`
    const out = scaleContentHtml(fig('full') + fig('wide') + fig('narrow') + fig('regular'))
    const sizes = [...out.matchAll(/sizes="([^"]*)"/g)].map(m => m[1])
    expect(sizes).toEqual([
      '100vw',
      '(max-width: 1040px) 100vw, (min-width: 1766px) 1196px, (min-width: 1536px) 67.71vw, 1040px',
      '(max-width: 524px) 100vw, (min-width: 1766px) 603px, (min-width: 1536px) 34.11vw, 524px',
      '(max-width: 740px) 100vw, (min-width: 1766px) 851px, (min-width: 1536px) 48.18vw, 740px',
    ])
  })

  it('scales the per-width sizes newer posts save', () => {
    const html =
      '<figure data-width="full"><img sizes="100vw"></figure>' +
      '<figure data-width="narrow"><img sizes="(max-width: 524px) 100vw, 524px"></figure>'
    expect(scaleContentHtml(html)).toBe(
      '<figure data-width="full"><img sizes="100vw"></figure>' +
      '<figure data-width="narrow"><img sizes="(max-width: 524px) 100vw, (min-width: 1766px) 603px, (min-width: 1536px) 34.11vw, 524px"></figure>',
    )
  })

  it('stops applying a figure width once that figure closes', () => {
    const html =
      '<figure data-width="full"><img sizes="(max-width: 740px) 100vw, 740px"></figure>' +
      '<p><img sizes="(max-width: 740px) 100vw, 740px"></p>' +
      '<figure class="gallery"><img sizes="(max-width: 740px) 100vw, 740px"></figure>'
    const sizes = [...scaleContentHtml(html).matchAll(/sizes="([^"]*)"/g)].map(m => m[1])
    const regular = '(max-width: 740px) 100vw, (min-width: 1766px) 851px, (min-width: 1536px) 48.18vw, 740px'
    expect(sizes).toEqual(['100vw', regular, regular])
  })

  it('caps every vw term in --hdr-* properties at its 1766px value', () => {
    const html =
      '<header class="header-linear-split" style="--hdr-heading-fs: max(20.00px, min(calc((calc(50vw - 2 * clamp(12px, calc(9.1603vw - 22.35px), 48px))) * 0.160858), max(75.00px, calc(4.6875vw)))); --hdr-sub-fs: calc(1.5vw); height: min(max(280px, 43.75vw), 100vh);">'
    expect(scaleContentHtml(html)).toBe(
      '<header class="header-linear-split" style="--hdr-heading-fs: max(20.00px, min(calc((calc(min(50vw, 883px) - 2 * clamp(12px, calc(min(9.1603vw, 161.7709px) - 22.35px), 48px))) * 0.160858), max(75.00px, calc(min(4.6875vw, 82.7813px))))); --hdr-sub-fs: calc(min(1.5vw, 26.49px)); height: min(max(280px, 43.75vw), 100vh);">',
    )
  })

  it('leaves text that looks like these attributes alone, as in a code block', () => {
    // How the browser saves a code block showing this CSS and HTML: "<" in
    // text becomes &lt;, quotes stay literal.
    const html =
      '<pre><code>header { --hdr-heading-fs: 4.6875vw; }\n' +
      '&lt;img sizes="(max-width: 740px) 100vw, 740px"&gt;\n' +
      'style="--hdr-sub-fs: 2vw"</code></pre>'
    expect(scaleContentHtml(html)).toBe(html)
  })

  it('rewrites a real tag next to code-block text that mentions the same strings', () => {
    const html =
      '<p>Example: sizes="(max-width: 740px) 100vw, 740px"</p>' +
      '<img alt="a > b" sizes="(max-width: 740px) 100vw, 740px">'
    expect(scaleContentHtml(html)).toBe(
      '<p>Example: sizes="(max-width: 740px) 100vw, 740px"</p>' +
      '<img alt="a > b" sizes="(max-width: 740px) 100vw, (min-width: 1766px) 851px, (min-width: 1536px) 48.18vw, 740px">',
    )
  })

  it('leaves other sizes values and styles without --hdr-* unchanged', () => {
    const html = '<img sizes="50vw" style="width: 40vw"><img sizes="(max-width: 600px) 100vw, 600px">'
    expect(scaleContentHtml(html)).toBe(html)
  })

  it('does not touch vw outside --hdr-* properties', () => {
    const html = '<header style="width: 100vw; --hdr-sub-fs: 2vw; margin-left: calc(50% - 50vw)">'
    expect(scaleContentHtml(html)).toBe(
      '<header style="width: 100vw; --hdr-sub-fs: min(2vw, 35.32px); margin-left: calc(50% - 50vw)">',
    )
  })
})
