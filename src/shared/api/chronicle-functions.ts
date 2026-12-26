import type { Json } from './database.generated'

// Reviewed SQL contract for the RYT-213 chronicle migration (20270110120000_chronicles_cast);
// regenerate from local Supabase when the stack is available.
type Element = { target_campaign: string; expected_revision: number | null; payload: Json }

export type ChronicleFunctions = {
  get_chronicles: { Args: { target_campaign: string }; Returns: Json }
  save_chronicle_episode: { Args: Element & { target_episode: string }; Returns: Json }
  delete_chronicle_episode: {
    Args: { target_campaign: string; target_episode: string; expected_revision: number }
    Returns: Json
  }
  rename_chronicle_group: {
    Args: {
      target_campaign: string
      field: string
      from_name: string
      to_name: string
      only_people: string[] | null
    }
    Returns: Json
  }
  save_chronicle_person: { Args: Element & { target_person: string }; Returns: Json }
  archive_chronicle_person: {
    Args: {
      target_campaign: string
      target_person: string
      expected_revision: number
      archived: boolean
    }
    Returns: Json
  }
  save_chronicle_note: {
    Args: { target_campaign: string; target_person: string; body: string }
    Returns: Json
  }
  save_chronicle_fact: { Args: Element & { target_fact: string }; Returns: Json }
  delete_chronicle_fact: {
    Args: { target_campaign: string; target_fact: string; expected_revision: number }
    Returns: Json
  }
  list_chronicle_history: {
    Args: { target_campaign: string; kind: string; element: string }
    Returns: Json
  }
  list_chronicle_person_history: {
    Args: { target_campaign: string; target_person: string }
    Returns: Json
  }
  restore_chronicle_revision: {
    Args: { target_campaign: string; target_revision: number }
    Returns: Json
  }
  // RYT-009 (20270111120000_chronicles_album): the album and portraits.
  get_chronicle_album: { Args: { target_campaign: string }; Returns: Json }
  add_chronicle_picture: {
    Args: { target_campaign: string; target_picture: string; payload: Json }
    Returns: Json
  }
  save_chronicle_picture: { Args: Element & { target_picture: string }; Returns: Json }
  remove_chronicle_picture: {
    Args: {
      target_campaign: string
      target_picture: string
      expected_revision: number
      removed: boolean
    }
    Returns: Json
  }
  save_chronicle_album: {
    Args: {
      target_campaign: string
      target_album: string
      expected_revision: number | null
      name: string
    }
    Returns: Json
  }
  delete_chronicle_album: {
    Args: { target_campaign: string; target_album: string; expected_revision: number }
    Returns: Json
  }
  set_chronicle_portrait: {
    Args: {
      target_campaign: string
      target_person: string
      expected_revision: number
      target_picture: string | null
    }
    Returns: Json
  }
  // RYT-214 (20270112120000_chronicles_threads): the map of threads.
  get_chronicle_map: { Args: { target_campaign: string; locale: string }; Returns: Json }
  save_chronicle_kind: { Args: Element & { target_kind: string }; Returns: Json }
  delete_chronicle_kind: {
    Args: {
      target_campaign: string
      target_kind: string
      expected_revision: number
      move_to: string | null
    }
    Returns: Json
  }
  save_chronicle_thread: { Args: Element & { target_thread: string }; Returns: Json }
  delete_chronicle_thread: {
    Args: { target_campaign: string; target_thread: string; expected_revision: number }
    Returns: Json
  }
  // RYT-238 (20270202120000_chronicle_factions): memberships of factions.
  save_chronicle_membership: { Args: Element & { target_membership: string }; Returns: Json }
  delete_chronicle_membership: {
    Args: { target_campaign: string; target_membership: string; expected_revision: number }
    Returns: Json
  }
  // RYT-240 (20270210120000_chronicle_batch): several of these writes in one transaction.
  apply_chronicle_batch: { Args: { target_campaign: string; operations: Json }; Returns: Json }
  save_chronicle_sticky: { Args: Element & { target_sticky: string }; Returns: Json }
  delete_chronicle_sticky: {
    Args: { target_campaign: string; target_sticky: string; expected_revision: number }
    Returns: Json
  }
  save_chronicle_zone: { Args: Element & { target_zone: string }; Returns: Json }
  delete_chronicle_zone: {
    Args: { target_campaign: string; target_zone: string; expected_revision: number }
    Returns: Json
  }
  save_chronicle_plot: { Args: Element & { target_plot: string }; Returns: Json }
  delete_chronicle_plot: {
    Args: { target_campaign: string; target_plot: string; expected_revision: number }
    Returns: Json
  }
  move_chronicle_people: { Args: { target_campaign: string; payload: Json }; Returns: Json }
  // 20270124120000_chronicle_arrangements: one transaction for many elements, with an undo record.
  arrange_chronicle_map: { Args: { target_campaign: string; payload: Json }; Returns: Json }
  undo_chronicle_arrangement: {
    Args: { target_campaign: string; target_arrangement: string }
    Returns: Json
  }
  // RYT-216 (20270116120000_chronicles_book): the book.
  get_chronicle_book: { Args: { target_campaign: string }; Returns: Json }
  get_chronicle_chapter: {
    Args: { target_campaign: string; target_chapter: string }
    Returns: Json
  }
  create_chronicle_chapter: {
    Args: { target_campaign: string; target_chapter: string; payload: Json }
    Returns: Json
  }
  save_chronicle_chapter: {
    Args: Element & { target_chapter: string; expected_revision: number }
    Returns: Json
  }
  set_chronicle_pen: {
    Args: { target_campaign: string; target_chapter: string; action: string }
    Returns: Json
  }
  save_chronicle_part: { Args: Element & { target_part: string }; Returns: Json }
  delete_chronicle_part: {
    Args: { target_campaign: string; target_part: string; expected_revision: number }
    Returns: Json
  }
  delete_chronicle_chapter: {
    Args: { target_campaign: string; target_chapter: string; expected_revision: number }
    Returns: Json
  }
  order_chronicle_book: {
    Args: { target_campaign: string; expected_order: number; entries: Json }
    Returns: Json
  }
  list_chronicle_chapter_versions: {
    Args: { target_campaign: string; target_chapter: string }
    Returns: Json
  }
  get_chronicle_chapter_version: {
    Args: { target_campaign: string; target_chapter: string; target_version: number }
    Returns: Json
  }
  restore_chronicle_chapter_version: {
    Args: {
      target_campaign: string
      target_chapter: string
      target_version: number
      expected_revision: number
    }
    Returns: Json
  }
  // RYT-217 (20270117120000_chronicles_blocks): notes on a chapter.
  save_chronicle_book_note: {
    Args: {
      target_campaign: string
      target_note: string
      expected_revision: number | null
      payload: Json
    }
    Returns: Json
  }
  delete_chronicle_book_note: {
    Args: { target_campaign: string; target_note: string; expected_revision: number }
    Returns: Json
  }
  // Crónicas audit (20270123120000_chronicle_audit_fixes): erasing, removed chapters, secrets.
  redact_chronicle_revision: {
    Args: { target_campaign: string; target_revision: number }
    Returns: Json
  }
  redact_chronicle_chapter_version: {
    Args: { target_campaign: string; target_chapter: string; target_version: number }
    Returns: Json
  }
  list_chronicle_removed_chapters: { Args: { target_campaign: string }; Returns: Json }
  restore_chronicle_chapter: {
    Args: { target_campaign: string; target_chapter: string }
    Returns: Json
  }
  set_chronicle_kind_secret: {
    Args: {
      target_campaign: string
      target_kind: string
      expected_revision: number
      secret: boolean
    }
    Returns: Json
  }
  set_chronicle_zone_secret: {
    Args: {
      target_campaign: string
      target_zone: string
      expected_revision: number
      secret: boolean
    }
    Returns: Json
  }
  set_chronicle_album_secret: {
    Args: {
      target_campaign: string
      target_album: string
      expected_revision: number
      secret: boolean
    }
    Returns: Json
  }
  // RYT-218 (20270119120000_chronicle_live_notes): live notes and the session draft.
  get_chronicle_live: { Args: { target_campaign: string }; Returns: Json }
  get_chronicle_session_notes: {
    Args: { target_campaign: string; target_chapter: string }
    Returns: Json
  }
  add_chronicle_live_note: {
    Args: { target_campaign: string; target_note: string; payload: Json }
    Returns: Json
  }
  delete_chronicle_live_note: {
    Args: { target_campaign: string; target_note: string }
    Returns: Json
  }
  close_chronicle_session: {
    Args: {
      target_campaign: string
      target_session: string
      target_chapter: string
      payload: Json
    }
    Returns: Json
  }
  // RYT-258 (20270222120000_chronicle_cover): the cover. close_chronicle_session's payload also takes
  // summary, summary_revision and share (20270223120000_session_summary_in_the_episode).
  get_last_summary: { Args: { target_campaign: string }; Returns: Json }
  open_chronicle_place: { Args: { target_campaign: string; place: string }; Returns: Json }
  write_chronicle_summary: { Args: Element & { target_chapter: string }; Returns: Json }
}
