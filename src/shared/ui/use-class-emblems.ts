import { useContext } from 'react'
import { useQueries } from '@tanstack/react-query'
import { packImageOptions } from '@/shared/api/pack-images'
import { classEmblem, faceEmblem, type FaceEmblem } from '@/shared/lib/class-emblem'
import { firstRead } from '@/shared/lib/first-read'
import { PackImagesContext } from './pack-images-context'

type Key = string | null | undefined

/**
 * RYT-172, RYT-269: the emblems of the open campaign by class key. `ofClass` is the class's own (a
 * fight token's badge); `ofFace` stands for a character without a portrait and always has one, or
 * says that it is coming. Each pack picture is signed once for the whole campaign; while it is not
 * known whether a pack has one, no painting takes its place.
 */
export function useClassEmblemsFor(userId: string | undefined) {
  const packs = useContext(PackImagesContext)
  const paths = [...new Set(packs.class.values())]
  const signed = useQueries({ queries: paths.map((path) => packImageOptions(userId, path)) })
  const pictures = new Map(paths.map((path, at) => [path, signed[at]]))
  const read = (key: Key) => {
    const path = key ? packs.class.get(key) : undefined
    const picture = path ? pictures.get(path) : undefined
    return {
      waiting: Boolean(key) && (packs.pending || (picture !== undefined && firstRead(picture))),
      url: picture?.data,
    }
  }
  return {
    ofClass: (key: Key) => {
      const { waiting, url } = read(key)
      return waiting ? null : classEmblem(key, url)
    },
    /** `reading`: the class itself is on its first reading. */
    ofFace: (key: Key, reading = false): FaceEmblem => {
      const { waiting, url } = read(key)
      return waiting || (key === undefined && reading) ? 'waiting' : faceEmblem(key, url)
    },
  }
}
