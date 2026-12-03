import { z } from 'zod'
import { gpAmount } from '@/shared/lib/money'
export const safeAmount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
export const resourceSchema = z.object({
  // RYT-104: gold in gp with two decimals (0.01 gp = 1 cp).
  gold: gpAmount,
  water_units: safeAmount.max(2147483647),
  rations: safeAmount.max(2147483647),
  exhaustion: safeAmount.max(2147483647),
  revision: safeAmount,
})
export const characterSchema = z.object({
  id: z.uuid(),
  campaign_id: z.uuid(),
  user_id: z.uuid().nullable(),
  name: z.string().trim().min(1).max(100),
  // PostgREST exposes this composite-FK reverse relationship as an array
  // (generated isOneToOne=false). Require exactly one resource row, then normalize.
  character_resources: resourceSchema
    .array()
    .length(1)
    .transform((rows) => rows[0]!),
})
export type Character = z.infer<typeof characterSchema>
export type Resources = z.infer<typeof resourceSchema>
export type CharacterAction =
  | { kind: 'assign'; characterId: string; userId: string }
  | { kind: 'create'; name: string }
  | { kind: 'invite'; characterId: string; email: string }
  | { kind: 'unassign'; characterId: string; expectedUser: string }
  | {
      kind: 'resources'
      characterId: string
      values: Resources
      requestId: string
      /** RYT-211: why the gold changed, optional (<= 200); sent only when the gold changed. */
      goldReason?: string
    }
  | { kind: 'liveSharing'; characterId: string; enabled: boolean }
  // RYT-044: a Player's own roster.
  | { kind: 'createOwn'; name: string; requestId: string }
  | { kind: 'activate'; characterId: string }
  | { kind: 'archive' | 'restore'; characterId: string }
  // RYT-079: the DM marks a character absent or present.
  | { kind: 'absent'; characterId: string; absent: boolean }
