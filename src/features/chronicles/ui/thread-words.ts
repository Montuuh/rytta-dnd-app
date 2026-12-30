import {
  Crown,
  Eye,
  Flame,
  Handshake,
  Heart,
  KeyRound,
  Link2,
  Scroll,
  Shield,
  Skull,
  Star,
  Swords,
  type LucideIcon,
} from 'lucide-react'
import { notifications } from '@mantine/notifications'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import type { Person } from '../domain/chronicle'
import type { ZoneCount } from './thread-context'
import type { Arrow, KindIcon, Stroke, Thread, ThreadKind } from '../domain/threads'

export const kindIconOf: Record<KindIcon, LucideIcon> = {
  heart: Heart,
  swords: Swords,
  shield: Shield,
  crown: Crown,
  skull: Skull,
  eye: Eye,
  scroll: Scroll,
  link: Link2,
  handshake: Handshake,
  flame: Flame,
  star: Star,
  key: KeyRound,
}

/** The dash pattern of a stroke at a width; solid and double have none. */
export const dashes = (stroke: Stroke, width: number) =>
  stroke === 'dashed'
    ? `${width * 4} ${width * 3}`
    : stroke === 'dotted'
      ? `0 ${width * 2.6}`
      : undefined

/** A thread's words on the map: the motive, said as a doubt when it is not confirmed (H5). */
export function motiveText(t: TFunction, thread: Pick<Thread, 'motive' | 'certainty'>) {
  const text = thread.motive.trim()
  if (!text) return ''
  if (thread.certainty === 'suspected') return t('threads.thread.suspected', { text })
  if (thread.certainty === 'rumour') return t('threads.thread.rumour', { text })
  return text
}

/** What a zone holds, in words. */
export const zoneCountWords = (t: TFunction, count: ZoneCount) => [
  ...(count.threads ? [t('threads.news.threads', { count: count.threads })] : []),
  ...(count.people !== null ? [t('threads.zone.people', { count: count.people })] : []),
  ...(count.plots > 0 ? [t('threads.zone.plots', { count: count.plots })] : []),
]

/** How a kind's direction reads between two names. */
export const arrowGlyphs: Record<Arrow, string> = { end: '→', both: '↔', none: '—' }

/** A thread named in its own direction, "Celia → Enmity → Elenor" (m5). */
export function threadName(
  t: TFunction,
  thread: Pick<Thread, 'kind_id' | 'from_person' | 'to_person'>,
  kinds: Map<string, ThreadKind>,
  people: Map<string, Person>,
) {
  const kind = kinds.get(thread.kind_id)
  return t('threads.thread.label', {
    kind: kind?.name ?? '',
    from: people.get(thread.from_person)?.name ?? '',
    to: people.get(thread.to_person)?.name ?? '',
    arrow: arrowGlyphs[kind?.arrow ?? 'none'],
  })
}

const mapCodes = ['forbidden', 'stale', 'invalid', 'gone', 'removed'] as const

/** A refused map write in words; quotas, taken names and kinds in use have their own. */
export function useMapSaveFailed() {
  const { t } = useTranslation()
  return (error: unknown) => {
    const message = error instanceof Error ? error.message : ''
    const text =
      message === 'in-use'
        ? t('threads.saveError.inUse')
        : message === 'quota'
          ? t('threads.saveError.quota')
          : message === 'taken'
            ? t('threads.saveError.taken')
            : t(
                `chronicles.saveError.${mapCodes.find((code) => code === message) ?? 'unavailable'}`,
              )
    // At the foot of the screen, like the map's other notices.
    notifications.show({ color: 'red', message: text, position: 'bottom-center' })
  }
}

export type PaletteName =
  'green' | 'pink' | 'blue' | 'red' | 'gold' | 'violet' | 'sand' | 'teal' | 'orchid'

/** Names of the palette's colours, for screen readers; another colour reads as its code. */
export const paletteNames: Record<string, PaletteName> = {
  '#9fd0a8': 'green',
  '#f08aa8': 'pink',
  '#8fb6f0': 'blue',
  '#f0705a': 'red',
  '#e8c46a': 'gold',
  '#c3a8ee': 'violet',
  '#cbb699': 'sand',
  '#7fd1cf': 'teal',
  '#d9a3d8': 'orchid',
}
