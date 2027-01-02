import { Checkbox, Switch, Textarea, TextInput } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ItemProperties } from '../domain/item'
import { curseKeeps, curseText, withCurse, withoutCurse } from '../domain/secrets'

type Language = 'en' | 'es'
/**
 * RYT-293: the curse of an item, as its DM writes it. What it does is a paragraph of the description, the one that
 * begins with its name: that is how it is kept from whoever does not know it yet.
 */
export function CurseFields({
  curse,
  item,
  texts,
  known = false,
  onChange,
}: {
  curse: ItemProperties['curse']
  /** What the curse may hold depends on whether it is worn and asks for an attunement. */
  item: { slot_kind: string; properties: Pick<ItemProperties, 'attunement'> }
  /** The description in each language that the item has, the reader's first. */
  texts: { language: Language; description: string }[]
  /** It is in the storeroom without a curse: whoever carries it reads what is saved here. */
  known?: boolean
  onChange: (next: { curse: ItemProperties['curse']; descriptions: string[] }) => void
}) {
  const { t } = useTranslation()
  const [written, setWritten] = useState(() => texts.map((one) => curseText(one.description)))
  const descriptions = texts.map((one) => one.description)
  const first = texts[0]!.language
  const worn = item.slot_kind !== 'none'
  const bonds = item.properties.attunement === true
  const may = curseKeeps.filter((one) =>
    one === 'doff' ? worn : one === 'attunement' ? bonds : worn || bonds,
  )
  const keeps = curse?.keeps ?? []
  return (
    <fieldset className="plain-fieldset forge-props">
      <legend className="visually-hidden-live">{t('forge.curse.title')}</legend>
      <Switch
        size="md"
        label={t('forge.curse.title')}
        checked={Boolean(curse)}
        onChange={(event) => {
          const on = event.currentTarget.checked
          if (!on) setWritten(texts.map(() => ''))
          onChange({
            curse: on ? { keeps: [] } : undefined,
            descriptions: on ? descriptions : descriptions.map(withoutCurse),
          })
        }}
      />
      {curse && (
        <div className="forge-curse">
          {known && <p className="forge-curse-known">{t('forge.curse.known')}</p>}
          {texts.map(({ language, description }, at) => (
            <Textarea
              key={language}
              autosize
              minRows={2}
              lang={language}
              label={
                at === 0
                  ? t('forge.curse.text')
                  : t('items.language.curse', { language: t(`items.language.${language}`) })
              }
              value={written[at] ?? ''}
              onChange={(event) => {
                const next = event.currentTarget.value
                setWritten((now) => texts.map((_, one) => (one === at ? next : (now[one] ?? ''))))
                onChange({
                  curse,
                  descriptions: descriptions.map((one, other) =>
                    other === at ? withCurse(description, next, language) : one,
                  ),
                })
              }}
            />
          ))}
          {may.length > 0 && (
            <Checkbox.Group
              label={t('forge.curse.keeps')}
              value={keeps}
              onChange={(next) =>
                onChange({
                  curse: { ...curse, keeps: may.filter((one) => next.includes(one)) },
                  descriptions,
                })
              }
            >
              <div className="forge-curse-keeps">
                {may.map((one) => (
                  <Checkbox key={one} value={one} label={t(`forge.curse.keep.${one}`)} />
                ))}
              </div>
            </Checkbox.Group>
          )}
          <TextInput
            label={t('forge.curse.as')}
            maxLength={100}
            value={curse.as?.[first] ?? ''}
            onChange={(event) => {
              const as = { ...curse.as, [first]: event.currentTarget.value || undefined }
              onChange({
                curse: { ...curse, as: as.en || as.es ? as : undefined },
                descriptions,
              })
            }}
          />
        </div>
      )}
    </fieldset>
  )
}
