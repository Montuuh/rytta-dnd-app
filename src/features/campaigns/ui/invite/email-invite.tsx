import { useEffect, useRef, useState } from 'react'
import { Button, Stack, Text, Textarea } from '@mantine/core'
import { Check, CircleAlert, Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { useCampaignAction } from '../../api'
import { MembershipError } from '../../domain/campaign'
import { parseInviteAddresses, type InviteAddresses } from '../../domain/invite-addresses'
import { InviteInstructions } from '../invite-instructions'

export type InviteOutcome =
  'invited' | 'member' | 'full' | 'too-many' | 'recipient' | 'declined' | 'offline' | 'failed'
export type InviteResult = { email: string; outcome: InviteOutcome }

function outcomeOf(error: unknown): InviteOutcome {
  if (error instanceof MembershipError)
    switch (error.reason) {
      case 'already-member':
        return 'member'
      // Each limit by name, so the DM knows what to do about it.
      case 'member-limit':
        return 'full'
      case 'too-many-invitations':
        return 'too-many'
      case 'recipient-limit':
        return 'recipient'
      case 'invitation-declined':
        return 'declined'
      default:
        return 'failed'
    }
  return error instanceof Error && error.message === 'Offline' ? 'offline' : 'failed'
}

const outcomeIcon = (outcome: InviteOutcome) =>
  outcome === 'invited'
    ? Check
    : outcome === 'member' || outcome === 'declined'
      ? Info
      : CircleAlert

/**
 * RYT-245 (I8 A): several addresses at once, each checked here with a message in the app's
 * language, one invitation per address on the server, and a result line for each. The text to
 * send carries the table link.
 */
export function EmailInvite({
  campaignId,
  campaignName,
  link,
  initial,
  onDone,
}: {
  campaignId: string
  campaignName: string
  link: string | null
  /** Results to show at once: "Compartir de nuevo" on a sent invitation. */
  initial?: InviteResult[]
  onDone: () => void
}) {
  const { t } = useTranslation()
  const action = useCampaignAction()
  const field = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<Exclude<InviteAddresses, { ok: true }> | null>(null)
  const [progress, setProgress] = useState<{ done: number; count: number } | null>(null)
  const [results, setResults] = useState<InviteResult[] | null>(initial ?? null)
  // Arriving from the invitation's row, the field takes focus (the dialog's own autofocus has run).
  useEffect(() => {
    if (!initial) focusWhenReady(() => field.current)
  }, [initial])

  // Only what is wrong is marked: the malformed addresses, not the whole field.
  const message = (() => {
    if (!problem) return null
    switch (problem.reason) {
      case 'empty':
        return t('invite.email.empty')
      case 'invalid':
        return (
          <>
            {t('invite.email.invalid', { count: problem.invalid.length })}{' '}
            {problem.invalid.map((entry, at) => (
              <span key={entry}>
                {at > 0 && ', '}
                <mark className="invite-bad-address user-copy">{entry}</mark>
              </span>
            ))}
          </>
        )
      case 'too-many':
        return t('invite.email.tooMany', { count: problem.count })
    }
  })()

  const submit = async () => {
    if (progress) return
    const parsed = parseInviteAddresses(text)
    if (!parsed.ok) {
      setProblem(parsed)
      field.current?.focus()
      return
    }
    setProblem(null)
    const out: InviteResult[] = []
    setProgress({ done: 0, count: parsed.addresses.length })
    for (const email of parsed.addresses) {
      try {
        await action.mutateAsync({ kind: 'invite', campaignId, email })
        out.push({ email, outcome: 'invited' })
      } catch (error) {
        out.push({ email, outcome: outcomeOf(error) })
      }
      setProgress({ done: out.length, count: parsed.addresses.length })
    }
    setProgress(null)
    // What did not go out stays in the field for the next round.
    setText(
      out
        .filter((r) => r.outcome === 'offline' || r.outcome === 'failed')
        .map((r) => r.email)
        .join('\n'),
    )
    setResults(out)
    focusWhenReady('#invite-results-title')
  }

  if (results) {
    const invited = results.filter((r) => r.outcome === 'invited').map((r) => r.email)
    const solo = initial !== undefined && results.length === 1
    const more = (
      <Button
        variant="default"
        onClick={() => {
          setResults(null)
          focusWhenReady(() => field.current)
        }}
      >
        {t('invite.email.more')}
      </Button>
    )
    return (
      <Stack gap="md">
        {!solo && (
          <section aria-labelledby="invite-results-title" className="invite-screen">
            <h3 id="invite-results-title" className="invite-results-title" tabIndex={-1}>
              {t('invite.email.results')}
            </h3>
            <ul className="rows invite-results">
              {results.map((result) => {
                const Icon = outcomeIcon(result.outcome)
                return (
                  <li
                    key={result.email}
                    className="rows-line invite-result"
                    data-outcome={result.outcome}
                  >
                    <span className="invite-result-icon" aria-hidden="true">
                      <Icon size={16} />
                    </span>
                    <span className="invite-result-text">
                      <span className="invite-result-email user-copy">{result.email}</span>
                      <span className="invite-muted">
                        {t(`invite.email.result.${result.outcome}`)}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
        {invited.length > 0 && (
          <InviteInstructions
            emails={invited}
            campaign={campaignName}
            link={link}
            onClose={onDone}
            more={solo ? undefined : more}
          />
        )}
        {invited.length === 0 && more}
      </Stack>
    )
  }

  return (
    <form
      noValidate
      className="invite-screen"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <Textarea
        ref={field}
        label={t('invite.email.label')}
        description={t('invite.email.hint')}
        value={text}
        onChange={(event) => {
          setText(event.currentTarget.value)
          if (problem) setProblem(null)
        }}
        // The message names what is wrong; the field itself is not painted red.
        error={message && <span role="alert">{message}</span>}
        withErrorStyles={false}
        autosize
        minRows={3}
        maxRows={8}
        autoComplete="email"
        inputMode="email"
        spellCheck={false}
        autoCapitalize="none"
        data-autofocus
      />
      <Text size="sm" c="dimmed">
        {t('invite.email.note')}
      </Text>
      <Button type="submit" loading={!!progress} fullWidth>
        {t('invite.email.submit')}
      </Button>
      <p className="invite-status" role="status">
        {progress ? t('invite.email.sending', progress) : ''}
      </p>
    </form>
  )
}
