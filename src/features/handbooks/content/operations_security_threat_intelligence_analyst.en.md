---
title: Threat Intelligence Analyst
updated: 2 January 2027
---
# Handbook

## Why this position exists
New weaknesses and attack methods are published every day. Most do not concern us; a few concern us urgently. You follow public security news and advisories, pick out what affects the software and services we use, and tell the right person what to do and how soon. The subject is attackers and software weaknesses, never our own members.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** Defensive Security (new detections), the Platform and Full-Stack Engineers (updates), the Malware Expert, the Offensive Security Expert (realistic scenarios), AI Model Security.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. List the software, libraries and services we depend on, with versions.
3. Choose your sources: vendor advisories, the national vulnerability database, a few trusted researchers.
4. Take three recent advisories and decide for each: does it affect us, how badly, what should we do?

## A working day, step by step
1. Mark attendance on Home. Read your sources.
2. Match what is new against our list of software.
3. For anything that affects us, check whether it is being used in real attacks.
4. Write a short note: what it is, whether we are exposed, what to do, by when, how sure you are.
5. Follow up until it is fixed.

## What you hand in every week
- A one-page summary: what is new, what affects us, what was done.
- Urgent notes, sent the same day.
- Changes to our software list.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A serious hole in something we use, already attacked in the wild | Tell the Head of Security Team and the owner at once; do not wait for the weekly note. |
| Two sources disagree | Say so, and say which you trust more and why. |
| A rumour with no evidence | Mark it as unconfirmed, or leave it out. |
| Our data is offered or posted somewhere public | Do not contact or pay anyone; tell the Head of Security Team and Incident Response. |

## Never
- Collect information about our members or staff.
- Join closed criminal groups, buy stolen data or pretend to be someone else.
- Present a guess as a fact.

## How we know the work is good
- We update before attacks reach us.
- Notes are short, correct and lead to action.
- Your confidence levels turn out to be right.

# Learning book

## Level 1: foundations (weeks 1–8)
- **Networking and systems:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **Vulnerabilities:** what a CVE is and how severity is scored: [National Vulnerability Database](https://nvd.nist.gov/), [CVSS](https://www.first.org/cvss/)
- **What is being attacked now:** [CISA Known Exploited Vulnerabilities](https://www.cisa.gov/known-exploited-vulnerabilities-catalog)

**Show at the end:** ten CVEs explained in plain language, with whether each affects us.

## Level 2: attackers (weeks 9–18)
- **Behaviour:** [MITRE ATT&CK](https://attack.mitre.org/): groups, techniques, how to map a report to techniques.
- **Attacks on AI:** [MITRE ATLAS](https://atlas.mitre.org/)
- **Web weaknesses:** [OWASP Top 10](https://owasp.org/www-project-top-ten/)

**Show at the end:** one public incident report mapped to ATT&CK, with which steps we would have noticed.

## Level 3: reasoning and the mathematics (weeks 19–28)
- **How analysts go wrong:** confirmation bias, anchoring, several reports copying one source. Book: *Psychology of Intelligence Analysis* by Richards J. Heuer, Jr.
- **Probability:** updating a belief when new evidence arrives, and scoring your own forecasts with the Brier score. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Which holes to fix first:** [EPSS](https://www.first.org/epss/), a model that estimates the chance a weakness will be attacked.

**Show at the end:** 20 forecasts with probabilities, scored after a month, and what you learned about your own judgement.

## Level 4: expert (months 7–12 and on)
- Automating the match between advisories and our software list with Python: [Python tutorial](https://docs.python.org/3/tutorial/)
- Supply-chain attacks on open-source packages; attacks on AI companies.

**Show at the end:** a yearly threat report for our company: who might attack us, how, and the five things we should do. Reviewed by the Head of Security Team.
