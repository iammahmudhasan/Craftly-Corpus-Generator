---
title: Algorithms & Optimization Researcher
updated: 24 December 2026
---
# Handbook

## Why this position exists
We have less compute than the large labs, so every gain in efficiency counts twice. You look for ways to get the same model quality from less compute and memory. That means better optimisers and learning-rate schedules, settings that carry over from small models to large ones, cheaper attention and architectures, and faster kernels. You prove each on small models and hand it to the Model team.

## Who you work with
- **Reports to:** your Team Lead in Research Lab, and the leaders above them in Operations.
- **Works with:** Pre-training Engineers (who adopt your findings), Model Optimization and Inference & Serving Engineers (efficiency after training), Distributed Computing Researchers (communication cost), Research Scientists.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the Model team's current training recipe: optimiser, schedule, architecture and throughput.
3. Train a small model with that recipe and measure loss against compute spent.
4. Write one page: one place where you think compute is wasted, and how you would test it.

## A working day, step by step
1. Mark attendance on Home. Check your experiments.
2. Compare at equal compute, not equal steps. Plot loss against FLOPs or GPU-hours.
3. Sweep learning rate for every method you compare; a method that wins only at one learning rate has not won.
4. Test at two or three model sizes to see whether the gain holds as models grow.
5. Write in the log: change, compute, loss curves, downstream scores, and the cost in memory or code.

## What you hand in every week
- Experiments with loss-against-compute plots.
- One note: what saves compute, how much, at which sizes, and how sure you are.
- For each proven change, a hand-over note with the exact settings.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A new optimiser wins early but loses late | Run to the end of the schedule; early curves mislead. |
| The gain vanishes at a larger size | Report it; check whether the learning rate needs to scale with width. |
| A faster kernel gives slightly different numbers | Measure the difference and its effect on loss before adopting it. |
| A change saves compute but adds complex code | Write down the cost of maintaining it next to the gain. |

## Never
- Compare methods at equal steps when their cost per step differs.
- Report a gain from a single learning rate or a single seed.
- Hand over a change without the exact settings to reproduce it.

## How we know the work is good
- The Model team's runs reach the same loss with less compute because of your changes.
- Your gains hold at the sizes we actually train.
- Every claim comes with the plot that supports it.

# Learning book

This position needs the deepest mathematics in Research Lab: numerical linear algebra, optimisation theory and enough hardware knowledge to know where time goes.

## Level 1: programming and tools (weeks 1–6)
- **Python, PyTorch, Git:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **Profiling:** where time goes in a training step; the PyTorch profiler.
- **Reading papers:** [S. Keshav, How to Read a Paper](https://www.cs.princeton.edu/courses/archive/fall10/cos597B/papers/howtoread-keshav.pdf)

**Show at the end:** a profile of one training step of a small transformer, with the share of time in attention, matrix multiplications and data loading.

## Level 2: the mathematics (weeks 7–20)
- **Linear algebra:** [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), then [MIT 18.065, Matrix Methods in Data Analysis, Signal Processing, and Machine Learning](https://ocw.mit.edu/courses/18-065-matrix-methods-in-data-analysis-signal-processing-and-machine-learning-spring-2018/): SVD, low rank, randomised methods.
- **Optimisation:** convexity, gradient descent and its convergence, momentum, adaptive methods, learning-rate schedules. [Convex Optimization (Boyd and Vandenberghe), free book](https://web.stanford.edu/~boyd/cvxbook/)
- **Calculus:** Jacobians and Hessians, the curvature of the loss. [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Probability:** gradient noise, why batch size and learning rate interact. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Counting compute:** FLOPs of a transformer forward and backward pass; memory of weights, optimiser state and activations.

**Show at the end:** prove the convergence rate of gradient descent on a smooth convex function, and count by hand the FLOPs and memory of one training step of your small model, then compare with the profiler.

## Level 3: deep learning and efficient models (weeks 21–32)
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html)
- **Course:** [Stanford CS336](https://stanford-cs336.github.io/): the lectures on architectures, kernels, parallelism and scaling.
- **Course:** [MIT 6.5940 Efficient AI Computing](https://hanlab.mit.edu/courses/2024-fall-65940)
- **GPU programming:** [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), and [Triton](https://github.com/triton-lang/triton) for writing kernels in Python.

**Show at the end:** a learning-rate sweep of AdamW at three model sizes, with loss against compute, and a fused kernel for one operation that is faster than the PyTorch version.

## Level 4: research (months 8–12 and on)

### Papers to read (in this order)
1. [Adam (2014)](https://arxiv.org/abs/1412.6980) and [Decoupled Weight Decay, AdamW (2017)](https://arxiv.org/abs/1711.05101)
2. [An Empirical Model of Large-Batch Training (2018)](https://arxiv.org/abs/1812.06162): the gradient noise scale.
3. [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361)
4. [Tensor Programs V, μP (2022)](https://arxiv.org/abs/2203.03466): settings that carry over from small to large models.
5. [GLU Variants Improve Transformer (2020)](https://arxiv.org/abs/2002.05202)
6. [Outrageously Large Neural Networks, mixture of experts (2017)](https://arxiv.org/abs/1701.06538) and [Switch Transformers (2021)](https://arxiv.org/abs/2101.03961)
7. [FlashAttention (2022)](https://arxiv.org/abs/2205.14135): attention arranged around memory traffic.
8. [Mamba (2023)](https://arxiv.org/abs/2312.00752): a sequence model without attention.

**Show at the end:** a write-up on one change that lowers the compute to reach a fixed loss, proven at three sizes with learning-rate sweeps and seeds, with a hand-over note and a review by two other researchers.
