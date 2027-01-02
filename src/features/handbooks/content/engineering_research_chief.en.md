---
title: Chief Technology Officer
updated: 2 January 2027
---
# Handbook

## Why this position exists
Craftly needs one person who answers for its technology as a whole: what we build, what we run on our own machines, and what we find out through research. You choose the direction, say no to most of it, and make sure that what we build stays safe, understood and ours.

## The work of this place
### The direction of technology
You decide which model, which machines and which product come first. You answer for the plan to move the workspace onto our own Mac minis.

**Every week:** The three priorities of the month, the big risks and the cost.

## What AI does, what you decide
AI makes the reports and comparisons. Which way we go is decided by you.

## Who you work with
- **Reports to:** the CEO.
- **Works with:** the Head of Engineering & Research, the Chief Operating Officer (Operations prepares the data the models learn from), the Head of Security Team, the CFO for machines and hosting.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the decisions in the repository (`docs/decisions`) and the runbooks.
3. List every system we run: where it runs, who knows it, when its backup was last restored.
4. Agree with the COO in writing which work belongs to which department.

## A working day, step by step
1. Mark attendance on Home. Look at the health of our systems and at the blockers of the department.
2. Answer what people are waiting for: designs, access, purchases.
3. Read one piece of real work: a change, a result, an incident report.
4. Decide, and write the decision and its reason where everybody can find it.

## What you hand in every week
- One page to the CEO: what is finished, what is at risk, which decisions are needed.
- The state of our systems: outages, backups, security findings that are still open.
- Research: what we learned, also when the answer was no.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| Two departments want to build the same thing | Settle with the other chief who owns it. One owner, one system. |
| A system everybody needs is down | The Head leads the repair. You keep the company informed and clear the way. |
| A new technology looks exciting | Ask for a small trial with a question, a limit and an end date. |
| We depend on one provider | Ask for the way out before we depend on it more. |

## Never
- Put a system live without tests, a backup and a way back.
- Keep knowledge of a system in one head, yours included.
- Trade the privacy of members for speed.
- Report a research result without saying how it was measured.

## How we know the work is good
- Our systems run without heroes.
- Fewer things are started and more are finished.
- Any important choice can be explained from what was written down.

# Learning book

## Level 1: Knowing what we run (weeks 1–6)
- **Reliability:** [Google SRE book](https://sre.google/sre-book/table-of-contents/), the chapters on monitoring and postmortems.
- **Databases:** [PostgreSQL documentation](https://www.postgresql.org/docs/current/), the chapters on backup and restore.
- **What the model teams do:** [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1), chapters 1 to 3.

**Show at the end:** a map of our systems with owner, cost, risk and last restored backup.

## Level 2: The numbers behind technology (weeks 7–14)
- Availability in minutes of downtime, cost for each user and each result, growth of storage.
- **Statistics:** [MIT 18.05 Introduction to Probability and Statistics](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- How computing, data and model size are traded: [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361)

**Show at the end:** a cost and capacity forecast for a year, with its assumptions.

## Level 3: People and decisions (weeks 15–26)
- **Course:** [MIT 15.668 People and Organizations](https://ocw.mit.edu/courses/15-668-people-and-organizations-fall-2010/)
- **Course:** [MIT 15.769 Operations Strategy](https://ocw.mit.edu/courses/15-769-operations-strategy-fall-2010/)
- **Book:** *High Output Management* by Andrew Grove.
- Hiring engineers, reviewing designs, ending a project well.

**Show at the end:** a technology plan for two quarters, agreed with the COO and the CFO.

## Level 4: Independence (months 7–12 and on)
- Running everything on our own machines: power, network, spares, succession.
- **Distributed systems:** [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/)
- Research that others can repeat, and what we publish.

**Show at the end:** a drill in which an important system is rebuilt from the repository and a backup, without you.
