import { Button, Group, Stack, Text, Title, UnstyledButton } from '@mantine/core'
import { Check, Sparkles, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RollPoint } from '@/features/dice'
import { GlossaryEntryText, useGlossaryName, useGlossarySummary } from '@/features/glossary'
import { Item, ItemContent, ItemDescription, ItemTitle } from '@/shared/ui/kit/item'
import { finalAbilities, modifier } from '../../domain/rules'
import {
  burnOutcome,
  cardEntryId,
  counterKeys,
  drawMajors,
  handOf,
  majorEntryId,
  majorNumber,
  majorsOf,
  romanNumeral,
  sameCard,
  setCounter,
  setMajorUsed,
  tarotLimits,
  tarotPackRef,
  tarotRanks,
  tarotSuitOf,
  tarotSuits,
  withCards,
  type MajorArcana,
  type TarotCard,
  type TarotCounter,
  type TarotSuit,
} from '../../domain/tarot'
import type { PanelProps } from './panel-types'
import { Pips } from './pips'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { GobletGlyph } from '@/shared/ui/glyphs/drawings/goblet'
import { SwordGlyph } from '@/shared/ui/glyphs/drawings/sword'
import { WandGlyph } from '@/shared/ui/glyphs/drawings/wand'
import '../picks.css'
import './tarot.css'

const suitIcons: Record<TarotSuit, LucideIcon> = {
  strength: SwordGlyph,
  intelligence: WandGlyph,
  wisdom: GobletGlyph,
  charisma: CoinsGlyph,
}
type Selection = { kind: 'minor'; card: TarotCard } | { kind: 'major'; major: MajorArcana } | null
type Mode = 'hand' | 'adding' | 'burning'
type View = 'cards' | 'list'

/** A random number in [0, 1) from the browser's cryptographic source. */
const secureRandom = () => {
  const value = new Uint32Array(1)
  crypto.getRandomValues(value)
  return value[0]! / 2 ** 32
}

/** The names the panel shows: the pack's entry name, or one built from the card. */
function useCardNames(ref: string) {
  const { t } = useTranslation()
  const glossaryName = useGlossaryName()
  return {
    minor: (card: TarotCard) =>
      glossaryName(cardEntryId(ref, card)) ??
      t('tarot.cardName', {
        rank: t(`tarot.rank.${card.rank}`),
        suit: t(`tarot.suit.${card.suit}`),
      }),
    major: (major: MajorArcana) => glossaryName(majorEntryId(ref, major)) ?? major,
  }
}

/** The face of a card: big rank, suit word and glyph; the suit colour is never the only cue. */
function CardFace({ card, name }: { card: TarotCard; name: string }) {
  const { t } = useTranslation()
  const Icon = suitIcons[card.suit]
  const numeric = /^\d+$/.test(card.rank)
  return (
    <span className="tarot-face" data-suit={card.suit} aria-hidden="true">
      <Icon size={16} className="tarot-face-glyph" />
      <span className="tarot-face-rank" data-word={!numeric || undefined}>
        {numeric ? card.rank : t(`tarot.rank.${card.rank}`)}
      </span>
      <span className="tarot-face-suit">{t(`tarot.suit.${card.suit}`)}</span>
      <span className="visually-hidden">{name}</span>
    </span>
  )
}

function MajorFace({ major }: { major: MajorArcana }) {
  const { t } = useTranslation()
  return (
    <span className="tarot-face" data-suit="major" aria-hidden="true">
      <Sparkles size={16} className="tarot-face-glyph" />
      <span className="tarot-face-rank">{romanNumeral(majorNumber(major))}</span>
      <span className="tarot-face-suit">{t('tarot.major')}</span>
    </span>
  )
}

