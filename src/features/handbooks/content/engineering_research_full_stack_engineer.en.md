---
title: Full-Stack Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
The workspace is where everybody at Craftly works every day. You take a need from the first question to the finished feature: page, server, database, tests and the words on the button. One person who understands the whole way makes fewer gaps.

## Who you work with
- **Reports to:** the Head of Engineering & Research.
- **Works with:** the Platform Engineer (releases and the database), the Frontend and Backend Engineers in Operations, the Security team, the members who use what you build.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read `AGENTS.md` and run all checks of the repository.
3. Use the workspace for a day as a new member, on a phone.
4. Fix one small fault, with a test that would have caught it.

## A working day, step by step
1. Mark attendance on Home. Read new reports of faults and answer one.
2. Look at how it works today before you change it.
3. Build the smallest version that helps, with its test.
4. Try it on a phone, with slow internet, and in the dark theme.

## What you hand in every week
- What members can do now that they could not do before.
- Faults: new, fixed, and the cause behind them.
- What you removed or made simpler.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A member says "it does not work" | Ask for the steps, do the same, and look at the log before you change anything. |
| A change touches the database | Write a migration that can run twice, and try it on local staging. |
| A page asks for data it should not see | Stop it in the database, not only on the page. |
| You want to add a package | Ask first whether twenty lines of our own would do. |

## Never
- Test on the live system or its data.
- Put a key into the code. The repository is public.
- Switch off a check to get a change through.

## How we know the work is good
- Members need no explanation.
- A fault that was fixed stays fixed.
- The code is smaller after you were there, or has a reason not to be.

# Learning book

## Level 1: The web (weeks 1–8)
- [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- [Pro Git book](https://git-scm.com/book/en/v2)

**Show at the end:** a page with a form that works with the keyboard and on a phone, and says what happened when there is no internet.

## Level 2: Page, server, database (weeks 9–18)
- [react.dev, Learn React](https://react.dev/learn)
- [PostgreSQL documentation](https://www.postgresql.org/docs/current/)
- [Supabase documentation](https://supabase.com/docs)
- Who may see which row, and how the database itself enforces it.

**Show at the end:** a small feature from table to button on local staging, with tests for the wrong person too.

## Level 3: Safe, quick, usable (weeks 19–28)
- [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/)
- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [web.dev Learn Accessibility](https://web.dev/learn/accessibility)
- [web.dev Learn Performance](https://web.dev/learn/performance)
- [Playwright documentation](https://playwright.dev/docs/intro)

**Show at the end:** a page of the workspace that became measurably quicker, with numbers before and after.

## Level 4: The whole system (months 8–12 and on)
- [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/)
- Designing for thousands of members, changing a table that is in use, removing old parts.

**Show at the end:** a feature in use for a month, what it costs the database, and what you would do differently.
