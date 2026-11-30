type PackTitles = { title_en: string; title_es: string }

/** A pack's title in the interface language, the other one when it has none. */
export const packTitle = (pack: PackTitles, language: string) =>
  (language.startsWith('en') ? pack.title_en || pack.title_es : pack.title_es || pack.title_en) ||
  null

/**
 * RYT-197: Players choose classes, subclasses, species, backgrounds and feats by name; the pack an
 * option comes from is only named when another pack has an option of the same name in the list
 * (Tasha's and the 2024 Player's Handbook both have a Psi Warrior). Options without a pack are the
 * base pack's.
 */
export function packWhenShared<T extends { pack?: PackTitles }>(
  items: readonly T[],
  name: (item: T) => string,
  language: string,
): (item: T) => string | null {
  const packsByName = new Map<string, Set<string>>()
  const keyOf = (item: T) => name(item).trim().toLocaleLowerCase()
  for (const item of items) {
    const packs = packsByName.get(keyOf(item)) ?? new Set<string>()
    packs.add(item.pack ? `${item.pack.title_en}|${item.pack.title_es}` : '')
    packsByName.set(keyOf(item), packs)
  }
  return (item) =>
    item.pack && (packsByName.get(keyOf(item))?.size ?? 0) > 1
      ? packTitle(item.pack, language)
      : null
}

/** An option label with its pack after a dot when the pack is needed. */
export const withPack = (name: string, pack: string | null) => (pack ? `${name} · ${pack}` : name)
