import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { identityEn } from '@/shared/i18n/identity-en'
import { identityEs } from '@/shared/i18n/identity-es'
import { PageFrame } from '@/shared/ui/page-frame'

/**
 * Build-time only (vite.config.ts writes it into index.html); never imported by the app. The
 * page's shape as static markup, one template per boot shape: the page takes the one the boot script
 * names in `data-boot`, and the document's language picks the title.
 */
export function bootFrames(): string {
  const title = createElement(
    Fragment,
    null,
    createElement('span', { lang: 'es' }, identityEs['hub.title']),
    createElement('span', { lang: 'en' }, identityEn['hub.title']),
  )
  return (['header', 'hub', 'campaign'] as const)
    .map((shape) => {
      const frame = renderToStaticMarkup(
        createElement(PageFrame, { shape, title, emblem: '%BASE_URL%art/brand/emblem.webp' }),
        // React asks for the emblem early with a <link> of its own; the page already has it.
      ).replace(/<link [^>]*>/g, '')
      return `<template data-for="${shape}">${frame}</template>`
    })
    .join('\n    ')
}
