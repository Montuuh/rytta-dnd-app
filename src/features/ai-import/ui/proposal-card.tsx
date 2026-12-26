import { Button, Checkbox, Group, Text, TextInput, Textarea, UnstyledButton } from '@mantine/core'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { StatBlock } from '@/features/bestiary'
import type { EntryBody } from '@/features/glossary'
import { ItemIcon } from '@/features/inventory'
import { cn } from '@/shared/lib/cn'
import { destinationOf } from '../domain/convert'
import {
  isCampaignKind,
  proposalName,
  type ImportEntry,
  type ImportLanguage,
  type ImportTarget,
} from '../domain/entries'
import { selectable as canTick, type ImportCard } from './use-import'

const abilityOrder = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const
const abilityLabels = {
  es: ['FUE', 'DES', 'CON', 'INT', 'SAB', 'CAR'],
  en: ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'],
} as const

function CreaturePreview({ block, language }: { block: StatBlock; language: ImportLanguage }) {
  return (
    <div className="aii-statblock">
      <Text size="sm" c="dimmed">
        {block.meta}
      </Text>
      <Text size="sm">
        {[
          `${language === 'es' ? 'CA' : 'AC'} ${block.ac}`,
          `${language === 'es' ? 'PG' : 'HP'} ${block.hp}`,
          block.cr,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Text>
      <dl className="aii-abilities">
        {abilityOrder.map((key, position) => (
          <div key={key}>
            <dt>{abilityLabels[language][position]}</dt>
            <dd>{block.abilities[key]?.score ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function GlossaryPreview({ entry, body }: { entry: ImportEntry; body: EntryBody }) {
  const { t } = useTranslation()
  const level = (entry.data.index as { lv?: number }).lv
  const stats = body.spell
  const line = [
    entry.kind === 'spell' && level !== undefined
      ? level === 0
        ? t('aiImport.cantrip')
        : t('aiImport.level', { level })
      : null,
    stats?.time,
    stats?.range,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="aii-glossary">
      {line && (
        <Text size="sm" c="dimmed">
          {line}
        </Text>
      )}
      <Text size="sm" lineClamp={3}>
        {body.summary}
      </Text>
    </div>
  )
}

function ItemPreview({ entry, language }: { entry: ImportEntry; language: ImportLanguage }) {
  const index = entry.data.index as { icon?: string; weightLb?: number; costCp?: number }
  const body = entry.data[language] as { description: string } | undefined
  const facts = [
    index.costCp ? `${index.costCp / 100} ${language === 'es' ? 'po' : 'gp'}` : null,
    index.weightLb ? `${index.weightLb} lb` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="aii-item">
      <ItemIcon icon={index.icon ?? 'gift'} size={36} />
      <div className="tw:min-w-0">
        {facts && (
          <Text size="sm" c="dimmed">
            {facts}
          </Text>
        )}
        <Text size="sm" lineClamp={2}>
          {body?.description}
        </Text>
      </div>
    </div>
  )
}

/** The text a person may correct before adding: the name and the summary or description. */
function editEntry(
  entry: ImportEntry,
  language: ImportLanguage,
  name: string,
  text: string,
): ImportEntry {
  const body = entry.data[language] as Record<string, unknown> | undefined
  const field = entry.kind === 'item' ? 'description' : entry.kind === 'creature' ? null : 'summary'
  return {
    ...entry,
    [language === 'es' ? 'name_es' : 'name_en']: name,
    data: {
      ...entry.data,
      [language]:
        body && field
          ? { ...body, [field]: text }
          : body && entry.kind === 'creature'
            ? { ...body, name }
            : body,
    },
  } as ImportEntry
}

export function ProposalCard({
  card,
  target,
  language,
  duplicate,
  onToggle,
  onEdit,
}: {
  card: ImportCard
  target: ImportTarget
  language: ImportLanguage
  duplicate: boolean
  onToggle: () => void
  onEdit: (entry: ImportEntry) => void
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const nameField = useRef<HTMLInputElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  // Editing moves focus to the name; "Listo" brings it back to "Editar" once that is rendered.
  const returning = useRef(false)
  useEffect(() => {
    if (editing) nameField.current?.focus()
    else if (returning.current) {
      returning.current = false
      editButton.current?.focus()
    }
  }, [editing])
  const entry = card.entry
  const kind = entry?.kind ?? String((card.raw as { kind?: unknown } | null)?.kind ?? '')
  const name = entry
    ? (language === 'es' ? entry.name_es : entry.name_en) || proposalName(entry, language)
    : proposalName(card.raw, language)
  const kindText = t(`aiImport.kind.${kind}` as 'aiImport.kind.spell', { defaultValue: kind })
  const destination =
    target === 'library' ? 'pack' : isCampaignKind(kind) ? destinationOf(kind) : null
  const body = entry?.data[language]
  const selectable = canTick(card)
  const editable = card.state === 'ready' && entry && body && entry.kind !== 'creature'
  const text =
    entry && body
      ? entry.kind === 'item'
        ? (body as { description: string }).description
        : (body as { summary?: string }).summary
      : ''
  const heading = (
    <span className="tw:min-w-0 tw:flex-1">
      <span className="aii-name user-copy">{name || kindText}</span>
      <Text component="span" size="sm" c="dimmed" display="block">
        {destination
          ? t(`aiImport.to.${destination}` as 'aiImport.to.pack', { kind: kindText })
          : kindText}
      </Text>
    </span>
  )
  return (
    <article
      className={cn('aii-card', !selectable && 'aii-card-muted')}
      data-destination={destination ?? 'none'}
      aria-busy={card.state === 'fixing'}
    >
      <div className="aii-card-head">
        {/* The whole head (tick, name and destination) is the 44px target of the tick. */}
        {selectable ? (
          <Checkbox.Card
            className="aii-pick"
            withBorder={false}
            checked={card.ticked}
            onChange={onToggle}
            aria-label={t('aiImport.tick', { name })}
          >
            <Checkbox.Indicator aria-hidden="true" className="aii-indicator" />
            {heading}
          </Checkbox.Card>
        ) : (
          <div className="aii-pick">
            <span className="aii-indicator-space" aria-hidden="true" />
            {heading}
          </div>
        )}
        {card.state === 'saved' && (
          <Text size="sm" fw={600} className="tw:text-primary">
            {t('aiImport.saved')}
          </Text>
        )}
        {editable && !editing && (
          <UnstyledButton
            ref={editButton}
            className="quiet-word aii-edit"
            onClick={() => setEditing(true)}
          >
            {t('aiImport.edit')}
          </UnstyledButton>
        )}
      </div>

      {editing && entry ? (
        <div className="aii-edit-fields">
          <TextInput
            ref={nameField}
            label={t('aiImport.editName')}
            defaultValue={name}
            onBlur={(event) =>
              onEdit(
                editEntry(entry, language, event.currentTarget.value.trim() || name, text ?? ''),
              )
            }
          />
          <Textarea
            label={t(entry.kind === 'item' ? 'aiImport.editDescription' : 'aiImport.editSummary')}
            defaultValue={text}
            autosize
            minRows={2}
            maxRows={8}
            onBlur={(event) =>
              onEdit(editEntry(entry, language, name, event.currentTarget.value.trim()))
            }
          />
          <Group justify="flex-end">
            <Button
              variant="default"
              onClick={() => {
                returning.current = true
                setEditing(false)
              }}
            >
              {t('aiImport.editDone')}
            </Button>
          </Group>
        </div>
      ) : entry && body ? (
        entry.kind === 'creature' ? (
          <CreaturePreview block={body as StatBlock} language={language} />
        ) : entry.kind === 'item' ? (
          <ItemPreview entry={entry} language={language} />
        ) : (
          <GlossaryPreview entry={entry} body={body as EntryBody} />
        )
      ) : null}

      {duplicate && card.state === 'ready' && (
        <Text size="sm" className="aii-note">
          {t('aiImport.duplicate')}
        </Text>
      )}
      {card.state === 'refused' && card.problem && (
        <Text size="sm" className="aii-note aii-note-refused">
          {t(`aiImport.problem.${card.problem}`)}
        </Text>
      )}
      {card.state === 'failed' && (
        <Text size="sm" className="aii-note aii-note-refused" role="alert">
          {t('aiImport.error.save')}
        </Text>
      )}
    </article>
  )
}
