import { useId, useState } from 'react'
import { Button, Checkbox, Collapse, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { shortPackName } from '@/shared/api/pack-origins'
import {
  choiceKey,
  contentCategories,
  defaultChoice,
  startsFromSrd,
  type ContentChoice,
} from '../domain/content'
import './content.css'

/**
 * RYT-167 (owner choice P2 A), RYT-184 (finding 22): the packs a new campaign uses, per category.
 * Closed, it is one quiet line naming what the campaign starts with (and what was left out, once
 * changed); "Change" opens the checkboxes and reads "Close" while they are open (RYT-246). The SRD
 * and the Rytta basics come ticked; the DM changes them later in Content.
 */
export function ContentChoiceFields({
  choices,
  value,
  onChange,
}: {
  choices: readonly ContentChoice[]
  value: ReadonlySet<string>
  onChange: (next: Set<string>) => void
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const summaryId = useId()
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const title = (pack: ContentChoice) =>
    (language === 'en' ? pack.title_en : pack.title_es) || pack.title_en || pack.title_es
  // The same short name the panel and the row marks use; a long base title falls back to "SRD".
  const shortName = (pack: ContentChoice) =>
    shortPackName(title(pack), pack.srd, t('campaignContent.choice.srdShort'))
  const toggle = (key: string, on: boolean) => {
    const next = new Set(value)
    if (on) next.add(key)
    else next.delete(key)
    onChange(next)
  }
  if (choices.length === 0) return <Text size="sm">{t('campaignContent.choice.none')}</Text>

  const used = choices.filter((pack) =>
    pack.categories.some((item) => value.has(choiceKey(pack.id, item.category))),
  )
  const picked = contentCategories.filter((category) =>
    used.some((pack) => value.has(choiceKey(pack.id, category))),
  )
  const defaults = defaultChoice(choices)
  const isDefault = value.size === defaults.size && [...value].every((key) => defaults.has(key))
  const list = new Intl.ListFormat(language, { style: 'long', type: 'conjunction' })
  const summary =
    used.length === 0
      ? t('campaignContent.choice.summaryNone')
      : t('campaignContent.choice.summary', { packs: list.format(used.map(shortName)) })
  // Only a changed choice says what it left out; the defaults need no second line.
  const detail =
    used.length === 0 || isDefault
      ? null
      : picked.length === contentCategories.length
        ? t('campaignContent.choice.allCategories')
        : t('campaignContent.choice.only', {
            list: list.format(
              picked.map((category) =>
                t(`campaignContent.category.${category}`).toLocaleLowerCase(language),
              ),
            ),
          })

  return (
    <Stack gap="xs" className="content-choice">
      <div className="content-choice-row">
        <Text size="sm" c="dimmed" className="content-choice-line">
          <span id={summaryId} className="user-copy" role="status">
            {summary}
          </span>
          {detail && <span className="content-choice-detail"> · {detail}</span>}
        </Text>
        <Button
          variant="subtle"
          size="sm"
          className="content-choice-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          aria-describedby={summaryId}
          onClick={() => setOpen((now) => !now)}
        >
          {open ? t('panel.close') : t('campaignContent.choice.change')}
        </Button>
      </div>
      <Collapse expanded={open} id={panelId}>
        <Stack gap="md" pt="xs">
          <Text size="xs" c="dimmed">
            {t('campaignContent.choice.hint')}
          </Text>
          {contentCategories.map((category) => {
            const packs = choices.filter((pack) =>
              pack.categories.some((item) => item.category === category),
            )
            if (packs.length === 0) return null
            return (
              <fieldset key={category} className="plain-fieldset content-choice-group">
                <legend className="content-choice-legend">
                  {t(`campaignContent.category.${category}`)}
                </legend>
                {packs.map((pack) => {
                  const key = choiceKey(pack.id, category)
                  const entries = pack.categories.find(
                    (item) => item.category === category,
                  )!.entries
                  const count = t(`campaignContent.choice.kind.${category}`, { count: entries })
                  return (
                    <Checkbox.Card
                      key={key}
                      className="content-choice-pack"
                      withBorder={false}
                      checked={value.has(key)}
                      onChange={(checked) => toggle(key, checked)}
                    >
                      <Checkbox.Indicator aria-hidden="true" />
                      <span className="content-choice-text">
                        <span className="user-copy">{shortName(pack)}</span>
                        <span className="content-choice-meta">
                          {startsFromSrd(pack, title(pack)) &&
                            `${t('campaignContent.basedOnSrd')} · `}
                          {pack.private
                            ? t('campaignContent.choice.private', { label: count })
                            : count}
                        </span>
                      </span>
                    </Checkbox.Card>
                  )
                })}
              </fieldset>
            )
          })}
        </Stack>
      </Collapse>
    </Stack>
  )
}
