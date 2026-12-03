import { Alert, Button, Group, Stack, Text, Textarea } from '@mantine/core'
import { Sparkles } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ProposeProps, TableProposal } from '@/shared/ui/ai-tools-context'
import { useTreasury } from '@/shared/ui/treasury-context'
import { tableProposals } from '../domain/forge'
import { aiErrorKey } from './error-text'
import { StepLine } from './forge-panel'
import { useForgeRequest } from './use-forge'
import './forge.css'

const titleOf = (proposal: TableProposal) =>
  proposal.kind === 'encounter' || proposal.kind === 'hook'
    ? proposal.title
    : proposal.kind === 'npc'
      ? proposal.name
      : null

/**
 * RYT-193 (ADR 062, P10 A to P12 A): "Propose" inside a form the DM already uses, so it renders no
 * form of its own. A short description goes with what the place knows; each proposal shows the
 * line the place computes (XP and difficulty, item names) and "Use", only when the place can use
 * it, hands it over to be checked again.
 */
export function Propose({
  campaignId,
  kind,
  context,
  fields,
  describe,
  usable,
  onProposal,
  subject,
  disabled,
}: ProposeProps & { campaignId: string }) {
  const { t, i18n } = useTranslation()
  const language: 'es' | 'en' = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [proposals, setProposals] = useState<TableProposal[] | null>(null)
  const forge = useForgeRequest(campaignId)
  // RYT-209: the DM's Treasury checks a stock or loot proposal against the charter before "Use".
  const ProposalCheck = useTreasury()?.ProposalCheck
  const id = useId()
  const list = useRef<HTMLUListElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const stop = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const working = forge.state.phase === 'working'
  const failed = forge.state.phase === 'error'

  // Focus follows what replaces the control just used: the box, "Stop", the list or the opener.
  const focusTo = useRef<'box' | 'stop' | 'list' | 'opener' | null>(null)
  useEffect(() => {
    const key = focusTo.current
    if (!key) return
    const target = { box, stop, list, opener }[key].current
    if (!target) return
    target.focus()
    focusTo.current = null
  })
  useEffect(() => {
    if (failed) box.current?.focus()
  }, [failed])

  const run = async () => {
    if (working) return
    setProposals(null)
    focusTo.current = 'stop'
    const request = [context, text.trim()].filter(Boolean).join('\n')
    const done = await forge.run({
      kind,
      target: 'campaign',
      language,
      request: request || t(`aiForge.propose.default.${kind}`),
      fields: fields ?? {},
    })
    if (!done) return
    setProposals(tableProposals(kind, done.result))
    focusTo.current = 'list'
  }

  if (!open)
    return (
      <Button
        ref={opener}
        variant="light"
        leftSection={<Sparkles size={18} aria-hidden="true" />}
        onClick={() => {
          setOpen(true)
          focusTo.current = 'box'
        }}
        disabled={disabled}
        className="afg-propose-open"
      >
        {t(`aiForge.propose.open.${kind}`)}
      </Button>
    )

  return (
    <section className="afg-propose" aria-labelledby={`${id}-title`}>
      <Text id={`${id}-title`} fw={650} className="afg-propose-title">
        {t(`aiForge.propose.open.${kind}`)}
      </Text>
      <Stack gap="sm">
        <Textarea
          ref={box}
          label={t(`aiForge.propose.describe.${kind}`)}
          placeholder={t(`aiForge.propose.placeholder.${kind}`)}
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
          autosize
          minRows={2}
          maxRows={6}
          maxLength={1500}
          readOnly={working}
        />
        {working ? (
          <Group justify="space-between" wrap="nowrap">
            <StepLine
              step={forge.state.phase === 'working' ? forge.state.step : null}
              correcting={false}
            />
            <Button
              ref={stop}
              variant="default"
              onClick={() => {
                forge.stop()
                focusTo.current = 'box'
              }}
            >
              {t('aiImport.stop')}
            </Button>
          </Group>
        ) : (
          <Group justify="space-between" gap="xs">
            <Button
              variant="subtle"
              onClick={() => {
                setOpen(false)
                focusTo.current = 'opener'
              }}
            >
              {t('action.cancel')}
            </Button>
            <Button variant={proposals ? 'default' : 'light'} onClick={() => void run()}>
              {proposals ? t('aiForge.propose.again') : t('aiForge.propose.run')}
            </Button>
          </Group>
        )}
      </Stack>
      {forge.state.phase === 'error' && (
        <Alert color="red" role="alert">
          {t(aiErrorKey(forge.state.code))}
        </Alert>
      )}
      {proposals && proposals.length === 0 && (
        <Text size="sm" role="status">
          {t('aiForge.propose.none')}
        </Text>
      )}
      {proposals && proposals.length > 0 && (
        <ul
          ref={list}
          tabIndex={-1}
          className="afg-proposals"
          aria-label={t('aiForge.propose.list')}
        >
          {proposals.map((proposal, at) => {
            const line = describe?.(proposal) ?? null
            const title = titleOf(proposal)
            const canUse = usable ? usable(proposal) : true
            const note =
              proposal.kind === 'encounter' || proposal.kind === 'loot'
                ? proposal.note
                : proposal.kind === 'hook'
                  ? proposal.summary
                  : proposal.kind === 'npc'
                    ? proposal.wants
                    : null
            return (
              <li key={at} className="afg-proposal">
                <div className="tw:min-w-0 tw:flex-1">
                  {title && <Text fw={650}>{title}</Text>}
                  {line && <Text size="sm">{line}</Text>}
                  {note && (
                    <Text size="sm" c="dimmed">
                      {note}
                    </Text>
                  )}
                </div>
                {canUse && (
                  <Button
                    variant="light"
                    onClick={() => onProposal(proposal)}
                    aria-label={title ? t('aiForge.propose.useNamed', { name: title }) : undefined}
                  >
                    {t('aiForge.propose.use')}
                  </Button>
                )}
                {ProposalCheck && <ProposalCheck proposal={proposal} shopId={subject?.shopId} />}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
