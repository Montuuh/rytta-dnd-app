import type { ReactNode } from 'react'
import { Alert, Button, Group } from '@mantine/core'
import { Sparkles, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSrdLibrary } from '@/features/glossary'
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from '@/shared/ui/kit/item'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import {
  selectedGold,
  selectedItems,
  type KitPreview,
  type KitSelection,
  type ReviewItem,
} from '../../domain/kit-review'
import {
  useGold,
  useItemLine,
  useKitItemNames,
  useShortList,
  type KitReview,
} from './use-kit-review'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { OpenBookGlyph } from '@/shared/ui/glyphs/drawings/open-book'
import { WandGlyph } from '@/shared/ui/glyphs/drawings/wand'
import './starting-kit.css'

/** The three review rows of step 4 (four for a class with cantrips), each with "Change". */
export function StartingKitRows({
  review,
  classLabel,
  backgroundLabel,
  onEquipment,
  onSpells,
  focusEquipment = false,
}: {
  review: KitReview
  classLabel: string
  backgroundLabel: string
  onEquipment: () => void
  onSpells: () => void
  /** The equipment's "Cambiar" takes focus when the overlay around these rows opens (it opened
   * the option sheet that just closed). */
  focusEquipment?: boolean
}) {
  const { t } = useTranslation()
  const { preview, selection } = review
  const names = useKitItemNames(preview.data)
  if (preview.isPending || names.loading)
    return (
      <div aria-busy="true" aria-live="polite">
        <span className="visually-hidden">{t('creation.kit.loading')}</span>
        {[0, 1, 2].map((row) => (
          <div key={row} className="kit-row-skeleton" aria-hidden="true">
            <Skeleton className="tw:h-4 tw:w-1/3" />
            <Skeleton className="tw:mt-2 tw:h-4 tw:w-4/5" />
          </div>
        ))}
      </div>
    )
  return (
    <>
      {preview.isError && (
        <Alert color="yellow" role="alert" data-tone="warn">
          <Group justify="space-between" gap="sm">
            <span>{t('creation.kit.error')}</span>
            <Button variant="default" onClick={() => void preview.refetch()}>
              {t('creation.kit.retry')}
            </Button>
          </Group>
        </Alert>
      )}
      <ItemGroup className="kit-rows">
        {preview.data && selection && (
          <KitEquipmentRows
            preview={preview.data}
            selection={selection}
            classLabel={classLabel}
            backgroundLabel={backgroundLabel}
            onChange={onEquipment}
            focusChange={focusEquipment}
          />
        )}
        {review.caster && review.spells && review.targets && (
          <SpellRows review={review} classLabel={classLabel} onChange={onSpells} />
        )}
      </ItemGroup>
    </>
  )
}

function KitRow({
  icon,
  label,
  count,
  value,
  meta,
  warn,
  change,
  onChange,
  focus = false,
}: {
  icon: ReactNode
  label: string
  count?: string
  value: string
  meta?: string | null
  warn?: string | null
  change: string
  onChange: () => void
  /** Mantine's focus trap starts on this control (`data-autofocus`). */
  focus?: boolean
}) {
  const { t } = useTranslation()
  return (
    <Item role="listitem" className="kit-row">
      <ItemMedia className="kit-row-icon" aria-hidden="true">
        {icon}
      </ItemMedia>
      <ItemContent className="kit-row-content">
        <ItemTitle className="kit-row-title">
          {label}
          {count && (
            <>
              {' '}
              <span className="kit-row-count">{count}</span>
            </>
          )}
        </ItemTitle>
        <p className="kit-row-value">{value}</p>
        {meta && <ItemDescription className="kit-row-meta">{meta}</ItemDescription>}
        {warn && (
          <p className="kit-row-warn">
            <TriangleAlert size={16} aria-hidden="true" />
            <span>{warn}</span>
          </p>
        )}
      </ItemContent>
      <ItemActions className="kit-row-actions">
        <Button
          variant="subtle"
          px="xs"
          aria-label={change}
          data-autofocus={focus || undefined}
          onClick={onChange}
        >
          {t('creation.kit.change')}
        </Button>
      </ItemActions>
    </Item>
  )
}

