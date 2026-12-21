import type { CampaignStart } from './campaign-start'
import type { DmHomePrep } from './dm-home'
import { presetOf, type ModulePreset } from './module-presets'

/** RYT-246: the five lines of "Prepara tu mesa", in the order a DM does them. */
export const tablePrepKeys = ['modules', 'storeroom', 'invite', 'encounter', 'session'] as const
export type TablePrepKey = (typeof tablePrepKeys)[number]

export type TablePrepLine = {
  key: TablePrepKey
  /** `next` is the first line not done: the only filled action. */
  state: 'done' | 'next' | 'todo'
  /** Lo que ven tus jugadores: the preset the modules equal. */
  preset?: ModulePreset
  /** Almacén: objects in the storeroom. Invita: players at the table. */
  count?: number
}

export type TablePrepInput = {
  /** The campaign's start record; null for campaigns created before RYT-246. */
  start: CampaignStart | null
  /** RYT-255 (M9): the facts get_dm_home reads for every campaign; they take over from `start`. */
  prep?: DmHomePrep | null
  /** The campaign's Player modules. */
  modules: readonly string[]
  members: readonly { role: string }[]
  pendingInvitations: number
  /** Table join requests waiting for the DM (RYT-245). */
  joinRequests?: number
  /** Encounters of the campaign, whatever their status. */
  encounters: number
}

/**
 * Where each line stands, from what the server and the lists hold:
 * - modules: done once the start record exists, because the modules were chosen at creation; for
 *   an older campaign (M9), when its modules equal a preset or Players see more than Grupo alone;
 * - storeroom: done when it holds any item (archived ones do not count);
 * - invite: a Player member (from the list or the facts), a pending invitation or a join request;
 * - encounter: any encounter exists;
 * - session: the first live note or the first encounter started (`session_started`, K2).
 */
export function tablePrepLines(input: TablePrepInput): TablePrepLine[] {
  const facts = input.prep ?? null
  const start = input.start
  const players = input.members.filter((member) => member.role === 'player').length
  const preset = presetOf(input.modules)
  const storeroom = facts ? facts.storeroom_live : (start?.storeroom_live ?? 0)
  const done: Record<TablePrepKey, boolean> = {
    modules: facts
      ? facts.recorded || preset !== 'custom' || input.modules.some((key) => key !== 'party')
      : start !== null,
    storeroom: storeroom > 0,
    invite:
      players > 0 ||
      (facts?.players ?? 0) > 0 ||
      input.pendingInvitations > 0 ||
      (input.joinRequests ?? 0) > 0,
    encounter: input.encounters > 0,
    session: facts ? facts.session_started : start?.session_started === true,
  }
  const next = tablePrepKeys.find((key) => !done[key])
  return tablePrepKeys.map((key) => {
    const line: TablePrepLine = { key, state: done[key] ? 'done' : key === next ? 'next' : 'todo' }
    if (key === 'modules') line.preset = preset
    if (key === 'storeroom') line.count = storeroom
    if (key === 'invite') line.count = facts ? Math.max(players, facts.players) : players
    return line
  })
}

/** "k de 5": how many lines are done, and the first one that is not. */
export function tablePrepProgress(lines: readonly TablePrepLine[]) {
  const done = lines.filter((line) => line.state === 'done').length
  return {
    done,
    total: lines.length,
    next: lines.find((line) => line.state === 'next')?.key ?? null,
  }
}

/** The card shows for a new campaign the DM has not hidden, until the five lines are done (K4);
 * then "Pendiente" comes back. Without `prep`, campaigns without a start record never show it;
 * with it (RYT-255, M9) every campaign does, until hidden or complete. */
export function showsTablePrep(
  start: CampaignStart | null,
  lines: readonly TablePrepLine[],
  prep?: DmHomePrep | null,
) {
  const incomplete = tablePrepProgress(lines).done < lines.length
  if (prep) return !prep.hidden && incomplete
  return start !== null && !start.prep_hidden && incomplete
}
