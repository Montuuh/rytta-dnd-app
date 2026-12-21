# ADR 069: joining a table by link, QR or table code

Date: 2026-12-21. Status: accepted for `RYT-245`. Amends [ADR 003](003-identity-campaign-membership.md):
email invitations stay as described there and gain a second way in beside them. The data layer is
built and applied to the hosted project (PROD and PRE) on 2026-12-20; the screens are being
finished and no journey has been checked with a real DM and Player session.

## Context

The only way into a campaign was an invitation addressed to an email. The DM typed an address,
Rytta sent nothing (ADR 003), and the DM had to tell the person to sign in with that same address.
At an in-person table the people are already in the room: the DM would rather show a code on a
phone or a screen than collect addresses. A shared link or a code also reaches someone whose
Google address the DM does not know.

The owner answered an options page with phone mockups on 2026-12-20 (I1–I8) and accepted the
recommended option for every point of the technical plan (J1–J7). Decision I6 differs from the
recommended option: the DM approves each person instead of letting the code open the door.

## Decision

1. **One table code per campaign.** Six characters from the alphabet
   `23456789ABCDEFGHJKMNPQRSTVWXYZ` (no `0`, `1`, `I`, `L`, `O` or `U`), shown in two groups of
   three, for example `K7M 2QX`. A code lives 7 days, as email invitations do. The DM can read
   it again at any time and can renew it; renewing replaces the row, so the previous code stops
   working at once. There is no switch to turn the code off: renewing is how a table closes the
   old one (J7).
2. **The code is stored in plain text, in a private table.** The DM must be able to read it again,
   so it cannot be a one-way hash. A hash would also protect nothing: there are 30^6 (about 729
   million) codes, a space small enough for an offline search of a stolen table of hashes. The defence
   is the online limit on guesses (decision 7) and the DM's approval (decision 4). The table has
   no client grant; only the RPCs read it.
3. **Link and QR.** The link is `/unirse/<code>` (the app also answers `/unirse`, where a code is
   typed in six boxes). The QR drawing encodes that link. A Player who opens it while signed out
   signs in or up and then returns to the same address; the code survives sign-up by email. After
   signing in the Player sees a confirmation screen with the campaign, who invites them and who is
   already in, and joins from there (I3). A table view for a tablet or TV shows the large QR, the
   address and the code, with a live list of who is in and who is entering; "accept all" exists
   only there (J5).
4. **The DM decides each request, and nobody is a member before that (I6).** A valid code creates
   a request, not a membership. The Player sees that they are waiting; the DM sees the person and
   accepts or refuses. Accepting creates (or reactivates) the membership as Player, as every
   membership starts. A person the DM removed before is treated like anyone else.
5. **A refusal lasts until the code is renewed (J1).** The refused account cannot ask again with
   the same code. When the DM renews the code, a new request is allowed.
6. **A pending email invitation joins at once (J2).** Someone who holds a pending, unexpired
   email invitation to the table and enters the code is already named by the DM, so the code
   completes that invitation without a second approval. Their membership-only invitations are
   marked accepted; an invitation that targets a character stays pending, to be claimed as
   ADR 004 describes. When the DM accepts a request, that person's pending membership-only
   invitations to the campaign are revoked. An active member who enters the code learns they are
   in already; nothing is written and a DM stays DM.
7. **A request lapses after 48 hours and takes no seat (J3, J4).** No job runs: a pending request
   past its time reads as lapsed. A waiting request does not count against the member cap
   (`members_per_campaign`, 30); the cap is checked when the request is made, where a table with
   no seat answers "full", and again when the DM accepts, which raises `Member limit`. A table
   can hold 20 waiting requests and an account 5.
8. **What a code holder sees before entering (J6).** The campaign name, the DM's Rytta username
   and up to five member usernames. Members without a username are counted, not named. Never an
   email and never the sign-in profile's full name. The DM, in the list of requests, sees what the
   members panel already shows of a member: the Rytta name and the email.
9. **Email invitations stay (I8).** They are the way to invite someone who is not at the table.
   They improve: several addresses at once, the error shown inside the app and a copied text that
   carries the table link. These changes are screen work and are pending.
10. **Only an active DM manages the code and the requests.** A super admin with admin access to
    the campaign can read the requests as for every DM-only read, but cannot create or renew the
    code, decide a request or ask to join: admin access never becomes a seat.

### Limits against guessing

