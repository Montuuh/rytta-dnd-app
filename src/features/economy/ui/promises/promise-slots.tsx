import { useEffect, useRef, useState, type RefObject } from 'react'
import { Alert, Button, UnstyledButton } from '@mantine/core'
import { ChevronDown, Plus, ScrollText, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  usePromiseTools,
  type PromiseThisProps,
  type QuestPromisesProps,
  type SessionPromisesProps,
} from '@/shared/ui/promise-context'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import type { RewardPromise } from '../../domain/gold'
import { usePromises, useSetPromiseStatus } from '../../gold-api'
import { PromiseEditor } from './promise-editor'
import { PromiseRows } from './promise-rows'
import './promises.css'

/** The Pay now button leaves with the open promise: focus moves to the heading that names the list. */
function useFocusOnSettle(open: number, target: RefObject<HTMLElement | null>) {
  const before = useRef(open)
  useEffect(() => {
    if (open < before.current) target.current?.focus()
    before.current = open
  }, [open, target])
}

function useActions(campaignId: string, encounterId?: string | null) {
  const tools = usePromiseTools()
  const status = useSetPromiseStatus(campaignId)
  const [editing, setEditing] = useState<RewardPromise | 'new' | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  return {
    tools,
    status,
    editing,
    /** Opens the form and remembers the control that asked: the form unmounts, so it cannot return focus. */
    setEditing: (next: RewardPromise | 'new') => {
      const active = document.activeElement
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null
      setEditing(next)
    },
    closeEditor: () => {
      const back = opener.current
      if (back) focusWhenReady(() => (back.isConnected ? back : null), { preventScroll: true })
      opener.current = null
      setEditing(null)
    },
    pay: (promise: RewardPromise) =>
      tools?.give({
        amount: promise.gold,
        promiseId: promise.id,
        questId: promise.quest_id,
        encounterId: promise.encounter_id ?? encounterId ?? null,
      }),
  }
}

/** "Promise a reward": a quiet link beside the heading, so the list's own action (Pay now) leads. */
function AddLink({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <UnstyledButton className="quiet-link" onClick={onClick}>
      <Plus size={16} aria-hidden="true" />
      {t('promises.add')}
    </UnstyledButton>
  )
}

function Feedback({
  query,
  failed,
}: {
  query: { isPending: boolean; isError: boolean; error: Error | null; refetch: () => unknown }
  failed: boolean
}) {
  const { t } = useTranslation()
  if (query.isPending)
    return (
      <p role="status" className="pm-quiet">
        {t('promises.loading')}
      </p>
    )
  if (query.isError)
    return (
      <Alert color="red" role="alert" icon={<TriangleAlert size={18} aria-hidden="true" />}>
        <p>
          {t(query.error?.message === 'forbidden' ? 'promises.forbidden' : 'promises.error.load')}
        </p>
        {query.error?.message !== 'forbidden' && (
          <Button variant="default" mt="sm" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        )}
      </Alert>
    )
  if (failed)
    return (
      <Alert color="red" role="alert">
        {t('promises.error.status')}
      </Alert>
    )
  return null
}

/**
 * Promised rewards of one quest, in the quest editor (RYT-211). The DM writes what the table was
 * promised; once the quest is completed the open ones lead with "Pay now", which opens Give gold
 * with the amount, the quest and the promise filled in.
 */
