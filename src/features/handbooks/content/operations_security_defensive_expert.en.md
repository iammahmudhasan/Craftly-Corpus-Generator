---
title: Defensive Security Expert
updated: 2 January 2027
---
# Handbook

## Why this position exists
Attackers need to find one way in; defenders have to cover all of them. You design and maintain our defences in depth: hardened machines and accounts, logging that would show an attack, detection rules, and controls that slow an attacker down long enough for us to respond. You also take what the offensive testers find and turn it into lasting protection.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** the Security Operations Analyst (who watches the alerts you design), Offensive Security Experts and Penetration Testers (who test your defences), Incident Response, Cloud Security, the Platform Engineers.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. List what we log today and where those logs go.
3. Pick three likely attacks and check whether our logs would show each one.
4. Write the gaps you found and what would close them.

## A working day, step by step
1. Mark attendance on Home. Review alerts that fired and alerts that should have.
2. Improve one defence at a time: a hardening setting, a log source, a detection rule.
3. Test each new detection by simulating the attack in a safe environment.
4. Tune rules to cut false alarms without missing real attacks.
5. Write what you changed and what it now catches.

## What you hand in every week
- Defences added or improved, each with its test.
- False alarms reduced, and missed detections found.
- Lessons from offensive tests turned into fixes.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| An offensive test went unnoticed | Find which log or rule was missing; add it; ask for the test again. |
| A rule fires too often | Study the false alarms; narrow the rule; never just turn it off. |
| A new attack technique is published | Check whether we would see it; add a detection if not. |
| Logs could contain private messages | Do not log them. We never log the content of encrypted chats. |

## Never
- Log message content, passwords or tokens.
- Disable a defence without written approval and a replacement.
- Test attacks outside an approved scope.

## How we know the work is good
- Offensive tests are detected quickly.
- False alarms are few, so real ones get attention.
- Every major attack technique we expect has a detection.

# Learning book

## Level 1: systems and networks (weeks 1–8)
- **Linux, shell, networking:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/), [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **Windows and macOS basics:** users, services, logs, updates.

**Show at the end:** a small lab of two machines whose logs you collect in one place.

## Level 2: defence (weeks 9–18)
- **Frameworks:** [NIST Cybersecurity Framework 2.0](https://www.nist.gov/cyberframework), [CIS Critical Security Controls](https://www.cisecurity.org/controls)
- **Attacker behaviour:** [MITRE ATT&CK](https://attack.mitre.org/): learn how each tactic would appear in logs.
- **Practice:** [picoCTF](https://picoctf.org/): forensics and general skills problems.
- **The mathematics:** base rates and false alarms, precision and recall of a detection rule, thresholds.

**Show at the end:** five detection rules for five ATT&CK techniques, each tested in your lab, with false-alarm rates.

## Level 3: systems security (weeks 19–30)
- **Course:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Incident response:** [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- **Network analysis:** [Wireshark documentation](https://www.wireshark.org/docs/)

**Show at the end:** a defence plan for one of our systems that covers prevent, detect and respond, tested against a simulated attack.

## Level 4: expert (months 8–12 and on)
- Detection engineering at scale; working with offensive testers in joint exercises.
- Defending AI systems: [MITRE ATLAS](https://atlas.mitre.org/)

**Show at the end:** a joint exercise with the offensive team: what they tried, what we caught, what we missed and what changed. Reviewed by the Head of Security Team.
