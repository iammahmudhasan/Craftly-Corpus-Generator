---
title: Application Security Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
Most attacks on companies like ours come through the application: a missing access check, an upload that is not screened, a link that leaks a file, a key that never expires. You test our website, server functions, command-line tool and apps for these holes, and you work with engineers until each one is closed and covered by a test.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** the Quality & Release Engineers and the Full-Stack Engineers in Engineering & Research, Penetration Testers, the Platform Engineers.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the security audit notes and the checks in `scripts/lib/` that guard uploads, keys and access.
3. Set up staging and our command-line tool; list every action a normal member can call.
4. Test three of those actions for access-control mistakes on staging.

## A working day, step by step
1. Mark attendance on Home. Review new changes that touch access, uploads, files or keys.
2. Test on staging only, within the approved scope.
3. For each action, try it as the wrong user, with no session, with an expired key, and with input that is too large or malformed.
4. Write each finding with steps to reproduce, impact and a proposed fix.
5. When it is fixed, check the fix and ask for an automatic check.

## What you hand in every week
- Findings with severity and reproduction steps.
- Fixes verified.
- Automatic checks added because of your findings.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| One member can read another's data | Severity high; tell the Head of Security Team and the owning engineer at once. |
| An upload bypasses screening | Report, and check whether real uploads used the same path. |
| A fix only blocks your exact test | Test variations; ask for a fix of the cause. |
| A finding is in a third-party library | Check whether we are affected; update or isolate it. |

## Never
- Test production without written approval.
- Read or keep real members' data found during testing.
- Disclose an unfixed hole outside those fixing it.

## How we know the work is good
- Access-control and upload holes are found before release.
- Every fixed hole has a check that prevents it returning.
- Engineers ask you to look at designs early.

# Learning book

## Level 1: building before breaking (weeks 1–8)
- **The web:** [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn), [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **TypeScript, Python, SQL:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html), [Python tutorial](https://docs.python.org/3/tutorial/), [PostgreSQL documentation](https://www.postgresql.org/docs/current/)
- **Shell and Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**Show at the end:** a small web app with sign-in and file upload that you built yourself.

## Level 2: web security (weeks 9–18)
- **Course:** [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/)
- **Labs:** [PortSwigger Web Security Academy](https://portswigger.net/web-security): all apprentice and practitioner labs on access control, authentication, file upload, injection, SSRF.
- **Standards:** [OWASP Top 10](https://owasp.org/www-project-top-ten/), [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/)
- **The mathematics:** entropy of tokens and passwords, probability of guessing, why time-based codes expire.

**Show at the end:** 50 Web Security Academy labs solved, and your own app from Level 1 tested and fixed.

## Level 3: our stack (weeks 19–28)
- Row level security in PostgreSQL and Supabase; signed URLs; API keys and their scopes; ZIP and file parsing risks.
- **Systems security:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)

**Show at the end:** an access-control review of one of our features on staging, with findings, fixes and checks.

## Level 4: expert (months 7–12 and on)
- Threat modelling, secure code review at scale, fuzzing parsers.
- AI features: [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/), [Indirect Prompt Injection (2023)](https://arxiv.org/abs/2302.12173)

**Show at the end:** a full security review of one major part of our workspace, with a threat model, findings, verified fixes and checks. Reviewed by the Head of Security Team.
