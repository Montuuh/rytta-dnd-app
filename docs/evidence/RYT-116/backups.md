# RYT-116: copies of production that can be restored

27 December 2026. How it works and how to recover: [Backups and recovery](../../backups.md).

## Where it was

Production had no copy since 20 November 2026, when the workflow was turned off after two plain copies had been
public. The encrypted version written on 22 November had never run, and would not have worked:

- It asked the latest Supabase CLI for `db dump --db-url`, which that version no longer has.
- It left out the schemas `media` (which file belongs to whom), `mcp` and `supabase_migrations`, the policies of
  files, the scheduled jobs, the live tables and the API's check before every request.
- Without the key it ended green, so nobody would have known that there was no copy.
- It carried open sessions and one-time tokens, which a recovery does not need.

## What was tried

| Run | What | Result |
|---|---|---|
| 52177365766 | Rehearsal, nothing kept | Restored: 155 tables with the same rows, the same functions, policies, triggers, indexes and grants |
| 52178397829 | First copy that is kept, 7.9 MB, until 27 March 2027 | Restored the same way from the encrypted file |
| 52190202870 | Rehearsal with the uploaded files, nothing kept | Restored the same way; every file the database knows is there with its size |
| 52190536430 | First whole copy that is kept, 48 MB, until 27 March 2027 | The same |
| 52216704801 | First run by the clock, 28 December 2026 at 03:25 UTC, 48 MB, until 11 January 2027 | The same, in 4 min 23 s |

- The owner's private key opened the kept artifact on the owner's computer, in memory; the ten files inside match their
  checksums. The key is a post-quantum one, made with age 1.4.0.
- A new Supabase project opens every table and function of `public` to the API's roles by default, and a dump does not
  close them. The restore closes those defaults first. The rehearsal starts from the same open defaults, and the grants
  came out as in production.
- The database named 289 files of production that day, 38 MB, all with a size. A list without any file fails the copy
  since then: it would prove nothing. Tried apart with an empty list, a whole copy, a short file and a missing one.
- `tests/unit/backup.test.ts`: only the encrypted folder is uploaded and after the plain copy is gone, only a
  post-quantum key is accepted, everything runs at a fixed version, and each secret reaches one step.

## Left

- A restore into a real Supabase project.
