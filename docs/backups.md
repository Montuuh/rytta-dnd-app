# Backups and recovery

The free database plan keeps no copies. The `Backup` workflow (`.github/workflows/backup.yml`,
`scripts/backup/`) takes one of production every day at 03:17 UTC (RYT-116).

## What each run does

1. Reads production once, in a single snapshot: the application (`public`, `private`, `media`, `mcp`,
   `supabase_migrations`, schema and rows), the accounts, and what a dump of those leaves out: the policies of
   files, the tables with live updates, the scheduled jobs and the API's check before every request.
2. Adds the files people uploaded, if the key for them exists (below).
3. Encrypts everything with [age](https://age-encryption.org) to the owner's public key, deletes the rest,
   and keeps `rytta-backup.tar.age` as a workflow artifact: fourteen days, ninety for Sunday's.
4. Opens that very file and restores it in an empty Postgres without network. Every table must have the same
   rows as production had, and every schema the same functions, policies, triggers, indexes and grants.

A run that fails sends an email to the owner. A copy that was kept but does not restore fails the run too.

The repository is public: anybody can download the artifact, and only the owner's private key opens it. The
log says which step failed, never a value, a count of people or an address. To open the artifact it has
kept, each run also encrypts to a second key that it makes and deletes itself.

Not in the copy: open sessions and one-time tokens (everybody signs in again), the test schemas `pre` and
`pre_private`, the keys in Vault (the notice sender makes new ones) and the paintings, which are in the
repository.

## The owner's part

- The private key is made on the owner's computer with `age-keygen` 1.4 or later, and kept in the password
  manager. It is the only way to open a copy: without it every copy is lost. Nobody else needs it, and it never
  goes to the repository, a chat or a server. The public one, `age1pq1…`, is the repository variable
  `BACKUP_AGE_RECIPIENT`. It must be a post-quantum key: anybody can keep the file today, and the older keys may
  be opened one day ([age and post-quantum](https://age-encryption.org/pq-warning)).

  ```powershell
  winget install --id FiloSottile.age -e
  age-keygen -o "$HOME\rytta-backup.key"
  age-keygen -y "$HOME\rytta-backup.key" | gh variable set BACKUP_AGE_RECIPIENT --repo Montuuh/rytta-dnd-app
  ```

- The secret `BACKUP_DB_URL` is the session pooler string of production, with its password.
- For the uploaded files, the secrets `R2_BACKUP_ACCESS_KEY_ID` and `R2_BACKUP_SECRET_ACCESS_KEY`: an R2 token
  that can only read objects, of `rytta-private` and `rytta-media` alone. Without them the copy has no files.

To try it without keeping anything: Actions, Backup, Run workflow, "rehearse".

## Open a copy

Download the artifact from the run, and with the private key at hand:

```powershell
age -d -i rytta-backup.key -o rytta-backup.tar rytta-backup.tar.age
tar -xf rytta-backup.tar
```

It holds personal data: delete both as soon as they are not needed.

## Bring production back

Into a **new** Supabase project, never over the damaged one, which may still hold something:

1. Create the project in the same region and enable `pg_cron` and `pg_net`.
2. From the repository, with the opened copy in `copy/` and the new project's session pooler string:

   ```bash
   docker run --rm -v "$PWD/scripts/backup:/scripts:ro" -v "$PWD/copy:/copy:ro" postgres:17 \
     bash /scripts/restore.sh /copy "<session pooler string>" supabase
   ```

   It ends with `RESTORED` only if everything is there. It refuses a database that already has tables.

3. Auth: Google provider, email, Turnstile, Site URL and redirects ([setup](setup-google-supabase.md)); the
   OAuth server, for the assistants.
4. Files: upload `files/rytta-private` and `files/rytta-media` to buckets of those names, if they were lost.
5. The Edge Functions, and the keys the Worker and the MCP server register in the database, which belong to
   the old project ([deployment](deployment.md)).
6. The new project's address and publishable key in the Pages project and in the Worker, and publish. Both also in
   `private.awake_settings`, in one statement: until then the copy calls the former project every 25 seconds.

To recover one campaign that was deleted by mistake, restore in a local or new database and copy its rows; do not
restore over production.

## Not rehearsed

A restore into a real Supabase project (step 2 with `supabase`) and steps 3 to 6.
