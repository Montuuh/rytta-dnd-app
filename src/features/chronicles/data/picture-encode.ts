import { encodePicture as encodeWithin } from '@/shared/lib/picture-encode'
import { pictureLimits } from '../domain/album'

/**
 * RYT-009 (Á6): a photo or drawing as the album keeps it: the long side at most 2560 px within
 * 4 MB, and a 480 px thumbnail.
 */
export const encodePicture = (file: File) => encodeWithin(file, pictureLimits)
