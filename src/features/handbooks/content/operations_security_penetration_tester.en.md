---
title: Penetration Tester
updated: 24 December 2026
---
# Handbook

## Why this position exists
Every new feature, release and configuration change can open a hole. Regular, methodical testing catches most of them before an attacker does. You test our systems against known classes of weakness, on a schedule and before major releases, and you report clearly enough that engineers can fix each finding quickly.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** Application Security and Cloud Security Engineers, the Offensive Security Expert, the engineers who own what you test.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the rules of engagement and the last test reports.
3. Set up your testing tools and access to staging.
4. Test one small feature on staging using a checklist, and write a short report.

## A working day, step by step
1. Mark attendance on Home.
2. Test only what is in the approved scope, on staging unless production testing is approved in writing.
3. Follow a checklist so nothing is skipped, then look for what the checklist misses.
4. Confirm each finding twice before reporting it.
5. Write findings with steps, evidence, impact and a suggested fix; retest after the fix.

## What you hand in every week
- Tests completed and their reports.
- Findings by severity.
- Retests of fixed findings.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A critical finding | Report to the Head of Security Team and the owner the same day; do not wait for the full report. |
| You are not sure something is a real problem | Check with a second tester before reporting. |
| The owning team disagrees with severity | Explain the attack path; the Head of Security Team decides. |
| A test starts affecting the service | Stop at once and tell the owner. |

## Never
- Test outside the scope or schedule.
- Keep or copy real data you come across.
- Leave tools, accounts or changes behind after a test.

## How we know the work is good
- Releases are tested before they ship.
- Reports are clear, and fixes follow quickly.
- Retests show findings are really fixed.

# Learning book

## Level 1: foundations (weeks 1–8)
- **Linux, networking, the shell:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/), [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **The web:** [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn)
- **Python for small tools:** [Python tutorial](https://docs.python.org/3/tutorial/)

**Show at the end:** all Bandit levels, and a script that checks a list of pages for missing security headers.

## Level 2: web testing (weeks 9–20)
- **Labs:** [PortSwigger Web Security Academy](https://portswigger.net/web-security)
- **Standards and checklists:** [OWASP Top 10](https://owasp.org/www-project-top-ten/), [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/)
- **Practice:** [picoCTF](https://picoctf.org/)
- **The mathematics:** how to estimate severity (likelihood and impact), entropy of tokens, counting the size of a search space.

**Show at the end:** 60 Web Security Academy labs, and a test report on a practice application in our format.

## Level 3: wider testing (weeks 21–32)
- **Course:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Network and cloud:** ports, services, misconfigurations; [CIS Benchmarks](https://www.cisecurity.org/cis-benchmarks)
- **Course:** [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/)

**Show at the end:** a full test of one of our features on staging, with findings, fixes and retests.

## Level 4: expert (months 9–12 and on)
- Testing AI features: [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/)
- Testing desktop apps and command-line tools.

**Show at the end:** a release test plan for our workspace that the team runs before every major release, reviewed by the Head of Security Team.
