---
title: Peer-to-Peer Network Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
People lend Craftly Cloud the power of their own computers. Those machines come and go, are slow or fast, and some may give wrong answers. You build the network that still gets honest work done, and that never harms the person who shares their machine.

## Who you work with
- **Reports to:** the Head of Engineering & Research.
- **Works with:** the Applied AI Researcher (what is trained), the Distributed Systems Engineer in Operations, the Security team, Community Managers who hear from contributors.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Draw how a piece of work travels from the coordinator to a contributor and back.
3. Join the network as a contributor, on your own computer.
4. Write down what happens if a contributor disappears in the middle of the work.

## A working day, step by step
1. Mark attendance on Home. Look at the coordinator, the connected machines and failed work.
2. Try every change on a small test network first.
3. Measure before and after: finished work, lost work, traffic.
4. Read what contributors report, and answer with a fix or a reason.

## What you hand in every week
- Machines that took part, work finished and work lost.
- Wrong or suspicious results and how they were found.
- What a contributor will notice in the next version.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| Many machines drop out at once | Look at our last change and at the coordinator first, then at the contributors. |
| Two machines give different results | Let a third one calculate it, and keep all three answers. |
| A contributor says their computer became slow | Treat it as our fault until shown otherwise. |
| The coordinator must be restarted | Save its state, tell people, and choose a quiet hour. |

## Never
- Collect more about a contributor or their computer than the work needs.
- Trust a result only because it arrived.
- Update all machines at once.
- Restart the live coordinator without permission.

## How we know the work is good
- Work survives machines that leave.
- Wrong results are caught before they are used.
- Contributors stay, and bring others.

# Learning book

## Level 1: Programs that talk (weeks 1–6)
- [Go tour](https://go.dev/tour/) or [The Rust Programming Language](https://doc.rust-lang.org/book/)
- [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/): processes, memory, files.
- **Networks:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)

**Show at the end:** three programs on three computers that share a list of work and survive when one is closed.

## Level 2: When parts fail (weeks 7–16)
- [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/)
- [In Search of an Understandable Consensus Algorithm, Raft](https://raft.github.io/raft.pdf)
- [Dynamo (2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- Calculate: if one machine in ten leaves every hour, how often must a task be given twice?

**Show at the end:** a small work queue that loses nothing while you stop machines at random.

## Level 3: Learning across computers (weeks 17–28)
- [Distributed Deep Learning in Open Collaborations (2021)](https://arxiv.org/abs/2106.10207)
- [SWARM Parallelism (2023)](https://arxiv.org/abs/2301.11913)
- [Petals (2022)](https://arxiv.org/abs/2209.01188)
- [DiLoCo (2023)](https://arxiv.org/abs/2311.08105)

**Show at the end:** a small model trained on at least three ordinary computers, compared with one computer.

## Level 4: Trust (months 8–12 and on)
- [Byzantine-Tolerant Machine Learning (2017)](https://arxiv.org/abs/1703.02757)
- Checking results, limits for each machine, signed updates, privacy.

**Show at the end:** a test network in which some machines lie, and the numbers that show how many lies were caught.
