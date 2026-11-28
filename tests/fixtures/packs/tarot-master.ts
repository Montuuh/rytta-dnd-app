// RYT-188: the Tarot Master pack content as the app's readers see it, for unit tests in src/.
// Checked with tsconfig.app.json through the tests that import it (bundler resolution).
import { entryProblem } from '../../../src/features/content-library/domain/library'
import { parseContentFile } from '../../../src/features/content-library/domain/import-file'
import { buildCatalog } from '../../../src/features/glossary/domain/catalog'
import {
  localizeIndexes,
  parseRuleIndex,
  type RulePack,
} from '../../../src/features/glossary/domain/packs'
import { entryBodySchema } from '../../../src/features/glossary/domain/types'
import { packItemIndexSchema } from '../../../src/features/inventory/domain/pack-items'
import * as source from '../../../scripts/packs/tarot-master/entries.mjs'

export const tarot = source
/** The Rytta Homebrew pack (slug rytta-basics) as the campaign RPCs send it. */
export const tarotRef = 'e9712236'
export const tarotClassKey = `${tarotRef}--tarot-master`
const pack: RulePack = {
  id: 'e9712236-7c45-4bb5-bb74-bfe72bc481c7',
  ref: tarotRef,
  title_en: 'Rytta Homebrew',
  title_es: 'Rytta Homebrew',
  srd: false,
  category: 'classes',
  version: 2,
  enabled: true,
  hidden: [],
}
/** The classes category index as the server builds it: `<cat>.<ref>--<key>` plus the index. */
const serverRows = source.entries
  .filter((entry) => ['class', 'subclass', 'feature'].includes(entry.kind))
  .map((entry) => {
    const { id, ...index } = entry.data.index ?? {}
    void id
    return {
      ...index,
      id: `${entry.kind}.${tarotRef}--${entry.key}`,
      cat: entry.kind,
      en: entry.name_en,
      es: entry.name_es,
    }
  })
export const tarotIndex = localizeIndexes(
  [pack],
  [parseRuleIndex({ version: 2, rows: serverRows })],
)[0]!
export const tarotCatalog = buildCatalog(tarotIndex.rows, 'en')
export const tarotFileProblems = () => {
  const parsed = parseContentFile(JSON.stringify(source.contentFile))
  return typeof parsed === 'string'
    ? { file: parsed, total: 0, problems: [] }
    : { file: null, total: parsed.total, problems: parsed.problems }
}
export const tarotEntryProblems = () =>
  source.entries.map((entry) => entryProblem(entry)).filter(Boolean)
export const readsAsBody = (value: unknown) => entryBodySchema.safeParse(value).success
export const readsAsItem = (value: unknown) => packItemIndexSchema.safeParse(value)
