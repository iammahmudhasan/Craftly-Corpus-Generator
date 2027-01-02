---
title: Incident Response & Forensics Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
Sooner or later something will go wrong: a stolen password, a leaked token, a compromised machine, a member's account taken over. What matters then is speed, calm and evidence. You lead the technical response: contain the damage, find out what happened, keep evidence that holds up, bring systems back safely, and make sure the same thing cannot happen twice.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** the Security Operations Analyst (who raises the alarm), Defensive and Cloud Security, the Platform Engineers (restoring systems), the Data Privacy & Compliance Specialist (if personal data is involved), leaders and the CEO (decisions and communication).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the incident response plan, the backup runbook and any past incident write-ups.
3. Know how to revoke every kind of access we have: sessions, keys, tokens, provider accounts.
4. Practise one scenario on staging: a leaked key, from detection to closure.

## A working day, step by step
1. Mark attendance on Home. Check open incidents and alerts.
2. Between incidents: practise, improve the plan, prepare tools and checklists.
3. In an incident: contain first, then investigate. Keep a written timeline of every action and time.
4. Preserve evidence before changing a system: copy logs, take snapshots, record hashes.
5. After every incident, write a blameless report: what happened, why, what we change.

## What you hand in every week
- Incidents handled and their status.
- Improvements to the plan and tools.
- Drills run and what they taught.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A member's account is taken over | Lock it, end all sessions, help the member recover through the normal recovery process, check what was done with it. |
| A key or token leaked | Revoke at once, issue a new one, search logs for its use. |
| Personal data may have been exposed | Tell the Head of Security Team and the privacy specialist at once; they handle notification duties. |
| Pressure to restore fast before you know the cause | Restore from a known-good state; do not bring back a compromised system. |

## Never
- Destroy or change evidence before it is preserved.
- Read private messages during an investigation; we never decrypt chats.
- Talk about an incident outside the response team without approval.
- Blame individuals in reports; fix systems.

## How we know the work is good
- Incidents are contained quickly and do not repeat.
- Reports are clear, honest and lead to real changes.
- Drills show the team knows what to do.

# Learning book

## Level 1: systems (weeks 1–8)
- **Linux, shell, networking:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/), [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **Logs:** where Linux, web servers and our providers keep logs, and how to search them.

**Show at the end:** from a folder of logs from a small lab attack, a timeline of what happened.

## Level 2: response and forensics (weeks 9–20)
- **Guide:** [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- **Attacker behaviour:** [MITRE ATT&CK](https://attack.mitre.org/)
- **Practice:** [picoCTF](https://picoctf.org/): forensics problems.
- **Tools:** [Autopsy and The Sleuth Kit](https://www.sleuthkit.org/autopsy/) for disks, [Volatility](https://volatilityfoundation.org/) for memory, [Wireshark](https://www.wireshark.org/docs/) for network traffic.
- **The mathematics:** hash functions and why a hash proves a file is unchanged, timestamps and time zones, basic statistics for spotting unusual activity.

**Show at the end:** a forensic report on a practice disk image and memory dump, with evidence hashes and a timeline.

## Level 3: systems security (weeks 21–32)
- **Course:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Postmortems:** [Google SRE book](https://sre.google/sre-book/table-of-contents/): the chapters on incidents and postmortem culture.

**Show at the end:** a full drill you ran with the team on staging, with the timeline, the report and the changes made.

## Level 4: expert (months 9–12 and on)
- Cloud incident response; account takeover at scale; incidents involving AI models (poisoned data, leaked weights).
- Working with leaders and outside parties during an incident.

**Show at the end:** our incident response plan, revised by you after drills, with playbooks for our five most likely incidents. Reviewed by the Head of Security Team and the CEO.
