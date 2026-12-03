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
}
