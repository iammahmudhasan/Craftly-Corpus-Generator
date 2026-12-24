---
title: Frontend Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
Most of our members work on a phone, often on a slow connection, and many read Bangla more easily than English. The workspace has to be clear, quick and usable for them, in light and dark mode, without losing work when the network drops. You build the screens they use every day and keep them fast and accessible.

## Who you work with
- **Reports to:** your Team Lead in Software Engineering, and the leaders above them in Operations.
- **Works with:** Backend Engineers (the data behind each screen), Graphic & Brand Designers (how it looks), Security Engineers (what the browser may and may not do), members who report bugs through Feedback.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read AGENTS.md, the module layout in `src/features/`, and the dark-mode colour rules.
3. Run the site locally and open it on a real phone on a slow network.
4. Fix one small, real interface issue and get it reviewed.

## A working day, step by step
1. Mark attendance on Home. Read new feedback and diagnostics that touch the screens.
2. Before building, check the design on a phone width first, then on a desktop.
3. Keep each file small and inside its module; data goes through the controller, not the view.
4. Check: typecheck, build, the page on a phone, dark mode, a keyboard-only pass, and the Bangla text.
5. Write in the commit what changed and why, with a screenshot for visible changes.

## What you hand in every week
- Changes merged, each with checks passing and a screenshot.
- Bugs from members that you closed.
- One place where a page is slow or hard to use, measured, with a plan.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A page is slow on phones | Measure bundle size and requests; split code, load less, show a skeleton instead of empty dashes. |
| Text overflows on a small screen | Fix the layout for 360-pixel width; never hide content to make it fit. |
| A member's upload fails mid-way | Keep their files in the queue, show what happened in plain words, let them retry. |
| A design does not work in dark mode | Use the named colours from the theme; never hard-code a colour. |

## Never
- Put the text of encrypted chats into logs, analytics or crash reports.
- Use `dangerouslySetInnerHTML` with anything a user wrote.
- Ship a change you did not look at on a phone.
- Add a large library for a small job.

## How we know the work is good
- Members finish their tasks without asking for help.
- Pages open fast on an ordinary phone.
- Feedback about confusing screens goes down over time.

# Learning book

## Level 1: the web platform (weeks 1–8)
- **HTML, CSS and JavaScript:** [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn)
- **TypeScript:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- **Shell and Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**Show at the end:** a small page with a form that works on a phone and a desktop, without any framework.

## Level 2: React and our stack (weeks 9–16)
- **React:** [react.dev, Learn React](https://react.dev/learn): all chapters, especially state and effects.
- **Styling:** [Tailwind CSS documentation](https://tailwindcss.com/docs)
- **Our patterns:** the module rules in AGENTS.md; read one feature module end to end.
- **The mathematics:** CSS layout arithmetic (percentages, flex growth, grid fractions), colour contrast ratios, and how long a request takes at a given bandwidth.

**Show at the end:** a small feature in our structure (service, controller, model, view) with a test of its model.

## Level 3: quality (weeks 17–28)
- **Accessibility:** [web.dev Learn Accessibility](https://web.dev/learn/accessibility)
- **Performance:** [web.dev Learn Performance](https://web.dev/learn/performance)
- **Security in the browser:** [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/): XSS, CSP, cookies, same-origin.
- **Testing in a real browser:** [Playwright documentation](https://playwright.dev/docs/intro)

**Show at the end:** a Playwright test that signs in, uses one page on a phone viewport, and checks that nothing is wider than the screen.

## Level 4: expert (months 8–12 and on)
- Offline-first pages and service workers: [MDN Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)
- Rendering text well in Bangla: fonts, line breaking, numbers.
- Making large lists and chats smooth on weak phones.

**Show at the end:** one page of ours measured before and after your work (load time, size, accessibility checks), with the written result. Reviewed by the Team Lead.
