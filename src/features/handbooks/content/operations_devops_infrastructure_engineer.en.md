---
title: DevOps & Infrastructure Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
Our services run today on hosted platforms, and we have decided they must be able to move to our own machines. Someone has to keep what runs now healthy, backed up and watched, and build the path to running it ourselves. You own builds, deployments, backups, monitoring and the machines.

## Who you work with
- **Reports to:** your Team Lead in Software Engineering, and the leaders above them in Operations.
- **Works with:** Backend and Frontend Engineers (what gets deployed), the Security team (access, secrets, the network), Distributed Systems Engineers, the leaders who approve spending on hosting.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the CI workflows, the backup runbook, the self-hosting runbook and the health checks.
3. Restore last night's backup into a throwaway database and check it.
4. Fix one small, real issue in a workflow or runbook.

## A working day, step by step
1. Mark attendance on Home. Check the health alerts, the last backup, CI and disk use.
2. Every change to infrastructure is written as code and reviewed; no changes by hand on production.
3. Test on staging first; keep a written way back for every change.
4. When an alert fires, fix the cause, not only the symptom, and write down what happened.
5. Keep the runbooks current; a runbook that is out of date is a bug.

## What you hand in every week
- The health of the services: uptime, alerts, backup and restore results.
- Changes made and their rollback plans.
- Progress on moving services to our own machines.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A backup did not run or cannot be restored | Treat it as an emergency; fix and prove a restore the same day. |
| A service is down | Tell the leaders, follow the runbook, restore service, then write what happened without blame. |
| A secret may have leaked | Revoke and replace it at once, then tell the Security team. |
| Hosting cost jumps | Find what caused it before paying for more. |

## Never
- Change production by hand without a record.
- Keep secrets in code, chat or documents.
- Delete data, buckets or backups without the CEO's written approval.
- Turn off a security control to make something work.

## How we know the work is good
- Backups restore, and we have proved it recently.
- Outages are rare, short and explained.
- Any service could be rebuilt from the repository and the runbooks.

# Learning book

## Level 1: Linux and the shell (weeks 1–6)
- [The Missing Semester (MIT)](https://missing.csail.mit.edu/): shell, scripting, Git, debugging.
- **Linux administration:** users, permissions, processes, services, disks, logs.
- **Networking basics:** IP addresses, DNS, TCP, TLS, HTTP. [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)

**Show at the end:** a Linux machine you set up from nothing with a web server over HTTPS, a firewall, and a script that backs up a folder every night.

## Level 2: containers and automation (weeks 7–16)
- [Docker: Get started](https://docs.docker.com/get-started/)
- [GitHub Actions documentation](https://docs.github.com/en/actions)
- [Kubernetes basics](https://kubernetes.io/docs/tutorials/kubernetes-basics/): know it, even if we run smaller set-ups.
- **Databases in operation:** [PostgreSQL documentation](https://www.postgresql.org/docs/current/): backup and restore, replication.

**Show at the end:** our local staging started in containers from one command, and a CI job that runs it.

## Level 3: reliability (weeks 17–28)
- **Book (free):** [Google SRE book](https://sre.google/sre-book/table-of-contents/): monitoring, alerting, incidents, postmortems.
- **Monitoring:** [Prometheus documentation](https://prometheus.io/docs/introduction/overview/)
- **The mathematics:** availability as a percentage and what it allows in downtime, error budgets, percentiles of latency, queueing basics (Little's law), capacity planning from growth rates.

**Show at the end:** an error budget and alerting plan for one of our services, with dashboards and a practised incident drill.

## Level 4: expert (months 8–12 and on)
- Running our own machines: power, cooling, networking, physical security, spares.
- Moving from hosted services to our own without downtime.
- Distributed systems: [MIT 6.5840](https://pdos.csail.mit.edu/6.824/)
- Our runbook for self-hosting on Mac minis in `docs/runbooks/`.

**Show at the end:** one of our services moved to machines we run, on staging, with backups, monitoring, a restore test and a written way back. Reviewed by the Team Lead and the Security team.
