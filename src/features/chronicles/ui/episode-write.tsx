import { useLocation, useParams } from 'react-router'
import { writeTarget } from '../domain/episode-route'
import { SummaryEditor } from './summary-editor'

/**
 * RYT-258: the outlet of `episode/:chapterId/write` and `episode/new/write?e=3`, where the summary's
 * editor mounts. It takes the whole page: the shell draws no painting, title or tabs around it.
 */
export function EpisodeWrite() {
  const { chapterId } = useParams()
  return <SummaryEditor target={writeTarget(chapterId, useLocation().search)} />
}
