import { useMemo, useRef, useState } from 'react'
import { Button, Switch, UnstyledButton } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { showsData, StaleLine } from '@/features/campaigns'
import {
  alikeWeapon,
  catalogueQuery,
  definitionToDraft,
  CharacterPortrait,
  DefinitionEditor,
  equipmentSlots,
  ItemIcon,
  ItemThing,
  inTruth,
  lacksDamage,
  maxAttuned,
  NoCharacters,
  pictureKey,
  stackImage,
  truthOf,
  useCampaignItemCatalogue,
  useInventoryAction,
  type BasicItem,
  type Equipped,
  type ItemDefinition,
} from '@/features/inventory'
import { localizedName } from '@/shared/lib/translations'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { LoadError } from '@/shared/ui/load-error'
import { useClassEmblemsFor } from '@/shared/ui/use-class-emblems'
import { partyEquipmentQuery } from '../../api'
import { numberChanges, wornNumbers } from '../../domain/equipment-numbers'
import { attunedTo, penalties, wornBuild, wornOf } from '../../domain/worn'
import { Gems } from './gems'
import { PartyHidden, type HiddenThing } from './party-hidden'
import { useWornText } from './worn-text'
import '@/shared/ui/rows.css'
import './party-equipment.css'

/** What is said at a glance over the whole table: what breaks a rule, not what the armour always does. A
 * weapon without dice has its own list, where it is put right. */
const loud = new Set(['untrainedArmor', 'untrainedShield', 'strength'])

/**
 * RYT-292 (D1): who wears what, their armour class, their attunements and what does not add up; a line opens that
 * character. Under it (E6), the weapons that give no attack because nobody wrote their dice.
 */
