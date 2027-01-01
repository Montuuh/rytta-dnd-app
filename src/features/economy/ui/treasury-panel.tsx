import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { Alert, Button } from '@mantine/core'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { DmPanelTitle, dmPlaceHref, partyLevelHref } from '@/features/campaigns'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/kit/empty'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { useRevoke, useTreasuryAnalysis } from '../api'
import type { Finding } from '../domain/findings'
import { AcceptDialog } from './accept-dialog'
import { AcceptedList } from './accepted-list'
import { CharterLine } from './charter-line'
import { CharterSheet } from './charter-sheet'
import { FindingGroup, FindingsList } from './findings-list'
import { inDialog } from './in-dialog'
import { LevelBudget } from './level-budget'
import { MarketSection } from './market/market-section'
import { MagicAllotment } from './magic-allotment'
import { PriceRuler } from './price-ruler'
import { PurseBands } from './purse-bands'
import { TreasuryGold } from './treasury-gold'
import { tierLevels } from '../domain/curves'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { LoadError } from '@/shared/ui/load-error'
import './sheet.css'
import './treasury.css'

/**
 * RYT-208: the Treasury, the DM's economy overview (`?panel=treasury`). The charter as one line,
 * the findings as ledger slips grouped by class, what was accepted, then the purses on their
 * band, the level budget, the magic allotment and (from 48em) the price ruler. A slip's fix opens
 * its sheet (RYT-209); the side column also holds the gold desk (RYT-210/211) and the market (RYT-212).
 */
