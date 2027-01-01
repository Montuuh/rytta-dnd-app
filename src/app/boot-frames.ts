import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { en } from '@/shared/i18n/en'
import { es } from '@/shared/i18n/es'
import { PageFrame } from '@/shared/ui/page-frame'

/** What the page says when the app could not start (`watchEntry` in boot-shape.ts), in one language. */
function lostWords(lang: string, texts: Record<keyof typeof en, string>) {
  const words = createElement(
    'main',
    { className: 'fatal-error boot-lost' },
    createElement(
      'div',
      { className: 'part-failure-start', role: 'alert' },
      createElement('h1', null, texts['part.errorNamed'].replace('{{name}}', 'Rytta')),
      createElement('p', null, texts['query.hint']),
    ),
    createElement(
      'button',
      { type: 'button', className: 'btn btn-metal', 'data-busy': texts['common.loading'] },
      texts['common.retry'],
    ),
  )
  return `<template data-for="lost-${lang}">${renderToStaticMarkup(words)}</template>`
}

/**
 * Build-time only (vite.config.ts writes it into index.html); never imported by the app. The
 * page's shape as static markup, one template per boot shape: the page takes the one the boot script
 * names in `data-boot`, and the document's language picks the title.
 */
export function bootFrames(): string {
  const title = createElement(
    Fragment,
    null,
    createElement('span', { lang: 'es' }, es['hub.title']),
    createElement('span', { lang: 'en' }, en['hub.title']),
  )
  const shapes = (['header', 'hub', 'campaign'] as const).map((shape) => {
    const frame = renderToStaticMarkup(
      createElement(PageFrame, { shape, title, emblem: '%BASE_URL%art/brand/emblem.webp' }),
      // React asks for the emblem early with a <link> of its own; the page already has it.
    ).replace(/<link [^>]*>/g, '')
    return `<template data-for="${shape}">${frame}</template>`
  })
  return [...shapes, lostWords('es', es), lostWords('en', en)].join('\n    ')
}
