import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { QrCode } from './qr-code'
import { QR_QUIET_ZONE, qrMatrix } from './qr-matrix'

const link = 'https://rytta.app/unirse/K7M2QX'

/** Every `Mx yh<w>v1h-<w>z` rectangle of the path as its cell range. */
function cells(path: string) {
  return [...path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)].map(([, x, y, w]) => ({
    x: Number(x),
    y: Number(y),
    w: Number(w),
  }))
}

describe('qr matrix', () => {
  it('draws a symbol of a valid version plus a quiet zone of four modules', () => {
    const { modules, size } = qrMatrix(link)
    // Version v is 17 + 4v modules wide.
    expect((modules - 17) % 4).toBe(0)
    expect(modules).toBeGreaterThanOrEqual(21)
    expect(size).toBe(modules + 2 * QR_QUIET_ZONE)
  })

  it('keeps every dark module out of the quiet zone', () => {
    const { modules, path } = qrMatrix(link)
    const runs = cells(path)
    expect(runs.length).toBeGreaterThan(0)
    for (const { x, y, w } of runs) {
      expect(x).toBeGreaterThanOrEqual(QR_QUIET_ZONE)
      expect(y).toBeGreaterThanOrEqual(QR_QUIET_ZONE)
      expect(x + w).toBeLessThanOrEqual(QR_QUIET_ZONE + modules)
      expect(y).toBeLessThan(QR_QUIET_ZONE + modules)
    }
  })

  it('starts with the dark corner of a finder pattern', () => {
    const [first] = cells(qrMatrix(link).path)
    expect(first).toMatchObject({ x: QR_QUIET_ZONE, y: QR_QUIET_ZONE })
  })

  it('is deterministic and changes with the value', () => {
    expect(qrMatrix(link).path).toBe(qrMatrix(link).path)
    expect(qrMatrix(`${link}A`).path).not.toBe(qrMatrix(link).path)
  })
})

describe('qr code', () => {
  it('is a named picture, dark on a light plate', () => {
    const html = renderToStaticMarkup(
      createElement(QrCode, { value: link, size: 200, label: 'QR' }),
    )
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="QR"')
    expect(html).toContain('width="200"')
    expect(html).toContain('fill="#ffffff"')
    expect(html).toContain('fill="#000000"')
    expect(html).toContain(`viewBox="0 0 ${qrMatrix(link).size} ${qrMatrix(link).size}"`)
  })
})
