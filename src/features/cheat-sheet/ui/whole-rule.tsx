import { useEffect, useRef, useState } from 'react'
import { Anchor } from '@mantine/core'
import { ArrowUpRight, ChevronLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router'
import {
  buildCatalog,
  EntryArticle,
  GlossaryContext,
  type Catalog,
  type EntryBody,
  type GlossaryEntry,
} from '@/features/glossary'
import { noPackOrigins } from '@/shared/api/pack-origins'
import { PackOriginsContext } from '@/shared/ui/pack-origins-context'
import { afterOverlayEntriesSettle, useBackToClose } from '@/shared/ui/use-back-to-close'
import type { SheetLanguage } from '../content'
import { loadWholeRules, type WholeRules } from '../content/whole'
import type { LeafKey } from '../domain/leaves'
import { closeRule, leaveCheatSheet } from './open-sheet'
import { tabId } from './panel-ids'
import { Failure, Hinges, Waiting } from './sheet-parts'
import { useSheetStore, type OpenRule } from './store'
import { useWording } from './use-wording'

const catalogs = new Map<SheetLanguage, Catalog>()
const catalogOf = ({ rows }: WholeRules, language: SheetLanguage) => {
  const known = catalogs.get(language) ?? buildCatalog(rows, language)
  catalogs.set(language, known)
  return known
}

/** The rule as the campaign has it once its text is here; the one the app carries until then. */
function useRule(id: string): {
  entry?: GlossaryEntry
  body?: EntryBody
  failed: boolean
  retry: () => void
} {
  const { language } = useWording()
  const glossary = useSheetStore().glossary?.value
  const [own, setOwn] = useState<WholeRules | null>(null)
  const [failed, setFailed] = useState(false)
  const requestBodies = glossary?.requestBodies
  useEffect(() => requestBodies?.(), [requestBodies])
  useEffect(() => {
    if (own || failed) return
    let here = true
    loadWholeRules().then(
      (rules) => here && setOwn(rules),
      () => here && setFailed(true),
    )
    return () => {
      here = false
    }
  }, [own, failed])
  const entry = glossary?.catalog?.byId.get(id)
  const body = glossary?.bodies?.[id]
  const retry = () => setFailed(false)
  if (entry && (body || entry.homebrew)) return { entry, body, failed: false, retry }
  if (!own) return { failed, retry }
  const carried = catalogOf(own, language).byId.get(id)
  // Of what the DM has pinned the app carries no copy: it is the campaign's or nothing.
  if (!carried)
    return {
      failed: !glossary || glossary.indexError || glossary.bodiesError,
      retry: () => glossary?.retry(),
    }
  return { entry: carried, body: own.bodies[language][id], failed: false, retry }
}

/** A rule read whole in the place of the leaves, with the way back to the line it came from. */
export function WholeRule({
  rule,
  leaf,
  standing = false,
}: {
  rule: OpenRule
  leaf: LeafKey
  /** Beside the other leaves, which have no names to choose between. */
  standing?: boolean
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { open, glossary } = useSheetStore()
  const { entry, body, failed, retry } = useRule(rule.entry)
  const heading = useRef<HTMLHeadingElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  useBackToClose(open, closeRule)
  const ready = Boolean(entry)
  // The way back holds focus while the text is on its way.
  useEffect(() => {
    if (ready) heading.current?.focus({ preventScroll: true })
    else back.current?.focus({ preventScroll: true })
  }, [ready])
  const catalog = glossary?.value.catalog
  const page =
    glossary?.value.pagePath && catalog?.byId.has(rule.entry)
      ? `${glossary.value.pagePath}/${encodeURIComponent(rule.entry)}`
      : null
  return (
    <div className="chs-leaf chs-rule">
      <div
        className="chs-scroll"
        {...(standing
          ? { role: 'group', 'aria-label': t(`cheat.leaf.${leaf}`) }
          : { role: 'tabpanel', 'aria-labelledby': tabId(leaf) })}
        tabIndex={0}
      >
        <button type="button" ref={back} className="chs-back" onClick={closeRule}>
          <ChevronLeft size={18} aria-hidden="true" />
          {t(`cheat.leaf.${leaf}`)}
        </button>
        {entry ? (
          <div className="chs-article">
            <PackOriginsContext value={glossary?.origins ?? noPackOrigins}>
              {/* Read here, and changed in the Glossary: its editor would open over the sheet. */}
              <GlossaryContext value={glossary && { ...glossary.value, manage: null }}>
                <EntryArticle
                  entry={entry}
                  // The rule of 2014 is not the one that is played.
                  body={body && { ...body, legacy: undefined }}
                  houseRules={catalog?.houseRules.get(rule.entry)}
                  headingLevel={2}
                  headingRef={heading}
                  compact
                />
              </GlossaryContext>
            </PackOriginsContext>
            {page && (
              <Anchor
                component={Link}
                to={page}
                className="gl-open-page"
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  // The sheet and the rule give their history entries back before the page takes its own.
                  event.preventDefault()
                  leaveCheatSheet()
                  void afterOverlayEntriesSettle().then(() => navigate(page))
                }}
              >
                {t('glossary.open')}
                <ArrowUpRight size={16} aria-hidden="true" />
              </Anchor>
            )}
          </div>
        ) : failed ? (
          <Failure text={t('cheat.ruleError')} action={t('common.retry')} onAction={retry} />
        ) : (
          <Waiting />
        )}
      </div>
      <Hinges />
    </div>
  )
}
