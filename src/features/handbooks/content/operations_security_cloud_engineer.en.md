---
title: Cloud & Infrastructure Security Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
Our data lives with hosting providers today and will live on our own machines later. One wrong storage setting, one over-powered token or one open port can expose everything at once. You secure the infrastructure: accounts, tokens, storage buckets, networks, backups and, soon, the physical machines we run ourselves.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** the Platform Engineers (who build and run it), the Full-Stack Engineers, Incident Response, the leaders who hold the main accounts.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. List every outside service we use, who has access, and which tokens exist and what each can do.
3. Check storage settings: which buckets are public, which are locked, which have versioning.
4. Check that backups are encrypted, restorable and stored apart from the main data.

## A working day, step by step
1. Mark attendance on Home. Review access logs and alerts from providers.
2. Review infrastructure changes before they are applied.
3. Give each token and account the least power it needs, and an expiry date.
4. Test that what should be closed is closed: from outside, with no credentials.
5. Write what you checked, found and changed.

## What you hand in every week
- Access changes and the reason for each.
- Settings found wrong and fixed.
- Progress on securing our own machines.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A token appears in a log, chat or repository | Revoke it at once, issue a new one, find out how it got there. |
| A bucket is public by mistake | Close it, check access logs for downloads, tell the Head of Security Team. |
| Someone needs admin access "for a minute" | Give a narrow, time-limited permission instead, and log it. |
| A provider reports suspicious sign-ins | Treat as an incident; rotate credentials. |

## Never
- Share account passwords or tokens in chat or documents.
- Turn off two-step verification on any admin account.
- Delete buckets, backups or data without the CEO's written approval.

## How we know the work is good
- No token or account has more power than it needs.
- Nothing is public that should not be.
- We can restore from backups and have proved it.

# Learning book

## Level 1: systems and networks (weeks 1–8)
- **Linux and the shell:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/)
- **Networking:** IP, DNS, TCP, TLS, firewalls. [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **Containers:** [Docker: Get started](https://docs.docker.com/get-started/)

**Show at the end:** all Bandit levels solved, and a Linux server you hardened, with the steps written down.

## Level 2: cloud and identity (weeks 9–18)
- Identity and access: roles, least privilege, short-lived credentials, two-step verification.
- Storage security: public versus private, signed URLs, versioning, object lock.
- **Benchmarks:** [CIS Benchmarks](https://www.cisecurity.org/cis-benchmarks), [CIS Critical Security Controls](https://www.cisecurity.org/controls)
- **The mathematics:** key lengths and how long guessing takes, probability that one of many tokens leaks over a year.

**Show at the end:** an access review of our outside services with every over-powered token reduced.

## Level 3: defending infrastructure (weeks 19–30)
- **Course:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Frameworks:** [NIST Cybersecurity Framework 2.0](https://www.nist.gov/cyberframework), [MITRE ATT&CK](https://attack.mitre.org/): cloud techniques.
- **Reliability:** [Google SRE book](https://sre.google/sre-book/table-of-contents/): monitoring and alerting.

**Show at the end:** monitoring and alerts for unusual access to our storage and accounts, tested with a simulated event.

## Level 4: expert (months 8–12 and on)
- Running our own machines securely: physical security, network separation, disk encryption, secure boot, backups off-site.
- Our self-hosting runbook in `docs/runbooks/`.

**Show at the end:** a security design for our own machines, from the door to the disk, reviewed by the Head of Security Team and the Platform Engineers.
