/**
 * RYT-198 (ADR 063): the SRD and Rytta basics paintings (creatures, classes, items) are served from
 * the production R2 bucket for every environment; their sources live in `art/paintings/` and
 * `npm run paintings:sync` uploads them.
 */
export const paintingsBase = 'https://media.rytta.app/paintings'

/** URL of a painting by its path under `art/paintings/`, without extension. */
export const paintingUrl = (name: string) => `${paintingsBase}/${name}.webp`
