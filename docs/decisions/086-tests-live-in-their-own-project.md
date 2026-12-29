# ADR 086: tests live in a project of their own, and every database change reaches it first

Date: 2026-12-29. Status: accepted. Continues [ADR 048](048-environments-staging.md), which created the
staging project and left it without automation, sign-in or a frontend. It is called the test project here.

## Context

Measured on 29 December 2026:

- The test project had stopped at 97 migrations; the repository has 161. The connector used to apply SQL
  by hand made the second apply expensive, so it was skipped from 3 December on.
- Every migration therefore reached production and PRE in the same statement. PRE never protected
  production from a bad migration.
- PRE shares the database, accounts, limits and API with production. The API of production serves the
  schema `pre` to any signed-in person, within its access rules.

## Decision

1. **The test project takes every migration before production.** The workflow `Test database` runs when a
   migration reaches `next`. It replays the whole history in an empty Supabase database, applies to the
   test project what it lacks, and compares both. Any difference in a table, column, function, policy,
   grant, index, trigger, scheduled job or bucket fails the run and names the object.
2. **It runs from GitHub with the committed files.** Nothing is copied through a tool that could change
   the text. Each migration is one transaction together with its line in the history.
3. **History is compared by name.** Hosted projects number a migration by the moment it was applied.
4. **The runner refuses production twice:** by the project in the address, and by the presence of `pre`.
5. **The application recognises the test project by its address** (`shared/lib/database-environment.ts`)
   and uses its `public` tables from a local server. With any other backend a local server still uses PRE,
   so no variable can point development at the tables of production.
6. **A migration goes to production by hand, as before, once the run on `next` is green.** GitHub holds no
   key that can write to production.

## Consequences

- A migration that fails, depends on the order it was applied in, or leaves different grants is seen
  before production has it.
- The database of a new project is born with the address of production's server functions
  (`private.push_settings`). The runner changes it to the project's own in the transaction that creates it.
- PRE stays until the test project can do everything it does. Then `pre`, `pre_private` and `pre_admin`
  leave production, with a backup taken first and the owner's explicit approval.

## Open

- Google sign-in on the test project: the owner enters the client's id and secret.
- Pictures: a second media Worker with the test buckets. The Worker of production does not accept accounts
  of the test project.
- Server functions (assistant, notices, connected apps, failure mail) and their keys on the test project.
- The removal of PRE from production.
