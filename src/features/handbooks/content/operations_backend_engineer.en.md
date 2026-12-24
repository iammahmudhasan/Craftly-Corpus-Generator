---
title: Backend Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
Every upload, review, chat message and notification in our workspace passes through the database, the server functions and file storage. When the backend is slow or wrong, hundreds of members lose their work or their trust. You build and keep that layer correct, fast and safe, and you make sure it can move to our own machines when the time comes.

## Who you work with
- **Reports to:** your Team Lead in Software Engineering, and the leaders above them in Operations.
- **Works with:** Frontend Engineers (the screens that call you), DevOps & Infrastructure Engineers (where it runs), Security Engineers and the Security team (every change that touches access), the Data team (how corpus files are stored and checked).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the repository's AGENTS.md, the decision records in `docs/decisions/`, and the database migrations for one feature from start to end.
3. Start the local database from `scripts/local-staging/` and run the full checks.
4. Fix one small, real issue and get it reviewed.

## A working day, step by step
1. Mark attendance on Home. Look at the health alerts and new diagnostics.
2. Before changing anything, read how it works now: the migration, the row rules and the function that uses it.
3. Make the smallest change that solves the problem. A migration must be safe to run twice.
4. Run the checks locally, then test on staging. Never test on production.
5. Write in the commit what changed and why, and update the docs in the same commit.

## What you hand in every week
- Changes merged, each with its checks passing.
- Diagnostics and alerts you closed, and the cause of each.
- One slow query or risky rule you found, with a plan for it.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A function is slow under load | Measure on staging with realistic data; add an index or reshape the query; never guess. |
| A row rule might let someone read another person's data | Stop, tell the Security Engineer, and fix it before anything else. |
| A migration fails halfway on staging | Make it safe to run twice; production gets it only after staging is clean. |
| An outside service is down | Show a clear message, keep the user's work, retry later; never lose an upload. |

## Never
- Run experiments or heavy measurements on the production database.
- Delete production data, or many rows at once, without the CEO's written approval.
- Put secrets in code, logs or commits.
- Read, log or store the text of encrypted chats.

## How we know the work is good
- Members do not lose work, and errors are rare and explained.
- Pages stay fast as the number of members grows.
- Every change can be traced to a commit, a check and a reason.

# Learning book

## Level 1: programming and the web (weeks 1–6)
- **TypeScript and JavaScript:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- **How HTTP works:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Shell, Git, editors:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git book](https://git-scm.com/book/en/v2)

**Show at the end:** a small HTTP API in TypeScript with tests, deployed on your own computer.

## Level 2: databases (weeks 7–16)
- **SQL and PostgreSQL:** [PostgreSQL documentation](https://www.postgresql.org/docs/current/): the tutorial, then indexes, transactions and row security.
- **Video course:** [CMU 15-445 Database Systems](https://15445.courses.cs.cmu.edu/): how databases store data, use indexes, run queries and keep transactions safe.
- **Our platform:** [Supabase documentation](https://supabase.com/docs): auth, row level security, edge functions, storage.
- **The mathematics:** sets and relations (what a join is), the cost of a scan against an index (logarithms), counting rows to estimate load.

**Show at the end:** a schema for a small feature with row rules, tested so that one user cannot read another's rows, and an `EXPLAIN` of its main query before and after an index.

## Level 3: systems and security (weeks 17–28)
- **Distributed systems:** [MIT 6.5840](https://pdos.csail.mit.edu/6.824/): the first half (RPC, fault tolerance, replication).
- **Security:** [OWASP Top 10](https://owasp.org/www-project-top-ten/), [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/) (lectures on video).
- **Reliability:** [Google SRE book](https://sre.google/sre-book/table-of-contents/): chapters on monitoring, alerting and handling overload.

**Show at the end:** a load test of one of our functions on staging with a report: where it slowed down, why, and what fixed it.

## Level 4: expert (months 8–12 and on)
- Designing for many members at once: queues, backpressure, idempotent writes, retries.
- Moving a service from a cloud provider to our own machines without losing data.
- Reading: [The Dynamo paper (Amazon, 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf), [MapReduce (Google, 2004)](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/), and the book *Designing Data-Intensive Applications* by Martin Kleppmann.

**Show at the end:** a written design for one part of our backend running on our own machines, with the migration plan, the failure cases and how each is tested. Reviewed by the Team Lead and a DevOps engineer.
