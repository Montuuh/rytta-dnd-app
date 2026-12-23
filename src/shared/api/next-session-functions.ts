import type { Json } from './database.generated'

// Reviewed SQL contract for RYT-263 (20270226120000_next_session). The four functions answer the
// same object, validated by the next-session adapter; set_next_session adds `change`. Errors:
// 'Forbidden', 'Stale revision' (another date, day or revision than the one seen), 'Answers closed'
// (the game has started), 'Too many requests' (over 20 answers a minute), 'Invalid date',
// 'Invalid time zone', 'Invalid request' and 'Request mismatch' (a request id reused for another call
// or by another account).
export type NextSessionFunctions = {
  /** The DM (20270301120000): tonight's date ends and who was left absent is back. Closing a live
      session does the same by itself. */
  finish_game: { Args: { target_campaign: string }; Returns: undefined }
  get_next_session: { Args: { target_campaign: string }; Returns: Json }
  /** The DM. `seen_*` is the date on screen, null for none. */
  set_next_session: {
    Args: {
      target_campaign: string
      /** 'YYYY-MM-DD' and 'HH:MM', read in `session_zone`. */
      session_day: string
      session_time: string
      session_zone: string
      session_place: string
      session_note: string
      seen_session: string | null
      seen_revision: number | null
      request_id: string
    }
    Returns: Json
  }
  /** Also a date that is over, by `last.id`: `seen_revision` is not compared then. */
  remove_next_session: {
    Args: {
      target_campaign: string
      seen_session: string
      seen_revision: number
      request_id: string
    }
    Returns: Json
  }
  /** A Player, for themselves. `seen_day` is the `day_revision` on screen. */
  answer_next_session: {
    Args: {
      target_campaign: string
      target_session: string
      seen_day: number
      going: boolean
      answer_note: string
      request_id: string
    }
    Returns: Json
  }
}
