---
title: Data Privacy & Compliance Specialist
updated: 2 January 2027
---
# Handbook

## Why this position exists
People give us their names, photos, phone numbers and work. They trust us to collect only what we need, keep it safe, and delete it when we should. You make that promise real: you know what personal data we hold and why, you check new features before they collect more, you answer members' requests about their data, and you keep us in line with the laws that apply.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** HR (member records), the Full-Stack Engineers (what is stored and for how long), the Data team (personal data inside training data), the People Operations Specialists (papers and rules), a lawyer when a question needs one.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the Code of Conduct as a member would, and list every promise it makes about personal data.
3. Start a data map: what we collect, why, where it is kept, who can see it, how long.
4. Pick one item from the map and check that what happens matches what we promised.

## A working day, step by step
1. Mark attendance on Home. Check member requests about their data and new features waiting for review.
2. For each new feature, ask: do we need this data, who sees it, when is it deleted?
3. Answer member requests politely and on time; confirm who is asking first.
4. Update the data map when anything changes.
5. Write open questions for the lawyer clearly, one at a time.

## What you hand in every week
- Member requests received and answered.
- Features reviewed, with what you asked to change.
- Changes to the data map.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| Personal data may have leaked | Tell the Head of Security Team and Incident Response at once; note the time you learned of it, because legal deadlines may run from then. |
| A feature collects data "in case we need it" | Say no until there is a clear purpose. |
| A member asks for their data to be deleted | Check who they are, follow the deletion process, and explain anything we must keep and why. |
| You are not sure what the law says | Ask the lawyer; do not guess in writing to a member. |

## Never
- Collect identity documents or other data we have decided not to collect.
- Look at members' personal data out of curiosity.
- Promise a member something the system cannot do.
- Try to read encrypted chats, calls or meetings. They are private by design.

## How we know the work is good
- For every piece of personal data we can say why we have it.
- Member requests are answered on time.
- New features ask for less data, not more.

# Learning book

## Level 1: foundations (weeks 1–6)
- **What personal data is:** direct and indirect identifiers, sensitive data, consent, purpose, retention.
- **The best-known law:** [GDPR, full text](https://gdpr-info.eu/). Read articles 5, 6, 12 to 22, 25, 32, 33 and 34 slowly. It may not apply to all our work, but many laws follow its ideas.
- **Bangladesh:** the current rules on data protection and cyber security. These have been changing, so read the newest official text and confirm with a lawyer.

**Show at the end:** a two-page summary of our main duties, with the points a lawyer must confirm marked.

## Level 2: how systems hold data (weeks 7–14)
- **SQL to read a data model:** [PostgreSQL tutorial](https://www.postgresql.org/docs/current/tutorial.html)
- **The web:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview): cookies, logs, third parties.
- **Security controls:** [NIST Cybersecurity Framework 2.0](https://www.nist.gov/cyberframework), and [NIST Privacy Framework](https://www.nist.gov/privacy-framework)

**Show at the end:** a complete data map of our workspace.

## Level 3: the mathematics of privacy (weeks 15–24)
- **Probability:** how a few harmless facts together identify one person. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Anonymising is hard:** k-anonymity and its limits, linking two datasets.
- **Differential privacy:** adding measured noise, the privacy budget. [The Algorithmic Foundations of Differential Privacy (Dwork and Roth)](https://www.cis.upenn.edu/~aaroth/Papers/privacybook.pdf), chapters 1 to 3.

**Show at the end:** on made-up data, show how "anonymous" rows can be linked back to people, and one way to prevent it.

## Level 4: AI and privacy (months 7–12 and on)

### Papers to read (in this order)
1. [Membership Inference Attacks against Machine Learning Models (2016)](https://arxiv.org/abs/1610.05820)
2. [Extracting Training Data from Large Language Models (2020)](https://arxiv.org/abs/2012.07805)
3. [Deep Learning with Differential Privacy (2016)](https://arxiv.org/abs/1607.00133)

**Show at the end:** our privacy programme for the coming year: data map, review process, request process, breach duties, and how personal data is kept out of training data. Reviewed by the Head of Security Team and a lawyer.
