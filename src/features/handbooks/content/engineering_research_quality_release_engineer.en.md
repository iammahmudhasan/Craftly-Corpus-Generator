---
title: Quality & Release Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
AI writes much of our code and many of our tests now. That makes it easy to produce a lot, and easy to break something members use every day. You are the last person between a change and the members: you try what matters most, look for what should not be possible, and say whether it may go out.

## The areas of this position
Everybody in this position holds one of these areas. Your chief or head says which one is yours, and the box at the top of this handbook shows it.

### Website and phone
You try the 20 most important tasks every time: signing in, uploading, a message, leave. On a phone, on slow internet and in the dark theme too.

**Every week:** How many of the 20 passed.

### Server and permissions
You try whether somebody can see what is not theirs to see, and measure what happens when 5,000 people come at once.

**Every week:** How many gaps you found, and how many were closed.

### Model, CLI and app releases
Before a model, `craftly.mjs` or the computer app goes out, you go through its list. The CLI on Windows has not been tested yet: that is the first job.

**Every week:** What went out, what was stopped, and why.

## What AI does, what you decide
AI writes tests. Whether something goes live is said by a person.

## Who you work with
- **Reports to:** the Head of Engineering & Research, and above them the Chief Technology Officer.
- **Works with:** the Full-Stack Engineers and the Desktop & Mobile App Engineers (what they build, you try), the Platform Engineers (the way to live and the way back), the AI Evaluation Engineers (releases of the model), the Application Security Engineer and the Penetration Testers in the Security Team.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Run all checks of the repository yourself and read what each one tests.
3. Do the 20 most important tasks of a member by hand, on a phone and on a computer, and write down every step.
4. Read the last three faults that reached members, and find the check that would have caught each.

## A working day, step by step
1. Mark attendance on Home. Look at the results of last night's checks and at new Feedback.
2. For every change that waits, read what it changes and try that part yourself.
3. Turn every fault you find into an automatic check before it is fixed.
4. Say yes or no to a release in writing, with what you tried.
5. After a release, watch it for an hour.

## What you hand in every week
- Releases: which went out, which were stopped, and why.
- Faults found before members, and faults members found first.
- The checks added this week.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A check fails now and then without a reason | Treat it as a fault of its own. Never switch it off to get a change through. |
| Somebody wants to go live today without a check | Ask what happens if it breaks. Without an answer, the answer is no. |
| A member can see something of another member | Stop the release, tell the Head and the Security Team the same hour. |
| A fault is found after a release | Go back to the last version first, then look for the cause. |

## Never
- Test on the live system or with the data of real members.
- Approve your own change.
- Let a release go out late in the day with nobody there to watch it.

## How we know the work is good
- Members find fewer faults than we do.
- Every fault that was fixed has a check that keeps it fixed.
- A release can be undone in minutes.

# Learning book

## Level 1: testing software (weeks 1–6)
- [The Practical Test Pyramid (Martin Fowler)](https://martinfowler.com/articles/practical-test-pyramid.html)
- [Software Engineering at Google](https://abseil.io/resources/swe-book): the chapters on testing.
- [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html) and [Pro Git book](https://git-scm.com/book/en/v2)

**Show at the end:** tests for one page of the workspace, including what happens with no internet and with the wrong person signed in.

## Level 2: the browser and the phone (weeks 7–14)
- [Playwright documentation](https://playwright.dev/docs/intro)
- [web.dev Learn Accessibility](https://web.dev/learn/accessibility) and [web.dev Learn Performance](https://web.dev/learn/performance)
- Trying a page on a small screen, on slow internet and in the dark theme.

**Show at the end:** the 20 most important tasks as automatic browser checks that run on every change.

## Level 3: permissions and load (weeks 15–26)
- [OWASP Web Security Testing Guide](https://owasp.org/www-project-web-security-testing-guide/)
- [PostgreSQL documentation](https://www.postgresql.org/docs/current/): roles and row security.
- [Grafana k6 documentation](https://grafana.com/docs/k6/latest/): load tests.
- **The mathematics:** percentiles of response time, and why the average hides the slowest users.

**Show at the end:** a test in which 5,000 pretend members use the workspace at once on local staging, with the slowest parts named.

## Level 4: releasing (months 7–12 and on)
- [Google SRE book](https://sre.google/sre-book/table-of-contents/): release engineering and postmortems.
- Releasing a model, the CLI and the computer app: lists to check, signed files, the way back.

**Show at the end:** a release list for each of the model, `craftly.mjs` and the computer app, used for three releases.
