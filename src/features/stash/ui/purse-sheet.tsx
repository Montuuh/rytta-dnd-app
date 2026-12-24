import { useEffect, useId, useRef, useState } from 'react'
import { Button, UnstyledButton } from '@mantine/core'
import { ArrowLeft, Minus, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Stepper } from '@/features/inventory'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import type { StashWriter } from '../api'
import type { Stash, StashPerson } from '../domain/stash'
import { sharePlan } from '../domain/things'
import { Face, PersonName } from './face'
import { MovesList } from './moves-list'
import { useGp } from './format'
import { ActButton, StashSheet, WriteFailure } from './parts'
import { PursePicture } from './thing-picture'
import { Tick } from './thing-sheet'
import { useKept } from './use-kept'

type Step = 'main' | 'in' | 'out' | 'share'
/** What a purse can hold, and what the server moves at once. */
const mostGold = 9_999_999_999.99
const mostMoved = 100_000_000

/** RYT-265 (G6): the group's gold. Put in, take out, or share it between who came. */
export function PurseSheet({
  campaignId,
  stash: stashNow,
  acts,
  writer,
  onShared,
  onClose,
}: {
  campaignId: string
  stash: Stash
  acts: boolean
  writer: StashWriter
  /** Shared out: the sheet closes and the page says it. */
  onShared: (text: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const gp = useGp()
  const stash = useKept(stashNow, writer.held)
  const [step, setStep] = useState<Step>('main')
  const [said, setSaid] = useState<string | null>(null)
  const buttons = useRef<HTMLDivElement>(null)
  const go = (next: Step) => {
    writer.reset()
    setSaid(null)
    setStep(next)
  }
  const back = (text: string | null = null) => {
    const asked = step
    go('main')
    setSaid(text)
    focusWhenReady(
      () =>
        buttons.current?.querySelector<HTMLElement>(`[data-step="${asked}"]`) ??
        buttons.current?.querySelector<HTMLElement>('button'),
      // The sheet stays: focus inside it has moved on, it is not on its way out.
      { leaving: null },
    )
  }
  const mine = stash.me?.gold ?? 0
  const poor = !stash.dm && mine <= 0
  const title =
    step === 'share'
      ? t(stash.dm ? 'stash.shareTitleDm' : 'stash.shareTitle')
      : step === 'in'
        ? t('stash.putIn')
        : step === 'out'
          ? t('stash.takeOut')
          : t('stash.purse')
  return (
    <StashSheet title={title} busy={writer.pending} content={step} onClose={onClose}>
      <div className="stash-plate stash-wood" data-small={step !== 'main' || undefined}>
        <PursePicture size={132} />
        <p className="stash-plate-gold">{gp(stash.gold)}</p>
      </div>
      {step === 'main' && (
        <>
          <p role="status" className="stash-line" data-empty={said ? undefined : ''}>
            {said}
          </p>
          {acts && (
            <div className="stash-purse-acts" ref={buttons}>
              <Button
                variant={stash.gold > 0 ? 'default' : 'filled'}
                data-step="in"
                leftSection={<Plus size={18} aria-hidden="true" />}
                aria-disabled={poor || undefined}
                onClick={() => !poor && go('in')}
              >
                {t('stash.putIn')}
              </Button>
              {stash.gold > 0 && (
                <Button
                  variant="default"
                  data-step="out"
                  leftSection={<Minus size={18} aria-hidden="true" />}
                  onClick={() => go('out')}
                >
                  {t('stash.takeOut')}
                </Button>
              )}
              {stash.gold >= 1 && (
                <Button data-step="share" className="stash-purse-share" onClick={() => go('share')}>
                  {t('stash.share')}
                </Button>
              )}
              {poor && (
                <p className="stash-line stash-purse-share">
                  {t('stash.youHave', { amount: gp(mine) })}
                </p>
              )}
            </div>
          )}
          <MovesList campaignId={campaignId} of="gold" stash={stash} />
        </>
      )}
      {(step === 'in' || step === 'out') && (
        <GoldStep
          key={step}
          into={step === 'in'}
          most={step === 'out' ? stash.gold : stash.dm ? mostGold - stash.gold : mine}
          characterId={stash.dm ? null : (stash.me?.character_id ?? null)}
          bound={step === 'out' || !stash.dm}
          writer={writer}
          onDone={back}
        />
      )}
      {step === 'share' && (
        <ShareStep campaignId={campaignId} stash={stash} writer={writer} onShared={onShared} />
      )}
      {step !== 'main' && (
        <Button
          variant="subtle"
          leftSection={<ArrowLeft size={18} aria-hidden="true" />}
          aria-disabled={writer.pending || undefined}
          onClick={() => !writer.pending && back()}
        >
          {t('stash.back')}
        </Button>
      )}
    </StashSheet>
  )
}

function GoldStep({
  into,
  most: mostNow,
  bound,
  characterId,
  writer,
  onDone,
}: {
  into: boolean
  most: number
  /** The DM puts in from nowhere: there is no "you have". */
  bound: boolean
  characterId: string | null
  writer: StashWriter
  onDone: (text: string) => void
}) {
  const { t } = useTranslation()
  const gp = useGp()
  const most = Math.min(mostNow, mostMoved)
  // Under the server's own limit the reason is what there is; over it, the limit.
  const all = bound && mostNow <= mostMoved
  const [typed, setTyped] = useState<number | null>(null)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => form.current?.querySelector('input')?.focus(), [])
  const amount = Math.min(typed ?? 0, most)
  const send = () =>
    writer.send({ kind: 'gold', characterId, amount: into ? amount : -amount }, (answer) =>
      onDone(
        t(into ? 'stash.putInDone' : 'stash.takeOutDone', { amount: gp(answer.gold ?? amount) }),
      ),
    )
  return (
    <form
      ref={form}
      className="stash-gold-step"
      onSubmit={(event) => {
        event.preventDefault()
        if (writer.held) writer.retry()
        else if (amount > 0) send()
      }}
    >
      <Stepper
        label={t('stash.howMuch')}
        description={
          bound ? t(into ? 'stash.youHave' : 'stash.goldThere', { amount: gp(mostNow) }) : undefined
        }
        disabled={writer.held}
        min={0}
        max={most}
        decimalScale={2}
        pad
        longPress
        value={typed === null ? null : amount}
        maxMessage={
          all ? t(into ? 'stash.onlyHave' : 'stash.onlyThere', { amount: gp(most) }) : undefined
        }
        onChange={setTyped}
      />
      <WriteFailure writer={writer} />
      <ActButton
        writer={writer}
        kind="gold"
        busy={t('stash.moving')}
        blocked={amount <= 0}
        onAct={send}
      >
        {amount > 0
          ? t(into ? 'stash.putInAmount' : 'stash.takeOutAmount', { amount: gp(amount) })
          : t(into ? 'stash.putIn' : 'stash.takeOut')}
      </ActButton>
    </form>
  )
}

function ShareStep({
  campaignId,
  stash,
  writer,
  onShared,
}: {
  campaignId: string
  stash: Stash
  writer: StashWriter
  onShared: (text: string) => void
}) {
  const { t } = useTranslation()
  const gp = useGp()
  const id = useId()
  const group = useRef<HTMLDivElement>(null)
  // Who is left out, not who is in: whoever arrives meanwhile comes marked as the rest.
  const [out, setOut] = useState<ReadonlySet<string>>(() => new Set())
  // The DM also sees the characters nobody plays: they share nothing.
  const people = stash.people.filter((person) => person.user_id !== null)
  const chosen = people.filter((person) => person.here && !out.has(person.character_id))
  const plan = sharePlan(stash.gold, chosen.length)
  const [seen] = useState(stash.gold)
  const changed = !writer.held && (stash.gold !== seen || writer.reason === 'stale')
  useEffect(() => group.current?.querySelector('button')?.focus(), [])
  const total = plan ? plan.each * chosen.length : 0
  const share = () => {
    if (!plan) return
    const { each } = plan
    writer.send(
      {
        kind: 'share',
        characterIds: chosen.map((person) => person.character_id),
        seenGold: stash.gold,
      },
      () =>
        onShared(
          chosen.some((person) => person.me)
            ? t('stash.shareReceived', { amount: gp(each) })
            : t('stash.shareDone', { amount: gp(total) }),
        ),
    )
  }
  return (
    <>
      <div className="stash-people-faces" role="group" aria-label={t('stash.shareWho')} ref={group}>
        {people.map((person) => (
          <Sharer
            key={person.character_id}
            campaignId={campaignId}
            person={person}
            part={plan && gp(plan.each)}
            chosen={chosen.includes(person)}
            disabled={writer.held}
            onToggle={() => {
              const next = new Set(out)
              if (!next.delete(person.character_id)) next.add(person.character_id)
              setOut(next)
            }}
          />
        ))}
      </div>
      {changed && (
        <p role="status" className="stash-line stash-line-strong">
          {t('stash.shareChanged')}
        </p>
      )}
      {plan ? (
        plan.rest > 0 && (
          <p className="stash-stays">
            <span>{t('stash.stays')}</span>
            <b>{gp(plan.rest)}</b>
          </p>
        )
      ) : (
        <p id={`${id}-why`} className="stash-line">
          {t(chosen.length === 0 ? 'stash.chooseSomeone' : 'stash.tooLittle')}
        </p>
      )}
      <WriteFailure writer={writer} />
      <ActButton
        writer={writer}
        kind="share"
        busy={t('stash.sharing')}
        blocked={!plan}
        describedBy={plan ? undefined : `${id}-why`}
        onAct={share}
      >
        {plan ? t('stash.shareAmount', { amount: gp(total) }) : t('stash.share')}
      </ActButton>
    </>
  )
}

function Sharer({
  campaignId,
  person,
  part,
  chosen,
  disabled,
  onToggle,
}: {
  campaignId: string
  person: StashPerson
  part: string | null
  chosen: boolean
  disabled: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation()
  const words = (
    <>
      <Face campaignId={campaignId} person={person} size={64}>
        {chosen && <Tick />}
      </Face>
      <PersonName>{person.me ? t('stash.you') : person.name}</PersonName>
    </>
  )
  if (!person.here)
    return (
      <span className="stash-person" data-away="">
        {words}
        <small>{t('stash.away')}</small>
      </span>
    )
  return (
    <UnstyledButton
      className="stash-person"
      data-on={chosen || undefined}
      aria-pressed={chosen}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onToggle()}
    >
      {words}
      {chosen && part && <b className="stash-person-part">{part}</b>}
    </UnstyledButton>
  )
}
