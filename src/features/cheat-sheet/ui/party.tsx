import { useMemo, useRef, useState } from 'react'
import { Tabs } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { partyOverviewQuery } from '@/features/characters'
import { Token } from '@/features/combat'
import { campaignPackImagesOptions, packImagesOf } from '@/shared/api/pack-images'
import { emblemAt } from '@/shared/lib/class-emblem'
import { quietInterval } from '@/shared/lib/live-poll'
import { PackImagesContext } from '@/shared/ui/pack-images-context'
import { useClassEmblemsFor } from '@/shared/ui/use-class-emblems'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { partySheetsQuery } from '../data/party'
import { companions, passiveKeys, type Companion, type PassiveKey } from '../domain/passives'
import { SectionTitle } from './line'
import { Faces, Mark, Stock, type Face } from './ruler'
import { Failure } from './sheet-parts'
import { sheetStore } from './store'
import { useRulerBox } from './use-ruler-box'
import './party.css'

export type PartyProps = {
  userId: string | null
  /** Null where no campaign can be read: the ruler stands without the party. */
  campaignId: string | null
  /** The leaf is in sight. */
  active: boolean
}

/** Where the mark was left while the app is open: the sheet goes from one frame to another. */
const start: { skill: PassiveKey; dc: number } = { skill: 'perception', dc: 15 }
let left = start
sheetStore.onReset(() => (left = start))

/** The ruler of difficulties (D6), with the party standing on it when there is one to read. */
export function Party({ userId, campaignId, active }: PartyProps) {
  const { t } = useTranslation()
  if (userId && campaignId)
    return <Standing key={campaignId} userId={userId} campaignId={campaignId} active={active} />
  return <Bare note={t('cheat.party.offline')} />
}

/** The difficulties alone: with nobody on the ruler there is nothing to mark. */
function Bare({ note }: { note?: string }) {
  const { t } = useTranslation()
  const frame = useRef<HTMLElement>(null)
  return (
    <section ref={frame} className="chs-section chs-ruler">
      <SectionTitle title={t('cheat.difficulties')} />
      <Stock box={useRulerBox(frame)} />
      {note && <p className="chs-ruler-note">{note}</p>}
    </section>
  )
}

function Standing({
  userId,
  campaignId,
  active,
}: {
  userId: string
  campaignId: string
  active: boolean
}) {
  const { t } = useTranslation()
  const overview = useQuery({
    ...partyOverviewQuery(userId, campaignId),
    // The life that changes by the second is not shown here.
    refetchInterval: quietInterval(campaignId, 60_000),
    enabled: active,
  })
  const sheets = useQuery({ ...partySheetsQuery(userId, campaignId), enabled: active })
  // The sheet lies outside the campaign, which reads the same pictures for its pages.
  const packs = useQuery({
    ...campaignPackImagesOptions(userId, campaignId),
    enabled: active,
  })
  const party = useMemo(
    () => overview.data && sheets.data && companions(overview.data, sheets.data),
    [overview.data, sheets.data],
  )
  const pictures = packImagesOf(packs)
  if (party)
    return party.length > 0 ? (
      <PackImagesContext value={pictures}>
        {/* Until it is known whether a class has a picture of its own, the faces wait. */}
        <Ruler party={pictures.pending ? null : party} />
      </PackImagesContext>
    ) : (
      <Bare />
    )
  const reads = [overview, sheets]
  if (reads.some((read) => read.isError && !read.data))
    return (
      <>
        <Bare />
        <Failure
          text={t('cheat.party.failed')}
          action={t('common.retry')}
          onAction={() => reads.forEach((read) => read.isError && void read.refetch())}
        />
      </>
    )
  if (reads.some((read) => read.isPaused)) return <Bare note={t('cheat.party.offline')} />
  return <Ruler party={null} />
}

/** The combat token: the portrait of the sheets needs the campaign around it. */
function Portrait({
  name,
  portrait,
  classKey,
  size,
}: Pick<Companion, 'name' | 'portrait' | 'classKey'> & { size: number }) {
  const { ofFace } = useClassEmblemsFor(useAuth().state.user?.id)
  return (
    <Token
      name={name}
      side="party"
      imageKind="character"
      path={portrait}
      // Nobody is fighting here: the emblem is the face, as in the party.
      art={emblemAt(ofFace(classKey), size)}
      size={size}
    />
  )
}

/** Nobody has come yet: four faces keep the place of the party. */
const expected = [11, 13, 15, 17].map((value): Face => ({
  id: String(value),
  name: '',
  value,
  picture: () => <Skeleton className="chs-face-waiting" />,
}))