export function TarotBlock(props: PanelProps) {
  const { t } = useTranslation()
  const { build, level, vitals, canEdit, editing, pending, commit, say } = props
  const ref = tarotPackRef(build.classKey)!
  const names = useCardNames(ref)
  const summary = useGlossarySummary()
  const suit = tarotSuitOf(build.subclassKey)
  const limits = tarotLimits(level, suit, modifier(finalAbilities(build).wis))
  const uses = vitals.tracker_uses
  const hand = handOf(uses)
  const majors = majorsOf(uses)
  const majorsUsed = majors.filter((major) => major.used).length
  const disabled = !canEdit || editing || pending
  const [view, setView] = useState<View>('cards')
  const [mode, setMode] = useState<Mode>('hand')
  const [selected, setSelected] = useState<Selection>(null)
  const [burning, setBurning] = useState<TarotCard[]>([])
  const [pickSuit, setPickSuit] = useState<TarotSuit>('strength')
  const [pickRank, setPickRank] = useState<TarotCard['rank'] | null>(null)
  // A control that leaves with a mode change hands focus to where the player goes next.
  const root = useRef<HTMLDivElement>(null)
  const focusNext = useRef<string | null>(null)
  const setFocusTo = (selector: string) => {
    focusNext.current = selector
  }
  // Runs after every render: the target may appear, or be enabled, only once the saved vitals
  // come back, so the request stays until focus has really landed.
  useEffect(() => {
    const target = focusNext.current && root.current?.querySelector<HTMLElement>(focusNext.current)
    if (!target) return
    target.focus({ preventScroll: true })
    if (document.activeElement !== target) return
    focusNext.current = null
    // The picker comes into view whole (its suits and cards), not only its title.
    const section = target.closest('.tarot-picker') ?? target
    section.scrollIntoView({ block: 'nearest' })
  })
  const toHand = () => {
    setMode('hand')
    setFocusTo('#tarot-hand')
  }
  const write = (next: Record<string, number>, note: string) => {
    commit({ ...vitals, tracker_uses: next })
    say(note)
  }
  const selectedMinor = selected?.kind === 'minor' ? selected.card : null
  const isSelected = (card: TarotCard) => Boolean(selectedMinor && sameCard(selectedMinor, card))
  const isBurning = (card: TarotCard) => burning.some((item) => sameCard(item, card))
  const tapCard = (card: TarotCard) => {
    if (mode === 'burning')
      return setBurning((list) =>
        isBurning(card) ? list.filter((item) => !sameCard(item, card)) : [...list, card],
      )
    setSelected(isSelected(card) ? null : { kind: 'minor', card })
  }
  const removeSelected = (note: 'tarot.played' | 'tarot.discarded') => {
    if (!selectedMinor) return
    write(withCards(uses, [selectedMinor], false), t(note, { name: names.minor(selectedMinor) }))
    setSelected(null)
    setFocusTo('#tarot-hand')
  }
  const counter = (key: TarotCounter) => uses[counterKeys[key]] ?? 0
  const burn = burnOutcome(burning.length, level)
  const reservoirRoom = Math.max(0, limits.reservoir - counter('reservoir'))
  const pickCard = pickRank ? { suit: pickSuit, rank: pickRank } : null
  const pickHeld = pickCard ? hand.some((card) => sameCard(card, pickCard)) : false

  const cardButton = (card: TarotCard) => {
    const name = names.minor(card)
    const pressed = mode === 'burning' ? isBurning(card) : isSelected(card)
    return view === 'cards' ? (
      <li key={`${card.suit}-${card.rank}`}>
        <UnstyledButton
          className="tarot-card"
          data-suit={card.suit}
          aria-pressed={pressed}
          aria-label={name}
          onClick={() => tapCard(card)}
        >
          <CardFace card={card} name={name} />
        </UnstyledButton>
      </li>
    ) : (
      <li key={`${card.suit}-${card.rank}`}>
        <Item
          render={<button type="button" aria-pressed={pressed} onClick={() => tapCard(card)} />}
          variant="outline"
          className="tarot-row"
          data-suit={card.suit}
        >
          <span className="tarot-row-rail" aria-hidden="true" />
          <ItemContent className="tw:min-w-0 tw:gap-0">
            <ItemTitle className="tw:text-base">{name}</ItemTitle>
            {summary(cardEntryId(ref, card)) && (
              <ItemDescription className="tw:text-sm tw:line-clamp-2">
                {summary(cardEntryId(ref, card))}
              </ItemDescription>
            )}
          </ItemContent>
        </Item>
      </li>
    )
  }

  const counters = (
    [
      ['reservoir', limits.reservoir],
      ['forcedShuffle', limits.forcedShuffle],
      ['redraw', limits.redraw],
      ['scry', limits.scry],
    ] as const
  ).filter(([, max]) => max > 0)

  return (
    <Stack gap="lg" className="tarot-block" ref={root}>
      <section aria-labelledby="tarot-majors" className="tarot-section">
        <Group justify="space-between" align="baseline" gap="xs">
          <Title order={3} id="tarot-majors" className="tarot-heading">
            {t('tarot.majors')}
          </Title>
          {limits.majorUses > 0 && majors.length > 0 && (
            <Text size="sm" c="dimmed" className="tabular">
              {t('tarot.majorsUsed', { used: majorsUsed, max: limits.majorUses })}
            </Text>
          )}
        </Group>
        {limits.majorDraws === 0 ? (
          <Text size="sm" c="dimmed">
            {t('tarot.majorsFrom')}
          </Text>
        ) : majors.length === 0 ? (
          canEdit && (
            <Button
              variant="light"
              leftSection={<Sparkles size={18} aria-hidden="true" />}
              disabled={disabled}
              onClick={() => {
                const next = drawMajors(uses, limits.majorDraws, secureRandom)
                const drawn = majorsOf(next).map((item) => names.major(item.major))
                write(next, t('tarot.majorsDrawn', { names: drawn.join(', ') }))
              }}
            >
              {t('tarot.majorsDraw', { count: limits.majorDraws })}
            </Button>
          )
        ) : (
          <ul className="tarot-majors">
            {majors.map(({ major, used }) => {
              const name = names.major(major)
              const open = selected?.kind === 'major' && selected.major === major
              return (
                <li
                  key={major}
                  className="tarot-major"
                  data-major={major}
                  data-used={used || undefined}
                >
                  <UnstyledButton
                    className="tarot-card tarot-card-sm"
                    data-suit="major"
                    aria-expanded={open}
                    aria-label={name}
                    onClick={() => setSelected(open ? null : { kind: 'major', major })}
                  >
                    <MajorFace major={major} />
                  </UnstyledButton>
                  <div className="tarot-major-text">
                    <Text fw={650} className="tarot-major-name">
                      {name}
                    </Text>
                    {summary(majorEntryId(ref, major)) && (
                      <Text size="sm" c="dimmed" lineClamp={2}>
                        {summary(majorEntryId(ref, major))}
                      </Text>
                    )}
                    {canEdit &&
                      (used ? (
                        <div className="tarot-major-done">
                          <Text size="sm" fw={600} className="tarot-major-state">
                            <Check size={16} aria-hidden="true" />
                            {t('tarot.activated')}
                          </Text>
                          <Button
                            variant="subtle"
                            data-action="undo"
                            aria-label={t('tarot.undoNamed', { name })}
                            disabled={disabled}
                            onClick={() => {
                              write(setMajorUsed(uses, major, false), '')
                              setFocusTo(`[data-major="${major}"] [data-action="activate"]`)
                            }}
                          >
                            {t('tarot.undo')}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          variant="default"
                          data-action="activate"
                          aria-label={t('tarot.activateNamed', { name })}
                          disabled={disabled || majorsUsed >= limits.majorUses}
                          onClick={() => {
                            write(
                              setMajorUsed(uses, major, true),
                              t('tarot.activatedNote', { name }),
                            )
                            setFocusTo(`[data-major="${major}"] [data-action="undo"]`)
                          }}
                        >
                          {t('tarot.activate')}
                        </Button>
                      ))}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {selected?.kind === 'major' && (
          <div className="tarot-reading" data-suit="major">
            <Title order={4} className="tarot-reading-title">
              {names.major(selected.major)}
            </Title>
            <GlossaryEntryText id={majorEntryId(ref, selected.major)} />
          </div>
        )}
      </section>

      {counters.length > 0 && (
        <section aria-labelledby="tarot-counters" className="tarot-section">
          <Title order={3} id="tarot-counters" className="tarot-heading">
            {t('tarot.counters')}
          </Title>
          <ul className="tarot-counters">
            {counters.map(([key, max]) => {
              const name = t(`tarot.counter.${key}`)
              const value = Math.min(max, counter(key))
              const stored = key === 'reservoir'
              return (
                <li key={key} className="tarot-counter">
                  <Text fw={600}>{name}</Text>
                  <Pips
                    max={max}
                    // The reservoir counts stored cards: a filled pip is a stored card.
                    used={stored ? max - value : value}
                    disabled={disabled}
                    spendLabel={stored ? t('tarot.reservoirUse') : t('tarot.spend', { name })}
                    restoreLabel={stored ? t('tarot.reservoirStore') : t('tarot.restore', { name })}
                    countLabel={
                      stored
                        ? t('tarot.counterStored', { stored: value, max })
                        : t('tarot.counterLeft', { left: max - value, max })
                    }
                    onChange={(used) =>
                      write(setCounter(uses, key, stored ? max - used : used), '')
                    }
                  />
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section aria-labelledby="tarot-hand" className="tarot-section">
        <Group justify="space-between" align="baseline" gap="xs">
          <Title order={3} id="tarot-hand" className="tarot-heading" tabIndex={-1}>
            {t('tarot.hand')}{' '}
            <span
              className="tarot-count tabular"
              data-over={hand.length > limits.handLimit || undefined}
            >
              {t('tarot.handCount', { count: hand.length, limit: limits.handLimit })}
            </span>
          </Title>
          <nav className="ink-segments tarot-views" aria-label={t('tarot.views')}>
            {(['cards', 'list'] as const).map((item) => (
              <button
                key={item}
                type="button"
                aria-current={view === item || undefined}
                onClick={() => setView(item)}
              >
                {t(item === 'cards' ? 'tarot.viewCards' : 'tarot.viewList')}
              </button>
            ))}
          </nav>
        </Group>
        <Text size="sm" c="dimmed">
          {t('tarot.plays', { count: limits.playsPerAction })}
        </Text>
        {hand.length > limits.handLimit && (
          <Text size="sm" className="tarot-over" role="status">
            {t('tarot.handOver')}
          </Text>
        )}
        {mode === 'burning' && (
          <Text size="sm" fw={600} id="tarot-burn-pick" tabIndex={-1}>
            {t('tarot.burnPick')}
          </Text>
        )}
        {hand.length === 0 ? (
          <Text c="dimmed">{t('tarot.empty')}</Text>
        ) : (
          <ul className={view === 'cards' ? 'tarot-hand' : 'tarot-list'}>{hand.map(cardButton)}</ul>
        )}

        {mode === 'hand' && selectedMinor && (
          <div className="tarot-reading" data-suit={selectedMinor.suit}>
            <Title order={4} className="tarot-reading-title">
              {names.minor(selectedMinor)}
            </Title>
            <GlossaryEntryText id={cardEntryId(ref, selectedMinor)} />
            {canEdit && (
              <Group gap="xs">
                <Button disabled={disabled} onClick={() => removeSelected('tarot.played')}>
                  {t('tarot.play')}
                </Button>
                <Button
                  variant="default"
                  disabled={disabled}
                  onClick={() => removeSelected('tarot.discarded')}
                >
                  {t('tarot.discard')}
                </Button>
              </Group>
            )}
          </div>
        )}

        {mode === 'burning' && (
          <div className="tarot-burn" aria-live="polite">
            {burn.damage ? (
              <>
                <Text>
                  {t('tarot.burnDamage')}{' '}
                  <RollPoint
                    spec={{ kind: 'damage', label: t('tarot.burnLabel'), expression: burn.damage }}
                    formula="replace"
                  >
                    <strong className="tabular">{burn.damage.replace('+', ' + ')}</strong>
                  </RollPoint>
                </Text>
                <Text size="sm" c="dimmed">
                  {t('tarot.burnBonus', { bonus: burn.rollBonus })}{' '}
                  {burn.draw > 0 && t('tarot.burnDraw', { count: burn.draw })}
                </Text>
                {suit === 'intelligence' && level >= 10 && (
                  <Text size="sm" c="dimmed">
                    {t('tarot.burnHeal')}
                  </Text>
                )}
              </>
            ) : null}
            <Group gap="xs">
              <Button
                color="red"
                variant="light"
                disabled={disabled || burning.length === 0}
                onClick={() => {
                  write(
                    withCards(uses, burning, false),
                    t('tarot.burned', { count: burning.length }),
                  )
                  setBurning([])
                  toHand()
                }}
              >
                {t('tarot.burnConfirm', { count: burning.length })}
              </Button>
              {limits.reservoir > 0 && (
                <Button
                  variant="default"
                  // Every chosen card goes in, or none: a partial store would hide where the rest went.
                  disabled={disabled || burning.length === 0 || burning.length > reservoirRoom}
                  onClick={() => {
                    const next = setCounter(
                      withCards(uses, burning, false),
                      'reservoir',
                      counter('reservoir') + burning.length,
                    )
                    write(next, t('tarot.stored', { count: burning.length }))
                    setBurning([])
                    toHand()
                  }}
                >
                  {t('tarot.burnStore')}
                </Button>
              )}
              <Button
                variant="subtle"
                onClick={() => {
                  setBurning([])
                  toHand()
                }}
              >
                {t('tarot.cancel')}
              </Button>
            </Group>
            {limits.reservoir > 0 && reservoirRoom === 0 ? (
              <Text size="sm" c="dimmed">
                {t('tarot.burnStoreFull')}
              </Text>
            ) : (
              limits.reservoir > 0 &&
              burning.length > reservoirRoom && (
                <Text size="sm" c="dimmed">
                  {t('tarot.burnStoreRoom', { count: reservoirRoom })}
                </Text>
              )
            )}
          </div>
        )}

        {mode === 'adding' && (
          <div className="tarot-picker" role="group" aria-labelledby="tarot-add-title">
            <Title order={4} id="tarot-add-title" className="tarot-reading-title" tabIndex={-1}>
              {t('tarot.addTitle')}
            </Title>
            <div className="tarot-suits pick-keys" role="group" aria-label={t('tarot.suitPick')}>
              {tarotSuits.map((item) => {
                const Icon = suitIcons[item]
                return (
                  <UnstyledButton
                    key={item}
                    className="tarot-suit pick-key"
                    data-suit={item}
                    aria-pressed={pickSuit === item}
                    onClick={() => setPickSuit(item)}
                  >
                    <Icon size={18} aria-hidden="true" />
                    {t(`tarot.suit.${item}`)}
                  </UnstyledButton>
                )
              })}
            </div>
            <div className="tarot-ranks" role="group" aria-label={t('tarot.rankPick')}>
              {[tarotRanks.slice(0, 10), tarotRanks.slice(10)].map((group, row) => (
                <div key={row} className="tarot-rank-row" data-court={row === 1 || undefined}>
                  {group.map((rank) => {
                    const held = hand.some((card) => sameCard(card, { suit: pickSuit, rank }))
                    return (
                      <UnstyledButton
                        key={rank}
                        className="tarot-rank pick-key"
                        data-suit={pickSuit}
                        data-held={held || undefined}
                        aria-pressed={pickRank === rank}
                        aria-label={names.minor({ suit: pickSuit, rank })}
                        onClick={() => setPickRank(rank)}
                      >
                        {/^\d+$/.test(rank) ? rank : t(`tarot.rank.${rank}`)}
                      </UnstyledButton>
                    )
                  })}
                </div>
              ))}
            </div>
            {pickCard && (
              <div className="tarot-reading" data-suit={pickCard.suit}>
                <Title order={5} className="tarot-reading-title">
                  {names.minor(pickCard)}
                </Title>
                <GlossaryEntryText id={cardEntryId(ref, pickCard)} />
              </div>
            )}
            <Group gap="xs">
              <Button
                disabled={disabled || !pickCard || pickHeld}
                onClick={() => {
                  if (!pickCard) return
                  write(
                    withCards(uses, [pickCard], true),
                    t('tarot.added', { name: names.minor(pickCard) }),
                  )
                  setPickRank(null)
                  setFocusTo('.tarot-suit[aria-pressed="true"]')
                }}
              >
                {pickHeld ? t('tarot.inHand') : t('tarot.addConfirm')}
              </Button>
              <Button variant="subtle" onClick={toHand}>
                {t('tarot.cancel')}
              </Button>
            </Group>
          </div>
        )}

        {canEdit && mode === 'hand' && (
          <Group gap="xs">
            <Button
              variant="light"
              disabled={disabled}
              onClick={() => {
                setSelected(null)
                setMode('adding')
                setFocusTo('#tarot-add-title')
              }}
            >
              {t('tarot.add')}
            </Button>
            {hand.length > 0 && (
              <Button
                variant="default"
                disabled={disabled}
                onClick={() => {
                  setSelected(null)
                  setBurning([])
                  setMode('burning')
                  setFocusTo('#tarot-burn-pick')
                }}
              >
                {t('tarot.burn')}
              </Button>
            )}
          </Group>
        )}
      </section>
    </Stack>
  )
}
