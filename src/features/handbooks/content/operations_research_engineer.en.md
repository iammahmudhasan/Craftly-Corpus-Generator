---
title: Research Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
Researchers have more ideas than time to build the code for them. A research engineer turns ideas into experiments that run correctly, quickly and repeatably: training scripts, evaluation pipelines, data loaders, and tools that let a researcher test five ideas in the time one took before. Good research engineering is often what decides whether a lab finds anything at all.

## Who you work with
- **Reports to:** your Team Lead in Research Lab, and the leaders above them in Operations.
- **Works with:** every researcher in Research Lab, the Model team (who receive proven methods), Benchmark & Evaluation Researchers (evaluation code), DevOps (compute and storage).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the lab's code: the training script, the evaluation script, how experiments are logged.
3. Run one full small experiment from start to finish and time each part.
4. Fix one thing that slowed you down and get it reviewed.

## A working day, step by step
1. Mark attendance on Home. Check running experiments and failed jobs.
2. Agree with the researcher what the experiment must show before writing code.
3. Write code that is tested on a tiny case first; check that the loss goes down and the numbers make sense.
4. Make every run repeatable: fixed seeds, recorded settings, code commit, data version.
5. Log what you built, what it runs, and how long it takes.

## What you hand in every week
- Tools and experiments delivered to researchers.
- Speed-ups and bugs fixed in the lab's code.
- Any result you suspect is caused by a bug.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A result looks too good | Look for a bug first: data leakage, wrong labels, test data in training. |
| A run cannot be repeated | Find what was not recorded and record it from now on. |
| Researchers wait on compute | Profile the code; a 2× faster script is worth more than a new idea. |
| Two experiments use different evaluation code | Make one shared evaluation and rerun both. |

## Never
- Hand a researcher numbers from code you have not tested.
- Change evaluation code without telling everyone who uses it.
- Delete experiment logs or checkpoints others may need.

## How we know the work is good
- Researchers test more ideas per week because of your tools.
- Results can be repeated by anyone from the log.
- Bugs are found before results are shared.

# Learning book

## Level 1: programming (weeks 1–6)
- **Python and PyTorch:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/)
- **Shell, Git, Linux:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **Training practice:** [Andrej Karpathy, A Recipe for Training Neural Networks](http://karpathy.github.io/2019/04/25/recipe/)

**Show at the end:** a training script for a small model with tests, fixed seeds and logged settings, that gives the same loss twice.

## Level 2: the mathematics (weeks 7–16)
- **Linear algebra:** [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **Calculus and optimisation:** gradients, backpropagation, Adam. [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Probability and statistics:** seeds and variance, confidence intervals. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Floating point:** precision, overflow, why mixed precision needs care.

**Show at the end:** backpropagation for a small network written by hand, checked against PyTorch's gradients.

## Level 3: deep learning engineering (weeks 17–30)
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), all of it.
- **Course:** [Stanford CS336](https://stanford-cs336.github.io/): all assignments.
- **Scale:** [The Ultra-Scale Playbook](https://huggingface.co/spaces/nanotron/ultrascale-playbook)
- **GPU basics:** [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), [Triton](https://github.com/triton-lang/triton)

**Show at the end:** a small GPT trained on Bangla across two GPUs, with profiling, mixed precision, checkpoints that resume, and an evaluation script.

## Level 4: expert (months 8–12 and on)

### Papers to read (in this order)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762)
2. [Mixed Precision Training (2017)](https://arxiv.org/abs/1710.03740)
3. [ZeRO (2019)](https://arxiv.org/abs/1910.02054)
4. [FlashAttention (2022)](https://arxiv.org/abs/2205.14135)
5. [Pythia (2023)](https://arxiv.org/abs/2304.01373) and [OLMo (2024)](https://arxiv.org/abs/2402.00838): open, repeatable training.

**Show at the end:** a tool or pipeline that made the lab's experiments measurably faster or more reliable, with before-and-after numbers and documentation. Reviewed by the Team Lead and two researchers.
