import type { Json } from './database.generated'

// Reviewed SQL contract for RYT-276 (20270308120000_failure_reports). The two functions of the mail
// (failure_mail_claim, failure_mail_settle) are for service_role and have no place here: their
// contract is supabase/functions/_shared/failure-mail/serve.ts.
export type FailureFunctions = {
  /** Anybody, signed in or not. Answers {accepted}: false over the limit, null when it is of another account; 'Invalid request' for what is not a report. */
  report_failure: { Args: { report: Json }; Returns: Json }
  /** Super admins only, as the next three; 'Forbidden' for anybody else and for an OAuth token. */
  admin_list_failures: { Args: Record<string, never>; Returns: Json }
  /** 'Failure not found' once nothing of it is left. */
  admin_get_failure: { Args: { target: string }; Returns: Json }
  admin_resolve_failure: { Args: { target: string; resolved: boolean }; Returns: undefined }
  admin_count_failures: { Args: Record<string, never>; Returns: number }
}
