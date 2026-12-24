---
title: Offensive Security Expert
updated: 24 December 2026
---
# Handbook

## Why this position exists
The best way to know whether our defences work is to attack them the way a skilled attacker would, with permission. Penetration testers check systems against known weaknesses. You go further: you plan full campaigns that chain small weaknesses together, test people and processes as well as code, and show the leaders what a real attacker could achieve.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** Penetration Testers, Defensive Security Expert and Security Operations Analyst (who try to catch you), Threat Intelligence (what real attackers do), Incident Response.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the rules of engagement: what may be tested, when, how to stop, who to call.
3. Learn our systems from the outside, the way an attacker would, using only public information.
4. Propose one campaign with goals, scope and risks, for the Head of Security Team to approve.

## A working day, step by step
1. Mark attendance on Home.
2. Work only within a campaign that has written approval, a scope and a stop procedure.
3. Record every action with its time, so defenders can match it with their logs.
4. Stop at once if you touch real member data or risk real harm; report it.
5. At the end, write what you achieved, how, what was detected, and what to fix first.

## What you hand in every week
- Campaign progress against its goals.
- Findings with severity and the attack path.
- Notes for the defenders on what they saw and missed.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| You reach real members' data | Stop, do not copy it, tell the Head of Security Team. |
| A test may cause an outage | Do not run it without explicit approval and a time when it is safe. |
| You find a way in outside the scope | Stop and report; do not continue. |
| Social engineering of staff is in scope | Be respectful; never embarrass anyone; the lesson is for the system. |

## Never
- Attack anything without written approval and scope.
- Attack systems we do not own, including members' personal devices and accounts.
- Keep access, data or tools after a campaign ends.
- Use what you learn against anyone, inside or outside the company.

## How we know the work is good
- Campaigns show realistic risks the leaders act on.
- Defenders get better at catching you over time.
- No campaign ever harms members or the company.

# Learning book

## Level 1: foundations (weeks 1–10)
- **Linux, networking, scripting:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/), [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **Python:** [Python tutorial](https://docs.python.org/3/tutorial/)
- **Web:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)

**Show at the end:** all Bandit levels, and a small tool you wrote that automates a boring part of testing.

## Level 2: attacking applications (weeks 11–22)
- **Labs:** [PortSwigger Web Security Academy](https://portswigger.net/web-security): all levels.
- **Practice:** [picoCTF](https://picoctf.org/), and the further [OverTheWire wargames](https://overthewire.org/wargames/).
- **Course:** [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/)
- **The mathematics:** probability of guessing, entropy of secrets, timing differences and how to measure them reliably.

**Show at the end:** most Web Security Academy labs, including expert ones, solved and written up.

## Level 3: systems and campaigns (weeks 23–36)
- **Course:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Reverse engineering:** [OpenSecurityTraining2](https://ost2.fyi/), [Ghidra](https://ghidra-sre.org/)
- **Attacker behaviour:** [MITRE ATT&CK](https://attack.mitre.org/): plan campaigns as chains of techniques.

**Show at the end:** a full campaign in a lab: from outside access to a defined goal, with the chain of techniques and a defender's report.

## Level 4: expert (months 10–12 and on)
- Attacking AI systems: [MITRE ATLAS](https://atlas.mitre.org/), [Indirect Prompt Injection (2023)](https://arxiv.org/abs/2302.12173)
- Leading joint exercises with defenders.

**Show at the end:** an approved campaign against our staging environment, with the report, the detection timeline and fixes verified. Reviewed by the Head of Security Team.