export function PartyEquipment({
  campaignId,
  onOpen,
}: {
  campaignId: string
  onOpen: (characterId: string) => void
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const userId = state.user!.id
  const { ofFace } = useClassEmblemsFor(userId)
  const { penalty } = useWornText()
  const party = useQuery(partyEquipmentQuery(userId, campaignId))
  const store = useQuery(catalogueQuery(userId, campaignId))
  const definitions = useMemo(
    () => new Map((store.data ?? []).map((item) => [item.id, item])),
    [store.data],
  )
  const [onlyHidden, setOnlyHidden] = useState(false)
  const failed = [party, store].find((query) => !showsData(query) && query.isError)
  if (failed) return <LoadError error={failed.error} onRetry={() => void failed.refetch()} />
  if (!party.data || !store.data) return <p role="status">{t('common.loading')}</p>
  if (party.data.length === 0) return <NoCharacters campaignId={campaignId} />

  const face = (entry: Equipped) => (
    <ItemIcon
      key={entry.stack.id}
      icon={entry.definition.icon}
      imagePath={stackImage(entry.stack, entry.definition)}
      category={entry.definition.category}
      basicKey={pictureKey(entry.definition)}
      size={36}
      frame="party-worn"
    />
  )
  // RYT-293 (D2): what nobody knows is under each one; alone, also what waits in the satchels.
  const secrets = new Map(
    party.data.map((member) => [
      member.id,
      member.stacks.flatMap((stack): HiddenThing[] => {
        const definition = definitions.get(stack.definition_id)
        return definition?.hidden ? [{ stack, definition }] : []
      }),
    ]),
  )
  const anySecret = [...secrets.values()].some((list) => list.length > 0)
  const only = onlyHidden && anySecret
  const sold = [...definitions.values()].flatMap((item) =>
    (item.sold ?? []).map((id) => ({
      key: `${item.id}-${id}`,
      item,
      who: party.data.find((member) => member.id === id)?.name ?? t('secret.party.someone'),
    })),
  )
  const silent = new Map<string, string[]>()
  for (const member of party.data)
    for (const stack of member.stacks) {
      const definition = definitions.get(stack.definition_id)
      if (!definition || definition.hidden || !lacksDamage(definition)) continue
      const names = silent.get(definition.id) ?? []
      if (!names.includes(member.name)) names.push(member.name)
      silent.set(definition.id, names)
    }
  return (
    <div className="party-equipment">
      <StaleLine queries={[party, store]} />
      <section aria-labelledby="party-equipment-title">
        <div className="party-head">
          <h2 id="party-equipment-title">{t('worn.party.title')}</h2>
          {anySecret && (
            <Switch
              size="md"
              label={t('secret.party.only')}
              checked={only}
              onChange={(event) => setOnlyHidden(event.currentTarget.checked)}
            />
          )}
        </div>
        <ul className="rows">
          {party.data.map((member) => {
            const all = secrets.get(member.id) ?? []
            if (only && all.length === 0) return null
            const hidden = only
              ? all
              : all.filter(
                  ({ stack }) => stack.equipped_slot !== null || stack.attunement === 'attuned',
                )
            const worn = wornOf(member.stacks, definitions)
            const hands = (['main_hand', 'off_hand'] as const).flatMap(
              (slot) => worn.slots.get(slot) ?? [],
            )
            const rest = [
              ...equipmentSlots
                .filter((slot) => slot !== 'main_hand' && slot !== 'off_hand')
                .flatMap((slot) => worn.slots.get(slot) ?? []),
              ...worn.carried,
            ]
            const { sheet } = member
            const wearer = sheet && {
              build: sheet.build,
              level: sheet.level,
              maxHp: sheet.maxHp,
              equipmentHp: sheet.equipmentHp,
            }
            const changes =
              wearer && all.length > 0
                ? numberChanges(
                    wornNumbers(wearer, member.stacks, definitions),
                    wornNumbers(wearer, inTruth(member.stacks, definitions), definitions),
                  )
                : []
            const against = sheet
              ? penalties(wornBuild(sheet.build, worn), worn).filter((one) => loud.has(one.kind))
              : []
            const bad = against.map((one) => {
              const { what, how } = penalty(one)
              return {
                key: `${one.kind}-${one.item.id}`,
                says: `${localizedName(one.item, i18n.language)}: ${[what, how].filter(Boolean).join('. ')}`,
              }
            })
            const about = sheet
              ? t('worn.party.level', {
                  name: sheet.build.classLabel || t('worn.party.noClass'),
                  level: sheet.level,
                })
              : t('worn.party.noSheet')
            const attuned = attunedTo(member.stacks, definitions).length
            const waits = member.stacks.some((stack) => stack.attunement === 'pending')
            const names = (list: Equipped[]) =>
              list.map((entry) => localizedName(entry.definition, i18n.language)).join(', ')
            return (
              <li key={member.id} className="rows-line party-member">
                <UnstyledButton
                  className="rows-press outfit-line"
                  onClick={() => onOpen(member.id)}
                  aria-label={t('worn.party.open', { name: member.name })}
                  aria-describedby={`party-equipment-${member.id}`}
                >
                  <span className="party-who">
                    <CharacterPortrait
                      campaignId={campaignId}
                      characterId={member.id}
                      name={member.name}
                      path={member.portraitPath}
                      size={44}
                      emblem={ofFace(sheet?.build.classKey ?? null)}
                    />
                    <span className="rows-words">
                      <span className="rows-name user-copy">{member.name}</span>
                      <span className="rows-note user-copy">{about}</span>
                    </span>
                  </span>
                  <span className="party-ac">
                    {sheet && (
                      <>
                        <b>{sheet.armorClass}</b>
                        <small>{t('worn.number.ac')}</small>
                      </>
                    )}
                  </span>
                  <span className="party-all" aria-hidden="true">
                    {hands.length + rest.length === 0 && (
                      <span className="rows-note">{t('worn.nothing')}</span>
                    )}
                    <span className="party-things" data-hands>
                      {hands.map(face)}
                    </span>
                    <span className="party-things">{rest.map(face)}</span>
                  </span>
                  <Gems attuned={attuned} pending={waits} />
                  {bad.length > 0 && (
                    <span className="party-against">
                      {bad.map(({ key, says }) => (
                        <span key={key}>{says}</span>
                      ))}
                    </span>
                  )}
                </UnstyledButton>
                <span id={`party-equipment-${member.id}`} className="visually-hidden">
                  {/* The name of the line hides what is in it: who listens hears it all here. */}
                  {[
                    about,
                    ...bad.map(({ says }) => says),
                    sheet && `${t('worn.number.ac')} ${sheet.armorClass}`,
                    hands.length > 0 && `${t('worn.party.hands')}: ${names(hands)}`,
                    rest.length > 0 && `${t('worn.party.worn')}: ${names(rest)}`,
                    hands.length + rest.length === 0 && t('worn.nothing'),
                    t(waits ? 'worn.attune.countWaiting' : 'worn.attune.count', {
                      count: attuned,
                      max: maxAttuned,
                    }),
                  ]
                    .filter(Boolean)
                    .join('. ')}
                </span>
                {hidden.length > 0 && (
                  <PartyHidden
                    campaignId={campaignId}
                    who={member.name}
                    things={hidden}
                    definitions={definitions}
                    changes={changes}
                  />
                )}
              </li>
            )
          })}
        </ul>
      </section>
      {sold.length > 0 && (
        <section aria-labelledby="party-sold-title">
          <h2 id="party-sold-title">{t('secret.party.sold')}</h2>
          <ul className="rows">
            {sold.map(({ key, item, who }) => (
              <li key={key} className="rows-line">
                <span className="rows-face">
                  <ItemThing item={item} size={44} />
                </span>
                <span className="rows-words">
                  <span className="rows-name user-copy">{localizedName(item, i18n.language)}</span>
                  <span className="rows-note user-copy">
                    {t('secret.party.is', {
                      name: localizedName(truthOf(item, definitions), i18n.language),
                    })}
                  </span>
                  <span className="rows-note user-copy">{t('secret.party.soldBy', { who })}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!only && (
        <SilentWeapons
          campaignId={campaignId}
          weapons={[...silent].map(([id, names]) => ({ item: definitions.get(id)!, names }))}
        />
      )}
    </div>
  )
}

/** RYT-291 (E6): each weapon without dice beside the one of the rules it is called like. */
function SilentWeapons({
  campaignId,
  weapons,
}: {
  campaignId: string
  weapons: { item: ItemDefinition; names: string[] }[]
}) {
  const { t, i18n } = useTranslation()
  const packs = useCampaignItemCatalogue(campaignId)
  const action = useInventoryAction(campaignId)
  const [editing, setEditing] = useState<ItemDefinition | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const dice = ({ properties: p }: BasicItem) =>
    [
      `${p.dice ?? p.flatDamage} ${p.damageType ? t(`inventory.damage.${p.damageType}`) : ''}`.trim(),
      p.versatileDice && t('inventory.attacks.twoHands', { dice: p.versatileDice }),
    ]
      .filter(Boolean)
      .join(', ')
  const said = useRef<HTMLParagraphElement>(null)
  const use = (item: ItemDefinition, like: BasicItem) => {
    if (action.isPending) return
    setNotice(null)
    action.mutate(
      {
        kind: 'define',
        definitionId: item.id,
        expectedRevision: item.revision,
        draft: {
          ...definitionToDraft(item),
          slot_kind: like.slot_kind,
          // What the DM wrote stays over what the rules say.
          properties: { ...like.properties, ...item.properties },
        },
      },
      {
        onSuccess: () => {
          setNotice(
            t('worn.fix.done', { name: localizedName(item, i18n.language), dice: dice(like) }),
          )
          // Its line leaves the list with the button that was pressed.
          focusWhenReady(() => said.current)
        },
      },
    )
  }
  // The last one leaves the list as it is given its dice: what was done is still said.
  if (weapons.length === 0 && !notice && !editing) return null
  return (
    <section aria-label={t('worn.party.fixes')}>
      {weapons.length > 0 && <h2>{t('worn.party.fixes')}</h2>}
      <p ref={said} tabIndex={-1} aria-live="polite" className="party-notice">
        {action.isError ? t('inventory.error.unavailable') : notice}
      </p>
      <ul className="rows">
        {weapons.map(({ item, names }) => {
          const like = packs.data ? alikeWeapon(item, packs.data.items) : null
          const name = localizedName(item, i18n.language)
          return (
            <li key={item.id} className="rows-line">
              <span className="rows-face">
                <ItemThing item={item} size={48} />
              </span>
              <span className="rows-words">
                <span className="rows-name user-copy">{name}</span>
                <span className="rows-note user-copy">
                  {t('worn.party.carriedBy', {
                    name: new Intl.ListFormat(i18n.language).format(names),
                  })}
                </span>
                {like && (
                  <span className="rows-note">
                    {t('worn.fix.like', { name: like.name[language], dice: dice(like) })}
                  </span>
                )}
              </span>
              <span className="rows-act">
                {like && (
                  <Button
                    variant="default"
                    aria-disabled={action.isPending || undefined}
                    aria-label={t('worn.fix.useNamed', { name, like: like.name[language] })}
                    onClick={() => use(item, like)}
                  >
                    {t('worn.fix.use')}
                  </Button>
                )}
                <Button
                  variant="subtle"
                  aria-label={t('worn.fix.editNamed', { name })}
                  onClick={() => setEditing(item)}
                >
                  {t('worn.fix.edit')}
                </Button>
              </span>
            </li>
          )
        })}
      </ul>
      {editing && (
        <DefinitionEditor
          campaignId={campaignId}
          definition={editing}
          onClose={() => setEditing(null)}
          onSaved={() => setEditing(null)}
        />
      )}
    </section>
  )
}
