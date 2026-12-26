import { useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { Button, Textarea } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { caretAfter } from '../domain/join-notes'
import { lengthOf, paperLimit, type Paper } from '../domain/paper'

/** From here on the count says how much is left. */
const countFrom = 3800

/** The DM's paper, tucked into the edge of the leaf. It saves by itself and only says when it cannot. */
export function PaperSlip({ paper }: { paper: Paper }) {
  const { t, i18n } = useTranslation()
  const { text, trouble, kept } = useSyncExternalStore(paper.subscribe, paper.get, paper.get)
  const id = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  /** The text as the hand left it, and where the hand was. */
  const hand = useRef({ text: '', caret: 0 })
  useLayoutEffect(() => {
    const area = field.current
    if (!area || text === null) return
    const { text: before, caret } = hand.current
    // Another device's lines came in while the DM was writing: the caret stays with its words.
    if (before !== text && document.activeElement === area) {
      const at = caretAfter(before, text, caret)
      area.setSelectionRange(at, at)
      hand.current = { text, caret: at }
    } else hand.current.text = text
  }, [text])
  // Closed with the field in hand. It sends nothing: the paper goes on by itself, unless this is
  // somebody signing out.
  useEffect(() => () => paper.release(), [paper])
  if (text === null)
    return (
      <div className="chs-slip">
        <div className="chs-paper" aria-hidden="true">
          <Skeleton />
          <Skeleton />
        </div>
      </div>
    )
  const used = lengthOf(text)
  const extra = used - paperLimit
  const number = new Intl.NumberFormat(i18n.language)
  const follow = (area: HTMLTextAreaElement) => {
    hand.current = { text: area.value, caret: area.selectionStart }
  }
  return (
    <div className="chs-slip">
      <div className="chs-paper">
        <Textarea
          ref={field}
          variant="unstyled"
          autosize
          minRows={2}
          maxRows={14}
          aria-label={t('cheat.mine.paper')}
          aria-describedby={`${id}-count`}
          placeholder={t('cheat.mine.paperHint')}
          value={text}
          onFocus={paper.hold}
          onBlur={() => {
            paper.release()
            void paper.push()
          }}
          onSelect={(event) => follow(event.currentTarget)}
          onChange={({ currentTarget }) => {
            follow(currentTarget)
            paper.write(currentTarget.value)
          }}
        />
        <div className="chs-paper-foot">
          {trouble === 'failed' ? (
            <span className="chs-unsaved" role="alert">
              {t('cheat.mine.unsaved')}
              <Button variant="transparent" onClick={() => void paper.push()}>
                {t('common.retry')}
              </Button>
            </span>
          ) : (
            <span className="chs-unsaved" role="status">
              {(trouble === 'waiting' || !kept) &&
                t(kept ? 'cheat.mine.waiting' : 'cheat.mine.unkept')}
            </span>
          )}
          <span id={`${id}-count`} className="chs-count" data-over={extra > 0 || undefined}>
            {extra > 0
              ? t('cheat.mine.over', { count: extra, extra: number.format(extra) })
              : used >= countFrom &&
                t('cheat.mine.length', {
                  used: number.format(used),
                  most: number.format(paperLimit),
                })}
          </span>
        </div>
      </div>
    </div>
  )
}
