import { paintingUrl } from '@/shared/lib/paintings'
import { basicItemPaintings, srdItemPaintings } from './item-paintings'

/** URL of a static illustration shipped under `public/art`, e.g. `artUrl('classes/wizard')`. */
export const artUrl = (name: string) => `${import.meta.env.BASE_URL}art/${name}.webp`

// The SRD's storeroom items keep the old catalogue's key (`bagOfHolding`), its library entries a
// slug (`bag-of-holding`), and the files carry either: all three meet without case or hyphens.
const loose = (key: string) => key.toLowerCase().replace(/-/g, '')
const paintings = new Map<string, string>([
  ...basicItemPaintings.map((file) => [loose(file), `basic/${file}`] as const),
  ...srdItemPaintings.map((file) => [loose(file), `srd/${file}`] as const),
])

/**
 * RYT-170, RYT-178: the painting of an SRD or Rytta basics item, by its storeroom `basic_key` or
 * its library key, or null (a pack item's `<ref>--<key>` never has one): its category's stands in.
 */
export function itemPaintingUrl(key: string | null | undefined, size: 'thumb' | 'full' = 'thumb') {
  const file = key && !key.includes('--') ? paintings.get(loose(key)) : undefined
  if (!file) return null
  const [folder, name] = file.split('/')
  return paintingUrl(size === 'thumb' ? `items/${folder}/thumbs/${name}` : `items/${file}`)
}

/** Stable pick from a list for a given key, so the same campaign always gets the same cover. */
export function pickByKey<T>(key: string, options: readonly T[]): T {
  let hash = 0
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) >>> 0
  }
  return options[hash % options.length] as T
}
