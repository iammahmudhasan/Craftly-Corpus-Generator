---
title: Security Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
The specialised Security team tests, watches and responds. You sit inside Software Engineering and make sure what we build is safe from the start: sign-in and two-step verification, row rules in the database, encrypted chat and calls, secrets, and every new feature's design. Fixing a hole after release costs far more than not opening it.

## Who you work with
- **Reports to:** your Team Lead in Software Engineering, and the leaders above them in Operations.
- **Works with:** every engineer in Software Engineering (you review their changes), the Security team (Application Security, Penetration Testers, Incident Response), DevOps (secrets and infrastructure).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the security decision records: sign-in, two-step verification, chat encryption, upload screening, keys.
3. Read the security checks in `scripts/lib/` and run them.
4. Review one recent change for security and write what you found.

## A working day, step by step
1. Mark attendance on Home. Read security alerts and new dependency warnings.
2. Review changes that touch sign-in, access rules, encryption, uploads or secrets before they merge.
3. For each new feature, ask: who can call this, with what, and what can they reach?
4. Turn every fixed hole into an automatic check so it cannot come back.
5. Write what you reviewed and found.

## What you hand in every week
- Changes reviewed, and the problems found.
- New automatic checks added.
- The state of known risks: open, fixed, accepted (and by whom).

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A change weakens a security control | Block it, explain why, help find a safe way. |
| You find a hole in production | Tell the Head of Security Team and the Team Lead at once; fix quietly before talking publicly. |
| A dependency has a known vulnerability | Check whether we are affected; update or work around it the same week. |
| Someone asks to turn off two-step verification for convenience | No. Admin powers always need it. |

## Never
- Weaken encryption or access rules to make a feature easier.
- Test against production systems without written approval.
- Read the text of anyone's encrypted messages.
- Talk about an unfixed hole outside the people who must fix it.

## How we know the work is good
- Holes are found in review, not by attackers.
- Every fixed problem has an automatic check.
- Engineers come to you early with designs, not late with finished code.

# Learning book

## Level 1: programming and the web (weeks 1–8)
- **TypeScript, Python, SQL:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html), [Python tutorial](https://docs.python.org/3/tutorial/), [PostgreSQL documentation](https://www.postgresql.org/docs/current/)
- **How the web works:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Shell and Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**Show at the end:** a small web app with sign-in, built by you, and a list of everything an attacker could try against it.

## Level 2: web and application security (weeks 9–18)
- **Course:** [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/): lectures on video.
- **Practice:** [PortSwigger Web Security Academy](https://portswigger.net/web-security): free labs on every common web attack.
- **Standards:** [OWASP Top 10](https://owasp.org/www-project-top-ten/), [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/)

**Show at the end:** 30 Web Security Academy labs solved, and a security review of one of our features with findings and fixes.

## Level 3: cryptography and systems security (weeks 19–32)
- **Course:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Cryptography:** [A Graduate Course in Applied Cryptography (Boneh and Shoup), free book](https://toc.cryptobook.us/): encryption, signatures, key exchange.
- **The mathematics:** modular arithmetic, groups, discrete logarithms, why hash functions must resist collisions, probability of guessing a key, and the basics of lattice problems that post-quantum schemes rely on.

**Show at the end:** a written explanation of how our chat encryption works and what each part protects against, reviewed by a second engineer.

## Level 4: expert (months 9–12 and on)
- Post-quantum cryptography: the NIST standards (ML-KEM, ML-DSA) and why we use them.
- Threat modelling for every new feature.
- Security of AI features: [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/), [Indirect Prompt Injection (2023)](https://arxiv.org/abs/2302.12173)

**Show at the end:** a threat model for one large part of our workspace, with the top risks, their fixes and automatic checks, reviewed by the Head of Security Team.
