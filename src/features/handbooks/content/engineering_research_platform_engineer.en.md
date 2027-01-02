---
title: Platform Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
The workspace, its database and its files are moving from rented services to our own Mac minis. You prepare that move and then keep the platform running: machines, database, backups, updates, and the way back when something goes wrong.

## Who you work with
- **Reports to:** the Head of Engineering & Research.
- **Works with:** the Full-Stack Engineer (what is released), the DevOps & Infrastructure Engineer in Operations (agree who runs which machine), the Security team.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read `docs/runbooks/move-to-m6.md` and the backup runbook.
3. Restore the last backup into an empty database and compare the numbers of rows.
4. List what would stop if our largest machine failed now.

## A working day, step by step
1. Mark attendance on Home. Look at alerts, free disk space and the last backup.
2. Do planned work on the copy first, then on the live system.
3. Write down every change: what, why, how to go back.
4. Improve one thing that had to be done by hand.

## What you hand in every week
- Downtime, backups and the result of the last restore.
- Growth of the database and the disks, and when they will be full.
- Progress on moving to our own machines.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A disk is more than 80% full | Find out what grows. Ask before you delete anything. |
| The power or the internet is gone | Follow the runbook, tell the Head, and check the data afterwards. |
| An update is waiting | Backup, try it on the copy, choose a quiet hour, then update. |
| The copy behaves differently from the live system | Stop the move until you know why. |

## Never
- Point a copy at the live files, keys or notifications.
- Delete data or a backup without written permission.
- Open a port to the internet because it is quicker.

## How we know the work is good
- A backup was restored this month.
- A restart needs nobody.
- Another person could rebuild everything from the runbook.

# Learning book

## Level 1: Machines and networks (weeks 1–6)
- [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **Networks:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- Services, permissions, disks and logs on macOS and Linux.

**Show at the end:** a machine that starts a small website by itself after the plug was pulled.

## Level 2: Database and containers (weeks 7–14)
- [Docker: Get started](https://docs.docker.com/get-started/)
- [PostgreSQL documentation](https://www.postgresql.org/docs/current/): backup, restore, indexes, replication.
- [Supabase documentation](https://supabase.com/docs)

**Show at the end:** a complete Supabase on your own computer, with practice data, restored from a backup.

## Level 3: Reliability (weeks 15–26)
- [Google SRE book](https://sre.google/sre-book/table-of-contents/)
- [Prometheus documentation](https://prometheus.io/docs/introduction/overview/)
- Calculate: 99.9% a month is about 43 minutes of downtime.

**Show at the end:** alerts that fire in a drill before a person notices, and a written report.

## Level 4: Moving without loss (months 7–12 and on)
- Moving a database with a short pause, checking both sides, deciding when to go back.
- [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/)

**Show at the end:** a rehearsed move of the workspace, timed, with every number compared.
