import { Text } from '@mantine/core'
import { ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import type { ItemProposal } from '../domain/catalogue'
import { ItemIcon } from './item-icon'
import { useWeightFormat } from './use-weight'

type Line = { key: string; label: string; before: React.ReactNode; after: React.ReactNode }

/**
 * RYT-224: what a change proposal changes, field by field, the item as it is now beside the
 * item as the Player proposes it. Fields left alone are not listed.
 */
export function ChangeDiff({ proposal }: { proposal: ItemProposal }) {
  const { t, i18n } = useTranslation()
  const { format } = useWeightFormat()
  const now = proposal.current
  if (!now) return null
  const next = proposal.draft
  const lines: Line[] = []
  const add = (key: string, label: string, before: React.ReactNode, after: React.ReactNode) =>
    lines.push({ key, label, before, after })
  const nameNow = localizedName(now, i18n.language)
  const nameNext = localizedName(next, i18n.language)
  if (nameNow !== nameNext) add('name', t('items.change.field.name'), nameNow, nameNext)
  if (now.category !== next.category)
    add(
      'category',
      t('inventory.forge.category'),
      t(`inventory.category.${now.category}`),
      t(`inventory.category.${next.category}`),
    )
  if (now.rarity !== next.rarity)
    add(
      'rarity',
      t('items.change.field.rarity'),
      t(`inventory.rarity.${now.rarity}`),
      t(`inventory.rarity.${next.rarity}`),
    )
  if (now.slot_kind !== next.slot_kind)
    add(
      'slot',
      t('items.change.field.slot'),
      t(`inventory.slotKind.${now.slot_kind}`),
      t(`inventory.slotKind.${next.slot_kind}`),
    )
  if (Number(now.weight_lb) !== Number(next.weight_lb))
    add('weight', t('inventory.card.weight'), format(now.weight_lb, 3), format(next.weight_lb, 3))
  if (JSON.stringify(now.properties) !== JSON.stringify(next.properties))
    add(
      'rules',
      t('items.change.field.rules'),
      t('items.change.rulesBefore'),
      t('items.change.rulesAfter'),
    )
  const textNow = localizedDescription(now, i18n.language)
  const textNext = localizedDescription(next, i18n.language)
  if (textNow !== textNext)
    add(
      'description',
      t('items.change.field.description'),
      textNow || t('items.change.empty'),
      textNext || t('items.change.empty'),
    )
  if (proposal.image_path)
    add(
      'picture',
      t('catalogue.image'),
      // A pack item shows its pack picture or painting: it has one even without an upload.
      now.image_path || now.basic_key ? (
        <ItemIcon icon={now.icon} size={56} imagePath={now.image_path} basicKey={now.basic_key} />
      ) : (
        t('items.change.noPicture')
      ),
      <ItemIcon icon={next.icon} size={56} imagePath={proposal.image_path} />,
    )

  return (
    <section className="change-diff" aria-labelledby={`${proposal.id}-diff`}>
      <Text fw={600} size="sm" id={`${proposal.id}-diff`}>
        {lines.length > 0 ? t('items.change.what') : t('items.change.nothing')}
      </Text>
      {lines.length > 0 && (
        <dl className="change-diff-list">
          {lines.map((line) => (
            <div key={line.key} className="change-diff-line">
              <dt>{line.label}</dt>
              <dd>
                <span className="change-diff-before user-copy preserve-lines">
                  <span className="visually-hidden">{t('items.change.before')} </span>
                  {line.before}
                </span>
                <ArrowRight size={16} aria-hidden="true" className="change-diff-arrow" />
                <span className="change-diff-after user-copy preserve-lines">
                  <span className="visually-hidden">{t('items.change.after')} </span>
                  {line.after}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
