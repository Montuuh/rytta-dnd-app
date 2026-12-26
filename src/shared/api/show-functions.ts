import type { Json } from './database.generated.ts'

// Reviewed SQL contract for RYT-266 (20270303120000_table_shows): what the DM shows to the table.
// Returns are JSON, validated by the showing adapter against the types below. An OAuth token gets
// 'Forbidden' everywhere, and a campaign, show or person that is not the caller's answers as one that
// does not exist.
//
// Errors: 'Forbidden', 'Invalid request', 'Request mismatch' (a request id reused with other content),
// 'Unavailable' (the file, or the show to repeat, is gone), 'People changed' (somebody chosen left or is
// absent), 'Quota exceeded' (shows or megabytes of the campaign), 'Too many requests' (20 a minute).

export type ShowKind = 'picture' | 'letter' | 'note' | 'poster' | 'card'

/** Files of `shown-pictures`: '<env>/<campaign>/<file>/(full|thumb).(webp|jpg|png)'. */
export type ShownFile = {
  full_path: string
  thumb_path: string | null
  width: number
  height: number
}

/** What a Player may read of one: no label, no other person's id, nor whether others opened it. */
export type MyShowRow = {
  id: string
  campaign_id: string
  campaign: string
  /** The username of whoever shows it; null without one. */
  by: string | null
  kind: ShowKind
  content: Json
  picture: ShownFile | null
  for_all: boolean
  /**
   * When it is not for all: up to three names of who else it was shown to, and how many more. It does not
   * change when one of them is shown something else, which this person must not be able to tell.
   */
  others: string[]
  more: number
  shown_at: string
  until: string
  opened: boolean
  closed: boolean
}
/** get_my_shows, newest first. */
export type MyShowsAnswer = { now: string; shows: MyShowRow[] }

export type LiveShowRow = {
  id: string
  kind: ShowKind
  /** The DM's own name for it; it never leaves for a Player. */
  label: string
  content: Json
  picture: ShownFile | null
  for_all: boolean
  keep: boolean
  shown_at: string
  /** In the order they joined. Leaves out whoever is now looking at another one; whoever came later and can
   * see one for everybody is in, and so is whoever was marked absent after being chosen. */
  people: { user_id: string; state: 'waiting' | 'open' }[]
}
export type ShowPlayerRow = {
  user_id: string
  name: string | null
  character: { id: string; name: string; class_key: string | null } | null
  absent: boolean
}
/** get_dm_shows and show_to_table; `live` newest first. */
export type DmShowsAnswer = { now: string; live: LiveShowRow[]; players: ShowPlayerRow[] }

/** get_table_show: the newest live one for everybody, or null. */
export type TableShowRow = {
  id: string
  kind: ShowKind
  content: Json
  picture: ShownFile | null
  shown_at: string
  until: string
}

/** One of list_shown. */
export type ShownRow = {
  id: string
  kind: ShowKind
  content: Json
  picture: ShownFile | null
  by: string | null
  for_all: boolean
  keep: boolean
  shown_at: string
  /** The chapter its session became; null while the session is open, or without one. */
  episode: { number: number; title: string } | null
  /** For a Player, as in get_my_shows; empty and 0 for the DM. */
  others: string[]
  more: number
  /** For the DM alone. `name` is the character's, else the username. */
  label?: string
  people?: { user_id: string; name: string | null }[]
}
/** next_before is the before_at of the next page, null at the end. */
export type ShownPageAnswer = { items: ShownRow[]; next_before: string | null }

/** Something new, or a former one with its words and its file. */
export type ShowWhat =
  | {
      kind: ShowKind
      content: Record<string, string>
      label: string
      full_path: string | null
      thumb_path: string | null
      width: number | null
      height: number | null
    }
  | { again: string }

export type ShowFunctions = {
  /** The DM. `people` null: everybody, whoever comes later included. → DmShowsAnswer */
  show_to_table: {
    Args: {
      target_campaign: string
      what: ShowWhat
      people: string[] | null
      keep: boolean
      request_id: string
    }
    Returns: Json
  }
  /** The DM: ends one, or all with null. One already ended is no error. */
  stop_showing: {
    Args: { target_campaign: string; target_show: string | null }
    Returns: undefined
  }
  /** The DM: takes it away from everybody. One already gone is no error. */
  remove_shown: { Args: { target_campaign: string; target_show: string }; Returns: undefined }
  /** The DM → DmShowsAnswer */
  get_dm_shows: { Args: { target_campaign: string }; Returns: Json }
  /** What is live for the caller, in every campaign where they are a Player → MyShowsAnswer */
  get_my_shows: { Args: never; Returns: Json }
  /**
   * The first opening and the first closing count; repeating changes nothing. One that is over, or that is
   * not theirs, is 'Forbidden' like one that does not exist.
   */
  mark_show: { Args: { target_show: string; closed: boolean }; Returns: undefined }
  /** → TableShowRow | null */
  get_table_show: { Args: { target_campaign: string }; Returns: Json | null }
  /**
   * The DM: all of them. A Player with Crónicas: their own that are kept; without it, 'Forbidden'. Newest
   * first, 100 at most. → ShownPageAnswer
   */
  list_shown: {
    Args: { target_campaign: string; before_at: string | null; max_rows: number }
    Returns: Json
  }
}

/** Realtime row of public.show_signals: something changed for this person in this campaign. */
export type ShowSignalRow = {
  id: string
  user_id: string
  campaign_id: string
  revision: number
  updated_at: string
}
