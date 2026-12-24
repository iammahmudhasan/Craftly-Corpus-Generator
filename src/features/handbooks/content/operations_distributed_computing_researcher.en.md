---
title: Distributed Computing Researcher
updated: 24 December 2026
---
# Handbook

## Why this position exists
Large labs train on thousands of GPUs in one building joined by very fast links. Our compute is often spread across machines that are slower to reach, come and go, and are not all the same. You study how to train and run models well under those conditions. That means sending less data between machines, carrying on when a machine drops out, balancing slow and fast machines, and staying correct when a machine sends bad results.

## Who you work with
- **Reports to:** your Team Lead in Research Lab, and the leaders above them in Operations.
- **Works with:** Pre-training Engineers and Inference & Serving Engineers (they use what you prove), Algorithms & Optimization Researchers, Security (machines that cannot be trusted), the small team that runs our compute.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the lab's notes on distributed training and the open questions.
3. Run a small data-parallel training on two machines (or two processes) and measure time spent computing against time spent communicating.
4. Write one page: one cost of training across slow links and an experiment that would cut it.

## A working day, step by step
1. Mark attendance on Home. Check your experiments.
2. Simulate first: add delay, limit bandwidth and drop machines in a controlled test before using real machines.
3. Measure three things: final model quality, time to reach it, and bytes sent.
4. Compare every method with plain data-parallel training at the same compute.
5. Log setup, network conditions, the three numbers, and any failure you saw.

## What you hand in every week
- Experiments with quality, time and bytes for each.
- One note: what works under which network conditions, and how sure you are.
- For each proven method, a hand-over note with settings and the conditions it was tested under.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A method saves bandwidth but the model is worse | Report both numbers; find where the trade-off is acceptable. |
| A machine drops out in the middle of a step | Make sure training carries on and loses at most that machine's work; test it on purpose. |
| A machine may send wrong results | Assume it will. Test robust aggregation and checks before trusting any result. |
| It works in simulation but not on real machines | Measure the real network; your simulation missed something. Update it. |

## Never
- Report speed without the final quality.
- Assume every machine is honest or always online.
- Test a fault-tolerance claim without actually causing the fault.
- Run experiments on members' machines without their consent.

## How we know the work is good
- Training across slow links reaches close to the quality of fast-link training, and the gap is measured.
- Our training survives machines leaving and joining.
- Every method has been tested under the conditions it claims to handle.

# Learning book

Distributed computing joins systems engineering with optimisation. You need to understand both how networks and machines fail and how gradient methods behave when updates are late, compressed or wrong.

## Level 1: programming and systems (weeks 1–8)
- **Python, PyTorch, Git, Linux:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **Networking basics:** latency against bandwidth, TCP, what a round trip costs.
- **PyTorch distributed:** processes, all-reduce, data parallelism.

**Show at the end:** data-parallel training of a small model across several processes, with a plot of time per step against the number of processes.

## Level 2: the mathematics (weeks 9–18)
- **Linear algebra and calculus:** [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Optimisation:** SGD with stale or compressed gradients, local SGD, why averaging models works. [Convex Optimization (Boyd and Vandenberghe)](https://web.stanford.edu/~boyd/cvxbook/)
- **Probability:** failure rates, expected time with machines that drop out, sampling for checks. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Cost models:** the time of an all-reduce from latency, bandwidth and number of machines; compute against communication.

**Show at the end:** a cost model that predicts the time per step of your Level 1 training from latency, bandwidth and machine count, checked against measurements.

## Level 3: distributed systems and parallel training (weeks 19–32)
- **Course:** [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/): lectures and labs, including Raft. Lecture videos are linked from the course page.
- **Book:** [The Ultra-Scale Playbook (Hugging Face)](https://huggingface.co/spaces/nanotron/ultrascale-playbook): data, tensor, pipeline and expert parallelism.
- **Course:** [Stanford CS336](https://stanford-cs336.github.io/): the lectures on parallelism.

**Show at the end:** training of a small model in which machines leave and join on purpose during the run, with the final quality compared with a run where nothing failed.

## Level 4: research (months 8–12 and on)

### Papers to read (in this order)
1. [GPipe (2018)](https://arxiv.org/abs/1811.06965) and [Megatron-LM (2019)](https://arxiv.org/abs/1909.08053)
2. [Efficient Large-Scale Language Model Training on GPU Clusters (2021)](https://arxiv.org/abs/2104.04473)
3. [ZeRO (2019)](https://arxiv.org/abs/1910.02054)
4. [Deep Gradient Compression (2017)](https://arxiv.org/abs/1712.01887)
5. [Byzantine-Tolerant Machine Learning, Krum (2017)](https://arxiv.org/abs/1703.02757): training when some machines lie.
6. [Distributed Deep Learning in Open Collaborations (2021)](https://arxiv.org/abs/2106.10207): volunteers trained a Bangla model together.
7. [SWARM Parallelism (2023)](https://arxiv.org/abs/2301.11913): training on unreliable, mixed machines.
8. [DiLoCo (2023)](https://arxiv.org/abs/2311.08105): training with rare communication.
9. [INTELLECT-1 Technical Report (2024)](https://arxiv.org/abs/2412.01152): a 10B model trained across continents.
10. [Petals (2022)](https://arxiv.org/abs/2209.01188): running large models across many people's machines.

**Show at the end:** a write-up on one method that makes training across slow, unreliable machines better, tested in simulation and on real machines, with quality, time and bytes against plain data parallelism, a hand-over note and a review by two other researchers.