function Ruler({ party }: { party: Companion[] | null }) {
  const { t, i18n } = useTranslation()
  const [{ skill, dc }, setState] = useState(left)
  const change = (to: Partial<typeof left>) => {
    left = { ...left, ...to }
    setState(left)
  }
  const frame = useRef<HTMLDivElement>(null)
  const box = useRulerBox(frame)

  const standing = (party ?? []).flatMap((one) =>
    one.numbers ? [{ ...one, value: one.numbers.passive[skill] }] : [],
  )
  if (party && standing.length === 0)
    return (
      <>
        <Bare />
        <Rows party={party} />
      </>
    )

  const list = new Intl.ListFormat(i18n.resolvedLanguage, { type: 'conjunction' })
  const byValue = [...standing].sort((a, b) => b.value - a.value)
  const reaching = byValue.filter(({ value }) => value >= dc)
  // Somebody without numbers might not notice: then "everybody" would be a guess.
  const everybody = reaching.length > 1 && reaching.length === party?.length
  const who = everybody
    ? t('cheat.party.all')
    : reaching.length > 0
      ? list.format(reaching.map(({ name }) => name))
      : t('cheat.party.nobody')
  const faces = party
    ? standing.map(({ id, name, value, portrait, classKey }): Face => ({
        id,
        name,
        value,
        picture: (size) => (
          <Portrait name={name} portrait={portrait} classKey={classKey} size={size} />
        ),
      }))
    : expected

  return (
    <section className="chs-section chs-ruler">
      <Tabs
        unstyled
        // Low, what they say goes over the faces; with room for it, beside the names of the skills.
        data-low={box?.low ? (box.width < 34 * box.letter ? 'narrow' : 'wide') : undefined}
        value={skill}
        onChange={(to) => {
          const key = passiveKeys.find((one) => one === to)
          if (key) change({ skill: key })
        }}
      >
        <Tabs.List className="chs-skills" aria-label={t('cheat.party.passive')}>
          {passiveKeys.map((key) => (
            <Tabs.Tab key={key} value={key} className="chs-skill">
              {t(`srd.skill.${key}`)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <Tabs.Panel value={skill} className="chs-standing">
          <div ref={frame} aria-busy={!party || undefined}>
            {box && (
              <>
                <div inert={!party} data-waiting={!party || undefined}>
                  <Faces box={box} faces={faces} dc={party ? dc : 99} />
                </div>
                <Mark
                  box={box}
                  value={dc}
                  says={party ? `${t('cheat.party.at', { dc })} ${who}` : String(dc)}
                  onChange={(to) => change({ dc: to })}
                />
              </>
            )}
          </div>
          <p className="chs-says">
            <span>
              <b>{t('cheat.party.at', { dc })}</b> {party && who}
            </span>
            {/* The longest answer holds the height: what is under it does not move with the mark. */}
            <span aria-hidden="true">
              <b>{t('cheat.party.at', { dc: 30 })}</b>{' '}
              {list.format(
                byValue.slice(0, Math.max(1, byValue.length - 1)).map(({ name }) => name),
              )}
            </span>
          </p>
        </Tabs.Panel>
      </Tabs>
      {party && <Rows party={party} />}
    </section>
  )
}

/** The two numbers a DM asks for out loud: the armour class and the DC of their spells. */
function Rows({ party }: { party: readonly Companion[] }) {
  const { t } = useTranslation()
  return (
    <table className="chs-table chs-who">
      <thead>
        <tr>
          <th scope="col">
            <span className="visually-hidden">{t('cheat.party.title')}</span>
          </th>
          <th scope="col">{t('cheat.party.ac')}</th>
          <th scope="col">{t('cheat.party.spellDc')}</th>
        </tr>
      </thead>
      <tbody>
        {party.map(({ id, name, armorClass, portrait, classKey, numbers }) => (
          <tr key={id}>
            <th scope="row">
              <span className="chs-companion">
                <span aria-hidden="true">
                  <Portrait name={name} portrait={portrait} classKey={classKey} size={28} />
                </span>
                <b className="user-copy">{name}</b>
              </span>
            </th>
            {numbers ? (
              <>
                <td>{armorClass ?? '—'}</td>
                <td>
                  {numbers.spellDc ?? (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="visually-hidden">{t('cheat.party.noSpells')}</span>
                    </>
                  )}
                </td>
              </>
            ) : (
              <td colSpan={2} className="chs-unfinished">
                {t('party.liveDraft')}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