export function QuestPromises({
  campaignId,
  questId,
  questTitle,
  questStatus,
  onDialogChange,
}: QuestPromisesProps) {
  const { t } = useTranslation()
  const list = usePromises(campaignId, questId)
  const actions = useActions(campaignId)
  const heading = useRef<HTMLHeadingElement>(null)
  const promises = (list.data ?? []).map((promise) => ({
    ...promise,
    // The quest is the one being edited: its saved status decides whether the promise is owed.
    quest_status: questStatus,
    quest_title: promise.quest_title ?? questTitle,
  }))
  const open = promises.filter((promise) => promise.status === 'open')
  const settled = promises.filter((promise) => promise.status !== 'open')
  useFocusOnSettle(open.length, heading)
  const giveOpen = actions.tools?.giveOpen ?? false
  useEffect(() => {
    onDialogChange?.(actions.editing !== null || giveOpen)
  }, [actions.editing, giveOpen, onDialogChange])
  useEffect(() => () => onDialogChange?.(false), [onDialogChange])
  if (!actions.tools) return null
  return (
    <section className="pm" aria-labelledby={`pm-title-${questId}`}>
      <div className="pm-head">
        <h3 id={`pm-title-${questId}`} ref={heading} tabIndex={-1} className="pm-title">
          <ScrollText size={18} aria-hidden="true" />
          {t('promises.title')}
        </h3>
        {list.isSuccess && <AddLink onClick={() => actions.setEditing('new')} />}
      </div>
      <p className="pm-hint">{t('promises.hint')}</p>
      <Feedback query={list} failed={actions.status.isError} />
      {list.isSuccess && open.length === 0 && (
        <p className="pm-quiet">{t(settled.length > 0 ? 'promises.noneOpen' : 'promises.none')}</p>
      )}
      {open.length > 0 && (
        <PromiseRows
          promises={open}
          busy={actions.status.isPending}
          onEdit={actions.setEditing}
          onStatus={(promise, status) => actions.status.mutate({ promise, status })}
          onPay={actions.pay}
        />
      )}
      {settled.length > 0 && (
        <details className="pm-settled">
          <summary>
            <ChevronDown size={18} aria-hidden="true" className="pm-chev" />
            {t('promises.settled', { count: settled.length })}
          </summary>
          <PromiseRows
            promises={settled}
            busy={actions.status.isPending}
            onEdit={actions.setEditing}
            onStatus={(promise, status) => actions.status.mutate({ promise, status })}
          />
        </details>
      )}
      {actions.editing && (
        <PromiseEditor
          campaignId={campaignId}
          promise={actions.editing === 'new' ? null : actions.editing}
          questId={questId}
          onClose={actions.closeEditor}
        />
      )}
    </section>
  )
}

/**
 * The session close (RYT-211): every open promise of the campaign, which replaces the free-text
 * "pending reward". The DM pays, edits or voids them here, or adds one for what the table heard.
 */
export function SessionPromises({ campaignId, encounterId, readOnly }: SessionPromisesProps) {
  const { t } = useTranslation()
  const list = usePromises(campaignId, null)
  const actions = useActions(campaignId, encounterId)
  const heading = useRef<HTMLHeadingElement>(null)
  const open = (list.data ?? []).filter((promise) => promise.status === 'open')
  useFocusOnSettle(open.length, heading)
  if (!actions.tools) return null
  return (
    <section className="pm" aria-labelledby="pm-session-title">
      <div className="pm-head">
        <h2 id="pm-session-title" ref={heading} tabIndex={-1} className="pm-title">
          <ScrollText size={18} aria-hidden="true" />
          {t('promises.session.title')}
        </h2>
        {!readOnly && list.isSuccess && <AddLink onClick={() => actions.setEditing('new')} />}
      </div>
      <Feedback query={list} failed={actions.status.isError} />
      {list.isSuccess && open.length === 0 && (
        <p className="pm-quiet">{t('promises.session.none')}</p>
      )}
      {open.length > 0 && (
        <PromiseRows
          promises={open}
          showQuest
          busy={actions.status.isPending}
          onEdit={actions.setEditing}
          onStatus={(promise, status) => actions.status.mutate({ promise, status })}
          onPay={readOnly ? undefined : actions.pay}
        />
      )}
      {actions.editing && (
        <PromiseEditor
          campaignId={campaignId}
          promise={actions.editing === 'new' ? null : actions.editing}
          encounterId={encounterId}
          onClose={actions.closeEditor}
        />
      )}
    </section>
  )
}

/**
 * "Promise this" beside an encounter's planned reward: the editor opens with the reward text as
 * what was promised, so the DM adds the gold and who promised it. Hidden once it is promised.
 */
export function PromiseThis({ campaignId, text, encounterId }: PromiseThisProps) {
  const { t } = useTranslation()
  const list = usePromises(campaignId, null)
  const [editing, setEditing] = useState(false)
  const opener = useRef<HTMLElement | null>(null)
  const promised = (list.data ?? []).some(
    (promise) => promise.status !== 'void' && (promise.items_note ?? '').includes(text.trim()),
  )
  if (promised || !list.isSuccess) return null
  return (
    <>
      <Button
        variant="light"
        w="fit-content"
        onClick={() => {
          const active = document.activeElement
          opener.current = active instanceof HTMLElement ? active : null
          setEditing(true)
        }}
      >
        {t('promises.promiseThis')}
      </Button>
      {editing && (
        <PromiseEditor
          campaignId={campaignId}
          promise={null}
          encounterId={encounterId}
          initialItems={text.trim().slice(0, 2000)}
          onClose={() => {
            const back = opener.current
            if (back)
              focusWhenReady(() => (back.isConnected ? back : null), { preventScroll: true })
            setEditing(false)
          }}
        />
      )}
    </>
  )
}
