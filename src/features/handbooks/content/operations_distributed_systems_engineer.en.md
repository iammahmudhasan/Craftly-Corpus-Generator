---
title: Distributed Systems Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
Our work runs on many machines at once: servers, storage, members' computers that lend power, and later our own machines. Machines fail, networks are slow, messages arrive twice or late. You build the parts that keep the whole system correct anyway: job queues, coordination between machines, storage that does not lose data, and ways to recover when something breaks.

## Who you work with
- **Reports to:** your Team Lead in Software Engineering, and the leaders above them in Operations.
- **Works with:** Backend and DevOps Engineers, Distributed Computing Researchers in Research Lab (new methods you turn into working systems), Inference & Serving and Pre-training Engineers (the jobs your systems run), the Security team (machines that cannot be trusted).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read how uploads, storage offload and scheduled jobs work today, from the decision records and the code.
3. Draw the parts and the messages between them; mark every place a failure could lose or repeat work.
4. Fix one small, real issue and get it reviewed.

## A working day, step by step
1. Mark attendance on Home. Check queues, job failures and alerts.
2. For every change, write what happens if a machine dies at each step, or a message is lost or sent twice.
3. Make every operation safe to repeat (idempotent) and every job resumable.
4. Test failures on purpose on staging: kill processes, cut the network, slow it down.
5. Log what you changed, what you tested and what you found.

## What you hand in every week
- Changes merged, with the failure tests that cover them.
- Incidents and their causes.
- One weakness you found in how our parts talk to each other, with a plan.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A job ran twice | Find why the second run was possible; make the job idempotent. |
| A queue keeps growing | Find the slow consumer; add backpressure before adding machines. |
| Two machines disagree about state | Decide which one is the source of truth; never let both write freely. |
| A member's machine returns a strange result | Do not trust it; check it, and keep a record. |

## Never
- Assume the network is reliable or that clocks agree.
- Ship coordination code without tests that cause failures on purpose.
- Run jobs on members' machines without their consent.

## How we know the work is good
- Machines failing does not lose or corrupt work.
- Queues drain and jobs finish even after outages.
- Every part's failure behaviour is written down and tested.

# Learning book

## Level 1: programming and systems (weeks 1–8)
- **TypeScript, Python, and one systems language (Go or Rust):** [Go tour](https://go.dev/tour/), [The Rust Programming Language](https://doc.rust-lang.org/book/)
- **Operating systems:** [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/): processes, threads, concurrency.
- **Shell and Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**Show at the end:** a small job queue with workers that survives killing a worker in the middle of a job.

## Level 2: the theory (weeks 9–18)
- **Course:** [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/): lectures and all labs, including Raft.
- **Time and order:** [Lamport, Time, Clocks, and the Ordering of Events in a Distributed System (1978)](https://www.microsoft.com/en-us/research/publication/time-clocks-ordering-events-distributed-system/)
- **Consensus:** [In Search of an Understandable Consensus Algorithm, Raft](https://raft.github.io/raft.pdf)
- **The mathematics:** probability of failure across many machines, quorums and why majorities overlap, logical clocks, queueing basics (Little's law).

**Show at the end:** Raft from the 6.5840 labs, passing all tests, and a one-page explanation of why a majority quorum keeps decisions safe.

## Level 3: storage and real systems (weeks 19–30)
- **Databases:** [CMU 15-445 Database Systems](https://15445.courses.cs.cmu.edu/): logging, recovery, concurrency control.
- **Papers:** [Dynamo (2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf), [MapReduce (2004)](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/), [The Google File System (2003)](https://research.google/pubs/the-google-file-system/)
- **Book:** *Designing Data-Intensive Applications* by Martin Kleppmann.

**Show at the end:** a written failure analysis of one of our systems: each failure, what happens now, and what should happen, with tests for the three most dangerous.

## Level 4: expert (months 9–12 and on)
- Training and serving across unreliable machines: [SWARM Parallelism (2023)](https://arxiv.org/abs/2301.11913), [Petals (2022)](https://arxiv.org/abs/2209.01188), [DiLoCo (2023)](https://arxiv.org/abs/2311.08105)
- Machines that may lie: [Byzantine-Tolerant Machine Learning (2017)](https://arxiv.org/abs/1703.02757)
- Reliability practice: [Google SRE book](https://sre.google/sre-book/table-of-contents/)

**Show at the end:** a design, built and tested on staging, for running jobs across machines that come and go, with failure tests and a review by the Team Lead and a Distributed Computing Researcher.
