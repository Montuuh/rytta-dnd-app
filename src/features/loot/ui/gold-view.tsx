import { useEffect, useRef } from 'react'
import { Button, Checkbox, NativeSelect, TextInput } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Link2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { encountersQuery } from '@/features/combat'
import { GpInput, type LootPerson } from '@/features/inventory'
import { questsQuery } from '@/features/quests'
import { PursePicture } from '@/features/stash'
import { formatGp, roundGp } from '@/shared/lib/money'
import { ReasonAudience } from '@/shared/ui/reason-audience'
import { RewardEntry } from '@/shared/ui/reward-entry'
import {
  shareOut,
  sumOf,
  sumOfParts,
  toStash,
  type Cart,
  type GoldSource,
  type Writing,
} from '../domain/cart'
import { Bearer } from './cart-list'
import { useGp } from './names'
import { usePromise } from './writing'

type Told = Pick<Cart, 'reason' | 'pays'>

/**
 * RYT-273 (O1): an amount for each, written one by one or shared out of a total. New gold, which may also
 * be for the stash, or the gold the stash has. Nothing goes in the cart until it is put there.
 */
export function GoldView({
  campaignId,
  source,
  cart,
  people,
  purse,
  written,
  onWrite,
  onKeep,
}: {
  campaignId: string
  source: GoldSource
  cart: Cart
  people: readonly LootPerson[]
  /** The gold in the stash; null while it is not known. */
  purse: number | null
  written: Writing
  onWrite: (next: Writing) => void
  onKeep: (gold: Record<string, number>, told: Told) => void
}) {
  const { t, i18n } = useTranslation()
  const userId = useAuth().state.user!.id
  const gp = useGp()
  const fresh = source === 'gold'
  const { among, total, base, amounts: draft, pays } = written
  const write = (next: Partial<Writing>) => onWrite({ ...written, ...next })
  const promise = usePromise(campaignId, pays?.promiseId ?? null)
  // Gold given by itself may be tied to a quest or an encounter; the journal keeps it.
  const reward = fresh && pays !== null
  const quests = useQuery({ ...questsQuery(userId, campaignId), enabled: reward })
  const encounters = useQuery({ ...encountersQuery(userId, campaignId), enabled: reward })
  const reason =
    written.reason ??
    (promise
      ? t('gold.promise.reason', { quest: promise.quest_title ?? t('gold.promise.noQuest') })
      : '')
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      form.current?.querySelector<HTMLElement>('.cart-total input')?.focus({ preventScroll: true }),
    )
    return () => cancelAnimationFrame(frame)
  }, [])

  const amounts = Object.fromEntries(
    Object.entries(draft).flatMap(([to, amount]) => (amount ? [[to, amount]] : [])),
  )
  const sum = sumOf(amounts)
  const short = !fresh && purse !== null && sum > purse
  const share = (next: number | null, who: readonly string[]) =>
    next ? sumOfParts(base, shareOut(next, who, source)) : { ...base }
  const toggle = (id: string) => {
    const next = among.includes(id) ? among.filter((other) => other !== id) : [...among, id]
    write({ among: next, ...(total ? { amounts: share(total, next) } : {}) })
  }
  const amount = (value: number) => formatGp(value, i18n.language)
  const rows: { id: string; name: string; now: number | null; person: LootPerson | null }[] = [
    ...(fresh ? [{ id: toStash, name: t('stash.title'), now: purse, person: null }] : []),
    ...people.map((person) => ({
      id: person.id,
      name: person.name,
      now: person.gold,
      person,
    })),
  ]
  const readers = people.filter((person) => amounts[person.id])
  const links = [
    { value: '', label: t('gold.link.none') },
    ...(quests.data?.quests.length
      ? [
          {
            group: t('gold.link.quests'),
            items: quests.data.quests.map((quest) => ({
              value: `q:${quest.id}`,
              label: quest.title,
            })),
          },
        ]
      : []),
    ...(encounters.data?.length
      ? [
          {
            group: t('gold.link.encounters'),
            items: encounters.data.map((entry) => ({ value: `e:${entry.id}`, label: entry.name })),
          },
        ]
      : []),
  ]
  return (
    <form
      ref={form}
      className="cart-gold"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (!short) onKeep(amounts, { reason: reason.trim(), pays: fresh ? pays : cart.pays })
      }}
    >
      <div className="cart-scroll">
        {promise && (
          <p className="cart-promise">
            <Link2 size={16} aria-hidden="true" />
            <span className="user-copy">
              {t('gold.promise.pays', {
                amount: promise.gold === null ? '' : gp(promise.gold),
                quest: promise.quest_title ?? t('gold.promise.noQuest'),
              })}
            </span>
          </p>
        )}
        <div className="cart-split">
          <span className="cart-purse" aria-hidden="true">
            <PursePicture />
          </span>
          <div className="cart-split-words">
            <b>{t('lootCart.gold.split')}</b>
            <span id="cart-split-hint">
              {t(fresh ? 'lootCart.gold.splitHint' : 'lootCart.gold.splitHintPurse')}
            </span>
          </div>
          <GpInput
            className="cart-total"
            aria-label={t('lootCart.gold.total')}
            aria-describedby="cart-split-hint"
            placeholder="0"
            suffix={` ${t('gold.short')}`}
            value={total}
            onChange={(next) => {
              write({ total: next, amounts: share(next, among) })
            }}
          />
        </div>
        {fresh && !pays?.promiseId && (
          <div className="cart-ways">
            <RewardEntry source="loot" />
          </div>
        )}
        <ul className="rows">
          {rows.map(({ id, name, now, person }) => {
            const mine = draft[id] ?? null
            return (
              <li key={id} className="rows-line cart-coins">
                <Checkbox
                  className="cart-among"
                  aria-label={t('lootCart.gold.among', { name })}
                  checked={among.includes(id)}
                  onChange={() => toggle(id)}
                />
                <Bearer campaignId={campaignId} person={person} sack={id === toStash} size={40} />
                <span className="rows-words">
                  <span className="rows-name user-copy">{name}</span>
                  <span className="rows-note tabular">
                    {now === null
                      ? ''
                      : mine
                        ? t('lootCart.gold.will', {
                            now: amount(now),
                            after: amount(roundGp(now + mine)),
                          })
                        : t('lootCart.gold.has', { now: amount(now) })}
                  </span>
                  {person?.away && <span className="rows-note">{t('loot.away')}</span>}
                </span>
                <GpInput
                  className="cart-amount"
                  aria-label={t('lootCart.gold.for', { name })}
                  placeholder="0"
                  value={mine}
                  onChange={(next) => {
                    write({ total: null, amounts: { ...draft, [id]: next } })
                  }}
                />
              </li>
            )
          })}
        </ul>
        <TextInput
          label={t('gold.loot.reason')}
          // RYT-254 (Q2): whoever gets it reads this reason.
          description={
            sum > 0 ? (
              <ReasonAudience>
                {readers.length > 0
                  ? t('economy.reasonSeen', { count: readers.length, name: readers[0]!.name })
                  : t('gold.loot.reasonStash')}
              </ReasonAudience>
            ) : undefined
          }
          inputWrapperOrder={['label', 'input', 'description', 'error']}
          maxLength={200}
          value={reason}
          onChange={(event) => write({ reason: event.currentTarget.value })}
        />
        {reward && !pays?.promiseId && links.length > 1 && (
          <NativeSelect
            label={t('gold.link.label')}
            data={links}
            value={
              pays?.questId ? `q:${pays.questId}` : pays?.encounterId ? `e:${pays.encounterId}` : ''
            }
            onChange={(event) => {
              const [kind, id] = event.currentTarget.value.split(/:(.*)/)
              write({
                pays: {
                  questId: kind === 'q' ? id! : null,
                  encounterId: kind === 'e' ? id! : null,
                  promiseId: null,
                },
              })
            }}
          />
        )}
      </div>
      <div className="cart-foot">
        {short && (
          <p className="cart-why" role="status">
            {t('lootCart.gold.only', { amount: gp(purse) })}
          </p>
        )}
        <Button type="submit" size="md" fullWidth disabled={short}>
          {sum > 0
            ? t('lootCart.gold.keep', { amount: gp(sum) })
            : sumOf(cart[source]) > 0
              ? t('lootCart.gold.remove')
              : t('lootCart.gold.back')}
        </Button>
      </div>
    </form>
  )
}
