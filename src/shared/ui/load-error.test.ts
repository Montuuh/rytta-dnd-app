import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MantineProvider } from '@mantine/core'
import { createInstance, type i18n as I18n } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { es } from '@/shared/i18n/es'
import { LoadError } from './load-error'

let i18n: I18n
beforeAll(async () => {
  i18n = createInstance()
  await i18n.use(initReactI18next).init({
    resources: { es: { translation: es } },
    lng: 'es',
    keySeparator: false,
    interpolation: { escapeValue: false },
  })
})
afterEach(() => vi.unstubAllGlobals())

const drawn = (props: Partial<Parameters<typeof LoadError>[0]>, onLine = true) => {
  vi.stubGlobal('navigator', { onLine })
  return renderToStaticMarkup(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(
        MantineProvider,
        null,
        createElement(
          MemoryRouter,
          null,
          createElement(LoadError, {
            onRetry: () => {},
            error: new Error('unavailable'),
            ...props,
          }),
        ),
      ),
    ),
  )
}

describe('RYT-271 what could not be loaded', () => {
  it('says what did not come and offers to try again', () => {
    const notice = drawn({ title: 'No se pudo leer el alijo.' })
    expect(notice).toContain('role="alert"')
    expect(notice).toContain('No se pudo leer el alijo.')
    expect(notice).toContain('Reintentar')
  })
  it('without a connection says so, quietly, and still offers it', () => {
    const notice = drawn({ title: 'No se pudo leer el alijo.' }, false)
    expect(notice).toContain('role="status"')
    expect(notice).toContain('Esta pantalla necesita conexión')
    expect(notice).toContain('Reintentar')
    // A part of the application does not come back by itself: it never says that it will.
    expect(drawn({ error: undefined, title: 'No abre.' }, false)).toContain('No abre.')
  })
  it('without access offers no retry: the reason of its owner, or the way back', () => {
    const error = new Error('forbidden')
    expect(drawn({ error, forbidden: 'Solo el DM.' })).not.toMatch(/<button|<a /)
    expect(drawn({ error })).toMatch(/<a [^>]*href="\/"/)
    expect(drawn({ error })).not.toContain('Reintentar')
    // Losing access outranks a lost connection.
    expect(drawn({ error, forbidden: 'Solo el DM.' }, false)).toContain('Solo el DM.')
  })
  it('in a line keeps its own words without a connection', () => {
    expect(drawn({ title: 'No se pudo leer el alijo.', look: 'line' }, false)).toContain(
      'No se pudo leer el alijo.',
    )
  })
})