function KitEquipmentRows({
  preview,
  selection,
  classLabel,
  backgroundLabel,
  onChange,
  focusChange,
}: {
  preview: KitPreview
  selection: KitSelection
  classLabel: string
  backgroundLabel: string
  onChange: () => void
  focusChange: boolean
}) {
  const { t } = useTranslation()
  const names = useKitItemNames(preview)
  const itemLine = useItemLine(preview)
  const shortList = useShortList()
  const gold = useGold()
  const items = selectedItems(preview, selection)
  const coins = selectedGold(preview, selection)
  const missing = items.filter((item) => !item.available)
  const sides = (['class', 'background'] as const).filter((side) =>
    items.some((item: ReviewItem) => item.side === side),
  )
  const label = { class: classLabel, background: backgroundLabel }
  const noKit = !preview.class && !preview.background
  const value = noKit
    ? t('creation.kit.noKit')
    : items.length
      ? shortList(items.map(itemLine))
      : t('creation.kit.allGold')
  const meta = !preview.class
    ? t('creation.kit.noClassKit')
    : sides.length === 2
      ? t('creation.kit.from', { class: classLabel, background: backgroundLabel })
      : sides.length === 1
        ? t('creation.kit.fromOne', { source: label[sides[0]!] })
        : null
  return (
    <>
      <KitRow
        icon={<BackpackGlyph size={22} />}
        label={t('creation.kit.equipment')}
        value={value}
        meta={noKit ? null : meta}
        warn={
          missing.length
            ? t('creation.kit.missing', {
                count: missing.length,
                list: shortList(missing.map((item) => names.name(item.ref))),
              })
            : null
        }
        change={t('creation.kit.changeEquipment')}
        onChange={onChange}
        focus={focusChange}
      />
      {!noKit && (
        <KitRow
          icon={<CoinsGlyph size={22} />}
          label={t('creation.kit.gold')}
          value={gold(coins.total)}
          meta={
            preview.class && preview.background
              ? t('creation.kit.goldSplit', {
                  class: gold.amount(coins.class),
                  background: gold.amount(coins.background),
                })
              : null
          }
          change={t('creation.kit.changeGold')}
          onChange={onChange}
        />
      )}
    </>
  )
}

function SpellRows({
  review,
  classLabel,
  onChange,
}: {
  review: KitReview
  classLabel: string
  onChange: () => void
}) {
  const { t } = useTranslation()
  const library = useSrdLibrary()
  const shortList = useShortList()
  const pick = review.spells!
  const targets = review.targets!
  const suggested = review.suggested
  const byId = new Map((library?.spells ?? []).map((spell) => [spell.id, spell.name]))
  const named = (ids: string[]) => ids.map((id) => byId.get(id) ?? id)
  const allSuggested = (ids: string[], from: string[]) =>
    ids.length > 0 && ids.every((id) => from.includes(id))
  const book = targets.spellbook > 0
  const prepared = book ? pick.prepared : pick.spells
  const unprepared = pick.spells.filter((id) => !pick.prepared.includes(id))
  const hasCantrips = targets.cantrips !== 0
  return (
    <>
      {hasCantrips && (
        <KitRow
          icon={<Sparkles size={20} />}
          label={t('creation.kit.cantrips')}
          count={
            targets.cantrips === null
              ? undefined
              : t('creation.kit.count', { count: pick.cantrips.length, total: targets.cantrips })
          }
          value={
            pick.cantrips.length ? shortList(named(pick.cantrips)) : t('creation.kit.noneChosen')
          }
          meta={
            allSuggested(pick.cantrips, suggested?.cantrips ?? [])
              ? t('creation.kit.suggestedFor', { class: classLabel })
              : null
          }
          change={t('creation.kit.changeCantrips')}
          onChange={onChange}
        />
      )}
      {targets.prepared > 0 && (
        <KitRow
          icon={book ? <OpenBookGlyph size={22} /> : <WandGlyph size={22} />}
          label={t(hasCantrips ? 'creation.kit.preparedSpells' : 'creation.kit.spells')}
          count={t('creation.kit.count', { count: prepared.length, total: targets.prepared })}
          value={prepared.length ? shortList(named(prepared)) : t('creation.kit.noneChosen')}
          meta={
            book && unprepared.length
              ? t('creation.kit.bookExtra', {
                  count: pick.spells.length,
                  list: shortList(named(unprepared)),
                })
              : allSuggested(prepared, suggested?.spells ?? [])
                ? t('creation.kit.suggestedFor', { class: classLabel })
                : null
          }
          change={t('creation.kit.changeSpells')}
          onChange={onChange}
        />
      )}
    </>
  )
}