export function TreasuryPanel({ campaignId }: { campaignId: string }) {
  const { t, i18n } = useTranslation()
  const { query, analysis } = useTreasuryAnalysis(campaignId)
  const [accepting, setAccepting] = useState<Finding | null>(null)
  const [charterOpen, setCharterOpen] = useState(false)
  const [announce, setAnnounce] = useState('')
  const acceptTrigger = useRef<HTMLElement | null>(null)
  const charterTrigger = useRef<HTMLButtonElement | null>(null)
  const revoke = useRevoke(campaignId)
  /** What the accepted list on screen was drawn from: an answer can come before it is drawn again. */
  const drawn = useRef(analysis)
  useLayoutEffect(() => {
    drawn.current = analysis
  }, [analysis])
  const levelHref = partyLevelHref(campaignId)

  const head = (
    <header className="tr-head">
      <DmPanelTitle panel="treasury" id="dm-treasury-title" />
    </header>
  )

  if (query.isPending)
    return (
      <section aria-labelledby="dm-treasury-title" className="tr-panel" aria-busy="true">
        {head}
        <div role="status" className="eco-loading">
          <span className="visually-hidden">{t('economy.loading')}</span>
          <Skeleton className="tw:h-11 tw:w-full" />
          <Skeleton className="tw:h-40 tw:w-full" />
          <Skeleton className="tw:h-40 tw:w-full" />
        </div>
      </section>
    )

  if (!analysis || !query.data)
    return (
      <section aria-labelledby="dm-treasury-title" className="tr-panel">
        {head}
        <LoadError
          error={query.error}
          title={t('economy.error')}
          forbidden={t('economy.forbidden')}
          onRetry={() => void query.refetch()}
        />
      </section>
    )

  const level =
    analysis.level === null
      ? null
      : t(analysis.levelSource === 'sheets' ? 'economy.levelSheets' : 'economy.level', {
          level: analysis.level,
        })
  const snapshot = query.data
  const partialParts = analysis.partial.map((part) =>
    t(`economy.partialPart.${part}` as 'economy.partialPart.history'),
  )
  const partial = new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' }).format(
    partialParts,
  )
  // A purse's own findings (D1, and D2 on wealth) are told on its row while the purses show.
  const pursesShown = analysis.level !== null && analysis.purses.length > 0
  const onPurse = (finding: Finding) =>
    pursesShown && (finding.rule === 'D1' || finding.text === 'D2.wealth')
  const purseFindings = analysis.byClass.drift.filter(onPurse)
  const byClass = { ...analysis.byClass, drift: analysis.byClass.drift.filter((f) => !onPurse(f)) }
  const acceptedCount = analysis.accepted.length + analysis.orphans.length
  // The slip or row is gone: keep the keyboard on something on screen (on phones the panel title
  // is visually hidden), the next slip's action first, then the fold, then the title.
  const stayInPanel = () =>
    document.querySelector<HTMLElement>('.tr-panel .tr-slip-actions button') ??
    foldLine() ??
    document.getElementById('dm-treasury-title')
  const foldLine = () => document.querySelector<HTMLElement>('.tr-panel .tr-more-toggle')
  const onRevoked: ComponentProps<typeof AcceptedList>['onRevoked'] = ({
    id,
    findingKey,
    button,
  }) => {
    setAnnounce(
      t(findingKey === null ? 'economy.accepted.revokedOnly' : 'economy.accepted.revoked'),
    )
    const closed = !button.isConnected
    // They went on to a dialog, or closed the fold by touch: nothing to give back.
    if (inDialog() || (closed && document.activeElement !== foldLine())) return
    focusWhenReady(
      () => {
        // The line of a closed fold keeps the keyboard, unless it goes with its last row.
        if (closed && document.activeElement === foldLine()) return foldLine()
        const rows = [
          ...(drawn.current?.accepted ?? []).map((finding) => finding.acknowledgementId),
          ...(drawn.current?.orphans ?? []).map((ack) => ack.id),
        ]
        // Until the row has gone, the first action on screen is another finding's.
        if (rows.includes(id)) return null
        if (findingKey === null) return foldLine() ?? stayInPanel()
        return (
          document.querySelector<HTMLElement>(
            `.tr-panel [data-key="${CSS.escape(findingKey)}"] .tr-slip-actions button`,
          ) ?? stayInPanel()
        )
      },
      { from: button },
    )
  }
  const accept = (finding: Finding, trigger: HTMLElement) => {
    acceptTrigger.current = trigger
    setAccepting(finding)
  }

  return (
    <section aria-labelledby="dm-treasury-title" className="tr-panel">
      {head}
      <p className="tr-level">
        {level ?? (
          <>
            {t('economy.levelNone')}{' '}
            <Link to={levelHref} className="quiet-word tr-link">
              {t('economy.levelSet')}
            </Link>
          </>
        )}
      </p>
      {analysis.partial.length > 0 && (
        <Alert color="yellow" role="status" icon={<TriangleAlert size={18} aria-hidden="true" />}>
          {t('economy.partial', { what: partial, count: partialParts.length })}
        </Alert>
      )}
      <CharterLine
        ref={charterTrigger}
        summary={analysis.charter}
        onChange={() => setCharterOpen(true)}
      />
      <div className="tr-live visually-hidden" role="status">
        {announce}
      </div>

      {analysis.empty ? (
        <Empty className="eco-empty">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CoinsGlyph aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{t('economy.emptyTitle')}</EmptyTitle>
            <EmptyDescription>{t('economy.emptyBody')}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button component={Link} to={`/campaign/${campaignId}/shops`}>
              {t('economy.emptyShops')}
            </Button>
            <Button component={Link} to={dmPlaceHref(campaignId, 'members')} variant="default">
              {t('economy.emptyParty')}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="tr-board">
          <div className="tr-col">
            <FindingsList
              byClass={byClass}
              onAccept={accept}
              counts={{
                drift: byClass.drift.length,
                housekeeping: byClass.housekeeping.length,
                accepted: acceptedCount,
              }}
              quiet={
                purseFindings.length === 0 &&
                byClass.drift.length === 0 &&
                byClass.housekeeping.length === 0 &&
                acceptedCount === 0
              }
              more={
                <>
                  {byClass.drift.length > 0 && (
                    <FindingGroup kind="drift" findings={byClass.drift} onAccept={accept} />
                  )}
                  {byClass.housekeeping.length > 0 && (
                    <FindingGroup
                      kind="housekeeping"
                      findings={byClass.housekeeping}
                      onAccept={accept}
                    />
                  )}
                  <AcceptedList
                    revoke={revoke}
                    accepted={analysis.accepted}
                    orphans={analysis.orphans}
                    onRevoked={onRevoked}
                  />
                </>
              }
            />
          </div>
          <div className="tr-col tr-col-side">
            <TreasuryGold />
            {pursesShown && analysis.level !== null && (
              <section aria-labelledby="tr-purses-title" className="tr-group">
                <h3 id="tr-purses-title" className="eco-h">
                  {t('economy.purses.title')}
                </h3>
                <PurseBands
                  campaignId={campaignId}
                  purses={analysis.purses}
                  stash={{
                    gold: analysis.stashGoldGp,
                    things: analysis.stashGp - analysis.stashGoldGp,
                  }}
                  level={analysis.level}
                  findings={purseFindings}
                  onAccept={accept}
                />
              </section>
            )}
            {analysis.budget && (
              <section aria-labelledby="tr-budget-title" className="tr-group">
                <h3 id="tr-budget-title" className="eco-h">
                  {t('economy.budget.title', { level: analysis.budget.nextLevel })}
                </h3>
                <LevelBudget budget={analysis.budget} />
              </section>
            )}
            {analysis.allotment && analysis.tier && analysis.tierRange && (
              <section aria-labelledby="tr-magic-title" className="tr-group">
                <h3 id="tr-magic-title" className="eco-h">
                  {analysis.tierRange[0] === analysis.tierRange[1]
                    ? t('economy.magic.titleOne', { level: analysis.tierRange[0] })
                    : t('economy.magic.title', {
                        from: tierLevels[analysis.tier][0],
                        to: tierLevels[analysis.tier][1],
                      })}
                </h3>
                <MagicAllotment rows={analysis.allotment} />
              </section>
            )}
            <MarketSection campaignId={campaignId} />
          </div>
          {analysis.ruler.marks.length > 0 && (
            <div className="tr-ruler-wrap">
              <PriceRuler ruler={analysis.ruler} />
            </div>
          )}
        </div>
      )}

      <AcceptDialog
        campaignId={campaignId}
        finding={accepting}
        onClose={() => {
          setAccepting(null)
          focusWhenReady(() => acceptTrigger.current, { leaving: '.tr-accept-dialog' })
        }}
        onDone={() => {
          setAccepting(null)
          focusWhenReady(stayInPanel)
        }}
      />
      <CharterSheet
        campaignId={campaignId}
        charter={snapshot.charter}
        opened={charterOpen}
        onClose={() => {
          setCharterOpen(false)
          // Closed before its trap took focus, the sheet can still pull focus in late.
          focusWhenReady(() => charterTrigger.current, { leaving: '.tr-charter-sheet' })
        }}
        onSaved={() => {
          setCharterOpen(false)
          setAnnounce(t('economy.sheet.saved'))
          focusWhenReady(() => charterTrigger.current, { leaving: '.tr-charter-sheet' })
        }}
      />
    </section>
  )
}
