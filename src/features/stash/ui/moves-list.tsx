import { useState } from 'react'
import { Alert, Button, UnstyledButton } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { useStashMoves } from '../api'
import type { MovesOf } from '../data/repository'
import { joinMoves, movedName, moveText, moveWhen } from '../domain/moves'
import type { Stash, StashMove } from '../domain/stash'
import { DmFace, Face } from './face'
import { useGp, withCount } from './format'
import { ThingPicture } from './thing-picture'
import { useNow } from './use-now'

/**
 * RYT-265 (G10): who took and left what, for everybody to read, with "Devolver" on one's own. The
 * newest come with the stash; the rest are asked for.
 */
export function MovesList({
  campaignId,
  of,
  stash,
  givingBack,
  onGiveBack,
}: {
  campaignId: string
  of: MovesOf
  stash: Stash
  /** The request being given back now. */
  givingBack?: string | null
  onGiveBack?: (move: StashMove, item: string) => void
}) {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const gp = useGp()
  const [all, setAll] = useState(false)
  const older = useStashMoves(campaignId, of, all)
  const first = of === 'things' ? stash.moves : stash.gold_moves
  const more = of === 'things' ? stash.more_moves : stash.more_gold
  const pages = all ? older.data?.pages : undefined
  const rows = joinMoves(pages ? pages.flatMap((page) => page.moves) : first)
  const hasMore = pages ? older.hasNextPage : more
  const busy = all && (older.isPending || older.isFetchingNextPage)
  const classOf = new Map(stash.people.map((entry) => [entry.character_id, entry.class_key]))
  if (rows.length === 0) return null
  return (
    <>
      <ul className="stash-moves">
        {rows.map((move) => {
          const item = move.item
            ? withCount(movedName(move.item, i18n.language), move.quantity ?? 1)
            : t('inventory.ledger.unknownItem')
          const names = { dm: t('stash.dm'), someone: t('stash.someone'), item }
          const line = moveText(move, names)
          const when = moveWhen(move.at, now, i18n.language)
          const action =
            move.returnable < (move.quantity ?? 0)
              ? t('stash.giveBackSome', { n: move.returnable })
              : t('stash.giveBack')
          return (
            <li
              key={`${move.group_id}:${move.kind}:${move.item?.definition_id}:${move.item?.custom_name}:${move.who?.character_id}`}
              className="stash-move"
            >
              <span className="stash-move-face">
                {move.by_dm !== false ? (
                  <DmFace name={line.values.dm} size={44} />
                ) : (
                  <Face
                    campaignId={campaignId}
                    person={{
                      character_id: move.who?.character_id ?? '',
                      name: line.values.who,
                      class_key: classOf.get(move.who?.character_id ?? ''),
                    }}
                    size={44}
                  />
                )}
                {move.item && (
                  <span className="stash-move-thing" aria-hidden="true">
                    <ThingPicture item={move.item} size={40} />
                  </span>
                )}
              </span>
              <span className="stash-move-text">
                <span className="stash-move-line user-copy">{t(line.key, line.values)}</span>
                <time dateTime={move.at}>{t(when.key, when.values)}</time>
              </span>
              {move.gold !== null && (
                <span className="stash-move-gold">
                  {move.gold > 0 ? '+' : '−'}
                  {gp(Math.abs(move.gold))}
                </span>
              )}
              {onGiveBack && move.returnable > 0 && (
                <Button
                  variant="default"
                  size="compact-md"
                  className="stash-move-back"
                  aria-label={t('stash.giveBackLabel', { action, item })}
                  aria-disabled={givingBack ? true : undefined}
                  onClick={() =>
                    !givingBack &&
                    onGiveBack(
                      move,
                      move.item
                        ? withCount(movedName(move.item, i18n.language), move.returnable)
                        : item,
                    )
                  }
                >
                  {givingBack === move.group_id ? t('stash.givingBack') : action}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      {all && older.isError && (
        <Alert color="red" role="alert">
          {t('stash.movesError')}{' '}
          <Button variant="subtle" onClick={() => void older.refetch()}>
            {t('common.retry')}
          </Button>
        </Alert>
      )}
      {hasMore && !(all && older.isError) && (
        <UnstyledButton
          className="quiet-link stash-more"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (busy) return
            if (all) void older.fetchNextPage()
            else setAll(true)
          }}
        >
          {busy ? t('common.loading') : t('stash.more')}
        </UnstyledButton>
      )}
    </>
  )
}
