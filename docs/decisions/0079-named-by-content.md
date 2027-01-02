# 0079 — What we bring in from outside is named by its content

Status: accepted, January 2027.

A workflow that says `actions/checkout@v4` runs whatever the owner of that tag points it at today. One workflow holds the
key of the backups, one may write to the repository, one may ask for the identity of the task runner. Ten edge functions
took the Supabase client from a CDN as "the newest 2.x" at the moment of a deploy, and they hold the service key.

- **Workflows** name every action by its commit, with the version in a comment, the PostgreSQL image by its digest, and
  the one Python package by its hashes (`scripts/local-staging/requirements.txt`). The token of a run stays on the disk of
  the runner only in `prompt-release.yml`, which pushes.
- **Edge functions** import `npm:<name>@<exact version>` and nothing else from outside. The npm registry never changes a
  version once it is out. The Supabase client has the version of `package-lock.json`: one update moves both.
- The actions are their current major versions (checkout 7, setup-node 7, setup-python 7), which run on Node 24. The old
  ones asked for Node 20, which GitHub has retired.

A pinned version gets no repairs by itself. `node scripts/action-pins.mjs --online` says for each action whether the
commit is the version its comment names and whether there is a newer one; run it together with `npm outdated`. After an
update of `@supabase/supabase-js`, change the version in `supabase/functions` too; the check names the files.

The client of PostgreSQL in the backup comes from the signed package source of PostgreSQL itself and is not pinned: it
must not be older than the server.

A workflow GitHub cannot read runs none of its checks and says so nowhere near the commit: this happened with the change
above, where a value with a colon lacked its quotes. The check now reads the workflows for it, and CI also runs on the
`claude/**` branches, so that it answers before something goes live.

Checks: `scripts/lib/action-pins.checks.mjs`.
