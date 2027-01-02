import { Checkbox, MultiSelect, NativeSelect, SimpleGrid, Switch, TextInput } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { damageTypes, wornAbilities, type DamageType, type ItemEffects } from '../domain/effects'
import type { ItemProperties } from '../domain/item'
import { Stepper } from './stepper'

const dicePattern = /^\d{1,2}d\d{1,3}$/
type Magic = Pick<ItemProperties, 'attunement' | 'effects'>

/** Only what says something: an effect at zero or an empty list is not one. */
const kept = (effects: ItemEffects): ItemEffects | undefined => {
  const entries = Object.entries(effects).filter(
    ([, value]) =>
      value !== undefined && value !== 0 && !(Array.isArray(value) && value.length === 0),
  )
  return entries.length > 0 ? (Object.fromEntries(entries) as ItemEffects) : undefined
}

/**
 * RYT-291: the magic of an item, as the sheet counts it. The effects without a field here (a cloak that
 * hides, a belt's charges) stay as they came.
 */
export function MagicFields({
  magic,
  weapon,
  onChange,
}: {
  magic: Magic
  weapon: boolean
  onChange: (next: Magic) => void
}) {
  const { t } = useTranslation()
  const has = Boolean(magic.attunement || magic.effects)
  const [open, setOpen] = useState(has)
  const effects = magic.effects ?? {}
  const set = (change: ItemEffects) => onChange({ effects: kept({ ...effects, ...change }) })
  const [ability, score] = Object.entries(effects.abilitySet ?? {})[0] ?? []
  // What is being typed, until it is a die the sheet can roll.
  const [dice, setDice] = useState(effects.extraDamage?.dice ?? '')
  const kinds = damageTypes.map((value) => ({ value, label: t(`inventory.damage.${value}`) }))
  return (
    <fieldset className="plain-fieldset forge-props">
      <legend className="visually-hidden-live">{t('forge.magic.title')}</legend>
      <Switch
        size="md"
        label={t('forge.magic.title')}
        checked={open}
        onChange={(event) => {
          setOpen(event.currentTarget.checked)
          if (event.currentTarget.checked) return
          setDice('')
          onChange({ attunement: undefined, effects: undefined })
        }}
      />
      {open && (
        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm" mt="sm">
          <Checkbox
            label={t('forge.magic.attunement')}
            checked={magic.attunement ?? false}
            onChange={(event) => onChange({ attunement: event.currentTarget.checked || undefined })}
          />
          <Stepper
            label={t('forge.magic.saves')}
            min={-5}
            max={10}
            value={effects.saveBonus ?? 0}
            onChange={(value) => set({ saveBonus: value ?? undefined })}
          />
          <Stepper
            label={t('forge.magic.spellAttack')}
            min={-5}
            max={10}
            value={effects.spellAttackBonus ?? 0}
            onChange={(value) => set({ spellAttackBonus: value ?? undefined })}
          />
          <Stepper
            label={t('forge.magic.spellDc')}
            min={-5}
            max={10}
            value={effects.spellDcBonus ?? 0}
            onChange={(value) => set({ spellDcBonus: value ?? undefined })}
          />
          <NativeSelect
            label={t('forge.magic.ability')}
            value={ability ?? ''}
            data={[
              { value: '', label: t('forge.magic.none') },
              ...wornAbilities.map((value) => ({ value, label: t(`srd.ability.${value}`) })),
            ]}
            onChange={(event) =>
              set({
                abilitySet: event.currentTarget.value
                  ? { [event.currentTarget.value]: score ?? 19 }
                  : undefined,
              })
            }
          />
          {ability && (
            <Stepper
              label={t('forge.magic.score')}
              min={1}
              max={30}
              value={score ?? 19}
              onChange={(value) => set({ abilitySet: { [ability]: value ?? 19 } })}
            />
          )}
          {weapon && (
            <TextInput
              label={t('forge.magic.dice')}
              placeholder="2d6"
              value={dice}
              error={
                dice && !dicePattern.test(dice.trim()) ? t('inventory.forge.diceError') : undefined
              }
              onChange={(event) => {
                const next = event.currentTarget.value
                setDice(next)
                set({
                  extraDamage: dicePattern.test(next.trim())
                    ? { ...effects.extraDamage, dice: next.trim() }
                    : undefined,
                })
              }}
            />
          )}
          {weapon && effects.extraDamage && (
            <NativeSelect
              label={t('forge.magic.diceType')}
              value={effects.extraDamage.type ?? ''}
              data={[{ value: '', label: t('forge.magic.sameType') }, ...kinds]}
              onChange={(event) =>
                set({
                  extraDamage: {
                    dice: effects.extraDamage!.dice,
                    type: (event.currentTarget.value || undefined) as DamageType | undefined,
                  },
                })
              }
            />
          )}
          <MultiSelect
            label={t('forge.magic.resistances')}
            data={kinds}
            value={effects.resistances ?? []}
            searchable
            comboboxProps={{ withinPortal: true, zIndex: 400 }}
            onChange={(next) => set({ resistances: next as DamageType[] })}
          />
        </SimpleGrid>
      )}
    </fieldset>
  )
}
