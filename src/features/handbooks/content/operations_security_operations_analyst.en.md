---
title: Security Operations Analyst
updated: 2 January 2027
---
# Handbook

## Why this position exists
Alerts are worth nothing if nobody looks at them. You are the person who looks: you watch sign-ins, failed uploads, key use and system health, separate the ordinary from the suspicious, and raise the alarm early. Most days you will find nothing serious. The day you do, minutes matter.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** the Defensive Security Expert (who designs the alerts), Incident Response (who takes over real incidents), Threat Intelligence, the Platform Engineers, HR when an account question is about a person.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Learn where alerts and diagnostics appear, and what each one means.
3. Watch one week of normal activity and write down what normal looks like: hours, volumes, common errors.
4. Go through ten old alerts with a teammate: which were real, and how could you tell?

## A working day, step by step
1. Mark attendance on Home. Read the handover note from the person before you.
2. Go through new alerts in order of severity.
3. For each: what happened, to which account or system, is it expected, what else happened near that time?
4. Close it with a reason, or hand it to Incident Response with everything you know.
5. Write the handover note: what is open, what to watch.

## What you hand in every week
- Alerts handled, with how many were real.
- Rules that fire too often, with examples for the Defensive Security Expert.
- Anything unusual that no alert caught.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| Many failed sign-ins on one account | Check whether a successful one followed; if so, call Incident Response at once. |
| A key is used from an unusual place or far more than normal | Hand it to Incident Response, who can revoke it. |
| The same false alarm for the tenth time | Do not start ignoring it; send it to be fixed. |
| You are not sure if it is serious | Raise it. A wrong alarm costs minutes, a missed one may cost everything. |

## Never
- Close an alert without a written reason.
- Look into a member's personal life or private messages.
- Test a suspicion by signing in to someone's account.

## How we know the work is good
- Alerts are looked at quickly, and every one has a reason.
- Real problems are raised early.
- Handover notes let the next person start without asking.

# Learning book

## Level 1: foundations (weeks 1–8)
- **Linux, shell, networking:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/), [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **HTTP and status codes:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **SQL for searching logs:** [PostgreSQL tutorial](https://www.postgresql.org/docs/current/tutorial.html)

**Show at the end:** ten questions answered from a practice log, each with the query you used.

## Level 2: reading attacks (weeks 9–18)
- **Attacker behaviour:** [MITRE ATT&CK](https://attack.mitre.org/): initial access, credential access, persistence, exfiltration.
- **Network traffic:** [Wireshark documentation](https://www.wireshark.org/docs/)
- **Practice:** [picoCTF](https://picoctf.org/): forensics problems.

**Show at the end:** a written triage of 20 practice alerts, with your decision and reasons.

## Level 3: the mathematics of alerts (weeks 19–26)
- **Conditional probability and Bayes' rule:** if 1 in 10,000 events is an attack and a rule is 99% accurate, most of its alerts are still false. Work it out by hand. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Precision, recall and thresholds:** what you lose when you make a rule quieter.
- **Baselines:** mean, median, spread, and what counts as unusual at 3 in the morning.

**Show at the end:** one of our noisy rules analysed with numbers, and a better threshold proposed.

## Level 4: expert (months 7–12 and on)
- **Response:** [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- Automating the first questions of triage with small Python scripts: [Python tutorial](https://docs.python.org/3/tutorial/)
- Hunting: starting from an idea about an attacker, not from an alert.

**Show at the end:** a triage guide for our ten most common alerts, which a new analyst can follow, reviewed by the Head of Security Team.
