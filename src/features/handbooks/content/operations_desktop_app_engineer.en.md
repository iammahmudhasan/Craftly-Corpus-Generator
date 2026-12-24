---
title: Desktop App Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
Some of our work cannot run in a browser tab: lending a computer's power, running local tools, working with large files. That needs an app installed on members' computers, on Windows, macOS and Linux. Such an app sits close to people's private files and machines, so it must be small, safe, easy to update and honest about what it does. You build and look after it.

## Who you work with
- **Reports to:** your Team Lead in Software Engineering, and the leaders above them in Operations.
- **Works with:** Backend Engineers (the services the app talks to), DevOps Engineers (builds, signing and releases), Security Engineers and the Security team (every permission the app asks for), Inference & Serving Engineers (when the app runs models).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the app's code, its build steps and the list of permissions it asks for.
3. Build and install it on two different operating systems.
4. Fix one small, real issue and get it reviewed.

## A working day, step by step
1. Mark attendance on Home. Read crash reports and member feedback about the app.
2. Reproduce a bug on the operating system it was reported on before fixing it.
3. Ask for the fewest permissions possible; explain every one in plain words on screen.
4. Test on Windows, macOS and Linux before a release, including updating from the last version.
5. Write release notes a member can understand.

## What you hand in every week
- Changes merged with checks passing.
- Crashes and bugs closed, by operating system.
- Release readiness: what is tested, what is not.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A release breaks on one operating system | Stop the rollout, keep the old version available, fix and test again. |
| The app needs a new permission | Write why, get the Security team's approval, and show the reason to the member. |
| An update fails halfway | The app must still start; keep the old version until the new one is verified. |
| A member's computer gets slow while lending power | Respect the member's limits; their own work always comes first. |

## Never
- Read files the member did not choose.
- Ship an unsigned or unreviewed build.
- Collect data the member was not told about.
- Keep running in the background after the member turns it off.

## How we know the work is good
- Members install and update without help.
- Crashes are rare and fixed quickly.
- The Security team can explain every permission the app has.

# Learning book

## Level 1: programming (weeks 1–8)
- **TypeScript and the web platform:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html), [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn)
- **Rust basics** (for small, safe native parts): [The Rust Programming Language](https://doc.rust-lang.org/book/)
- **Shell and Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**Show at the end:** a command-line tool in Rust that reads a folder and prints a summary, with tests.

## Level 2: desktop frameworks (weeks 9–16)
- [Tauri documentation](https://tauri.app/): small apps with a web interface and a Rust core.
- [Electron documentation](https://www.electronjs.org/docs/latest): know it, because many apps use it; learn its security checklist.
- Packaging, code signing and automatic updates on each operating system.

**Show at the end:** a small app built for all three operating systems that updates itself from one version to the next.

## Level 3: operating systems (weeks 17–28)
- **Book (free):** [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/): processes, memory, files, concurrency.
- **Course:** [MIT 6.1810 Operating System Engineering](https://ocw.mit.edu/courses/6-1810-operating-system-engineering-fall-2023): lectures and labs on xv6.
- **The mathematics:** measuring use of CPU, memory and power; averages and percentiles of response time.

**Show at the end:** a measurement of how much CPU, memory and battery your app uses when idle and when busy, on two machines, with a fix that lowers one of them.

## Level 4: expert (months 8–12 and on)
- Running heavy work safely on members' machines: sandboxing, limits, pausing when the member needs the computer.
- Security of desktop apps: [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- Running models locally: [llama.cpp](https://github.com/ggml-org/llama.cpp)

**Show at the end:** a written design for how our app runs heavy work on a member's computer without disturbing them or exposing their files, reviewed by the Team Lead and the Security team.
