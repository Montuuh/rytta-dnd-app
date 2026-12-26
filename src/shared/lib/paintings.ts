/**
 * RYT-198 (ADR 063): the SRD and Rytta basics paintings (creatures, classes, items) are served from
 * the production R2 bucket for every environment; their sources live in `art/paintings/` and
 * `npm run paintings:sync` uploads them.
 */
/** RYT-198: the media Worker, which signs, stores and removes every uploaded file. */
export const mediaWorkerOrigin = 'https://files.rytta.app'

export const paintingsBase = 'https://media.rytta.app/paintings'

/** The path of a painting, with its extension, by its URL; null for any other address. */
export const paintingPath = (url: string | null | undefined) =>
  url?.startsWith(`${paintingsBase}/`) ? url.slice(paintingsBase.length + 1) : null

/** URL of a painting by its path under `art/paintings/`, without extension. */
export const paintingUrl = (name: string) => `${paintingsBase}/${name}.webp`