The preview and the request are the two calls that take a code.

- Every lookup of an account is recorded, matched or not. Failures are capped at 10 per account
  per hour and 30 per day. Past the cap every lookup raises `Too many attempts`, the right code
  included.
- A global breaker trips at 2000 failures from everyone in an hour. Once tripped it refuses only
  accounts that have a failed attempt in the last hour, so a crowd of failing accounts cannot lock
  out someone who types the right code first time.
- The attempt is written as a failure before the code is looked up and marked matched afterwards,
  so no statement whose result depends on the code runs before the attempt exists.
- Both calls refuse a read-only transaction with one fixed error (`Invalid request`), because
  PostgREST runs GET calls read-only and no attempt could be written there.
- A wrong, renewed or expired code answers `unknown`, not an error, so the failed attempt commits.
  A malformed code is refused before any lookup and does not count, since it could never match.
- Nothing the caller can observe, neither the answer nor whether the transaction commits, depends
  on whether the code matched. Several calls can share one transaction, so the caller's own cap on
  waiting requests is checked before the lookup and a full table is an answer, not an error.
- Attempts are pruned after a day. They are not deleted with the account's data by the deletion
  function (see Account data below), so deleting an account in PRE does not reset them.

### Live updates

`join_request_signals` holds one row per request with ids, a status and a revision, and no names,
emails or codes. It is the only new table a client can read, under RLS: a person reads the signals
of their own requests and the DM reads those of the campaign. It is in the realtime publication of
`public` and `pre`, with the restrictive `mcp_first_party` policy that every published table needs
(ADR 067). A signal makes the client fetch the authoritative list through the RPCs. A poll is the
fallback when realtime is not connected, as for trades and combat (ADR 022, ADR 024).

### PRE and account data

- The PRE refresh copies the four join tables as schema only. Production codes never work in PRE
  and PRE starts with its own attempt counts (`pre_admin.etl_schema_only`, see
  [PRE environment](../pre-environment.md)).
- `delete_my_account` deletes the caller's join requests and clears the caller as the DM who
  decided other requests and as the creator of a code. `export_my_data` gains a `join_requests`
  section: campaign, status, dates and the campaign name only while the account is a member or the
  request is still waiting.

## Alternatives rejected

- **Direct entry without approval.** The recommended option: whoever has the code is in. It is
  quicker, but a code photographed from a table screen, forwarded in a group chat or guessed would
  add a stranger to the campaign, with the campaign's private data one tap away. The owner chose
  the DM's approval (I6).
- **Hashed codes.** Rejected in decision 2: the DM could not read the code again and the hash
  would not stop an offline search.
- **Three-word codes.** Easier to say aloud, but longer to type on a phone, harder to render in
  large type on a table view and only more secure if the word list is large. Six characters
  without look-alikes are short to read across a table.
- **A per-campaign switch to turn the code off.** Renewing already closes the old code, and a
  switch would be one more state for the DM to forget. The DM's approval covers the case.

## Consequences

- The DM gets one more screen to keep for the table: the code, the QR and the waiting requests.
- A new Player needs the DM's tap before entering; the DM must be present, which is the case at
  the table.
- A Player removed from a campaign can ask again with the current code and the DM decides.
- The code is a shared secret held by whoever sees the table screen for up to 7 days; renewing
  it is the DM's answer to a leak.

## What remains to verify

- The database was checked in PGlite (denial for anon, outsider, Player, cross-campaign DM, admin
  access and removed member; limits; full table; lapse; renewal; refusal; the email-invited
  holder; deletion and export; the PRE mirror) and, after the apply, for presence, grants and
  refusals of anon and an outsider. PGlite shows neither real concurrency nor live delivery.
- On the hosted PRE: a GET call answers the fixed error; the commit preference header is ignored;
  an account deletion with recorded attempts; parallel calls; live delivery to a waiting Player and
  to the DM; every journey with real DM and Player sessions.
- The screens, their end-to-end tests, captures, design critique and UI review are pending.

## Addendum: acceptance is not news (RYT-254, 2026-12-21)

Accepting a join request writes no Player news ([ADR 072](072-player-news-written-by-observers.md)):
the joining account sees its request change through `join_request_signals` as described above. The DM
can now accept or refuse from "Te esperan" on the landing, held five seconds before it is sent
([ADR 073](073-the-dm-landing-shows-what-is-going-on-now.md)).
