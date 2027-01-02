---
title: Head of Security Team
updated: 2 January 2027
---
# Handbook

## Why this position exists
We hold members' identities, their work, encrypted conversations and, soon, our models. Our security cannot depend on any one person's memory or good luck. You lead the Security team: you decide what we protect first, who tests what, how we respond when something goes wrong, and you make sure every finding is fixed, not just reported.

## Who you work with
- **Reports to:** the leaders of Operations, and directly to the CEO on any serious incident.
- **Leads:** every position in the Specialized Security Team.
- **Works with:** the Quality & Release Engineers and the Platform Engineers in Engineering & Research, the Machine Learning Engineers, HR (access when people join and leave), the Data Privacy & Compliance Specialist.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read every security decision record, the security checks and the last audit.
3. Write a list of our most valuable assets and the most likely ways each could be attacked.
4. Meet each person in the team; learn what they are working on and what blocks them.

## A working day, step by step
1. Mark attendance on Home. Read alerts, open findings and incident status.
2. Decide the week's priorities by risk: how likely, how harmful, how hard to fix.
3. Approve every offensive test in writing before it starts: scope, time, who, and how to stop.
4. Check that findings have an owner and a date, and follow up on the late ones.
5. Report to the leaders in plain language: what changed in our risk this week.

## What you hand in every week
- The risk list with changes since last week.
- Findings opened and closed, by severity.
- Incidents, if any, with status and lessons.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A serious incident | Take charge, follow the response plan, tell the CEO at once, keep a written timeline. |
| A team member wants to test something new | Agree the scope in writing first; nothing outside it. |
| A finding has not been fixed for weeks | Raise it with the owning team's lead, then the leaders, with the risk stated plainly. |
| Someone asks for access they do not need | Refuse; give the least access the work needs. |

## Never
- Allow testing without written approval and a defined scope.
- Hide an incident or soften its seriousness when reporting.
- Let anyone in the team read private chats or private lives; that is not our job.
- Keep secrets or findings in places others can read.

## How we know the work is good
- We find our weaknesses before attackers do, and we fix them.
- Incidents are rare, contained quickly and learned from.
- The team grows: each person is better at their work each quarter.

# Learning book

## Level 1: foundations (months 1–2)
- **Networking and systems:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Security course:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Frameworks:** [NIST Cybersecurity Framework 2.0](https://www.nist.gov/cyberframework): govern, identify, protect, detect, respond, recover.

**Show at the end:** our security programme mapped to the six CSF functions: what we do, what is missing.

## Level 2: risk and the mathematics (months 3–4)
- **Risk:** likelihood times impact, ranking risks, why a few risks carry most of the danger.
- **Probability and statistics:** estimating rates of events, base rates and false alarms (why an alert that is 99% accurate can still be mostly wrong). [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Cryptography basics:** [A Graduate Course in Applied Cryptography (Boneh and Shoup)](https://toc.cryptobook.us/): enough to judge designs.

**Show at the end:** a ranked risk register for the company, with the reasoning for each rank.

## Level 3: response and attack knowledge (months 5–8)
- **Incident response:** [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- **Attacker behaviour:** [MITRE ATT&CK](https://attack.mitre.org/), and for AI systems [MITRE ATLAS](https://atlas.mitre.org/)
- **Web and AI attacks:** [OWASP Top 10](https://owasp.org/www-project-top-ten/), [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/)
- **Reliability and postmortems:** [Google SRE book](https://sre.google/sre-book/table-of-contents/)

**Show at the end:** our incident response plan, practised once as a drill with the team, with what the drill taught us.

## Level 4: leadership (months 9–12 and on)
- Building a team: hiring, training plans, rotating people between attack and defence.
- Security for AI models: [Red Teaming Language Models to Reduce Harms (2022)](https://arxiv.org/abs/2209.07858), [Poisoning Web-Scale Training Datasets is Practical (2023)](https://arxiv.org/abs/2302.10149)
- Reporting to leaders: turning technical findings into decisions.

**Show at the end:** a one-year security plan for the company, with priorities, people, budget and measures, presented to the CEO.
