import type { Json } from './database.generated'

// Reviewed SQL contract for RYT-264 (20270227120000_notices): notices on the phone, about the caller's
// own devices only. Every function answers 'Forbidden' to an OAuth token. The four functions of the
// sender (push_claim, push_settle, push_sender_keys, push_store_sender_keys) are for service_role and
// have no place here: their contract is supabase/functions/_shared/push/types.ts.

/** `show` (20270303140000_table_shows_notices): when the DM shows the Player something. */
export type NoticeSwitch = 'turn' | 'gift' | 'next' | 'join' | 'show'

/** What register_push_device, set_push_device and mute_push_device answer. */
export type PushDevice = {
  id: string
  switches: Record<NoticeSwitch, boolean>
  /** Null once it is over. */
  muted_until: string | null
}

export type PushFunctions = {
  /** { open, public_key }. While open is false (closed for this account, or no key yet) the key is null. */
  get_push_config: { Args: Record<string, never>; Returns: Json }
  /**
   * Creates or refreshes this browser's row and answers a PushDevice. `switches` is read only when the
   * row is new or changes account. Needs a live sign-in: a token whose session ended is 'Forbidden'.
   * Errors: 'Closed', 'Invalid subscription' (keys that are not keys, a vapid_public that is not the
   * current one, or an address registered with other keys), 'Unsupported push service' and
   * 'Invalid request' (switches or language). A zone the server does not know becomes Etc/UTC.
   */
  register_push_device: {
    Args: {
      subscription: { endpoint: string; p256dh: string; auth: string; vapid_public: string }
      language: 'es' | 'en'
      time_zone: string
      switches: Partial<Record<NoticeSwitch, boolean>>
    }
    Returns: Json
  }
  /**
   * Only the keys present change: turn, gift, next, join, show, language, time_zone. Answers a PushDevice.
   * Errors: 'Closed', 'Unknown device' (gone, or not the caller's), 'Invalid request'.
   */
  set_push_device: { Args: { device: string; changes: Json }; Returns: Json }
  /** Until 9:00 of the device, computed by the server. Answers a PushDevice; errors as set_push_device. */
  mute_push_device: { Args: { device: string; muted: boolean }; Returns: Json }
  /** Also while closed. 'Unknown device' means that it was already gone. */
  remove_push_device: { Args: { device: string }; Returns: undefined }
  /** On opening and every 30 s with true, once with false on leaving. 'Unknown device' as above. */
  push_presence: { Args: { device: string; on_screen: boolean }; Returns: undefined }
}
