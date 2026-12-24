---
title: Pre-training Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
Pre-training is where a language model learns the language itself: billions of tokens, weeks of compute, and one mistake can waste all of it. You plan, run and watch the training of Craftly Alphabet's base model, so that every GPU hour turns into a better model.

## Who you work with
- **Reports to:** your Team Lead in Model, and above them COO (1).
- **Works with:** Data Engineers (they deliver the training data), Research Lab (they prove ideas at small scale before you use them at full scale), AI Evaluation Engineers (they measure every checkpoint), Platform (the computers and storage the run depends on), Supervised Fine-Tuning Engineers (they take your base model next).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the training notes of the current run: model size, data mix, learning-rate schedule, the last loss curve and every incident so far.
3. Reproduce a small run (a model of a few million parameters) from the repository on your own, and get the same loss curve within noise.
4. Read the evaluation reports of the last three checkpoints.

## A working day, step by step
1. Mark attendance on Home. Open the dashboard of the running job before anything else.
2. Check loss, gradient norm, learning rate, tokens per second and GPU memory. Compare with yesterday.
3. Look for loss spikes, NaNs, stalled nodes, slow data loading. Act on anything abnormal before new work.
4. Work on the next change in a small run first: one change at a time, with a written hypothesis and a result.
5. Write in the run log: what you changed, why, what happened. A change without a log line did not happen.
6. Make sure checkpoints are saved, readable and copied before you stop for the day.

## What you hand in every week
- Tokens trained, loss at the end of the week, and throughput.
- Incidents (spikes, restarts, lost hours) and what caused them.
- Small-scale experiments run, with results, and the one change you propose for the main run.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| The loss spikes | Note the step. If it does not recover in a few hundred steps, roll back to the last good checkpoint and skip or inspect the data batch. |
| Loss becomes NaN | Stop the run. Check the precision settings, the learning rate and the last data batch. Never let it run on. |
| Throughput drops | Look for a slow node, data-loading stalls or full disks before touching the model. |
| An evaluation score falls while the loss improves | Tell the AI Evaluation Engineer the same day; check the data mix and for leaks. |
| Someone asks to change the main run quickly | Test it in a small run first. Big runs only take tested changes. |

## Never
- Change two things in the main run at once.
- Delete a checkpoint without a copy and written approval.
- Train on data the Data team has not cleared, or on sealed test questions.
- Leave a run unwatched for a day without someone named to look after it.

## How we know the work is good
- Few lost GPU hours: restarts and rollbacks are rare and short.
- The run log lets anyone replay what happened.
- Each checkpoint scores better than the last on the standard tests.

# Learning book

This is one of the most demanding positions. You need solid mathematics, deep learning from first principles, systems knowledge of GPUs and distributed training, and the papers that set today's practice. Work in order. Each level ends with something you show your Team Lead.

## Level 1: programming and tools (weeks 1–4)
- **Python** to an advanced level: classes, generators, typing, profiling, tests. [Python tutorial](https://docs.python.org/3/tutorial/)
- **Shell, Git, remote machines, tmux:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git book](https://git-scm.com/book/en/v2)
- **NumPy and PyTorch:** tensors, broadcasting, autograd, modules, data loaders. [PyTorch tutorials](https://pytorch.org/tutorials/)

**Show at the end:** a small multilayer network trained on a toy dataset in PyTorch, with a written explanation of every line.

## Level 2: the mathematics (weeks 5–14)

### 2a. Linear algebra
- Vectors, matrices, matrix multiplication as a change of basis, rank, eigenvalues, singular value decomposition.
- Why attention is matrix products, why low-rank matters (LoRA, compression).
- **Video:** [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **Course:** [MIT 18.06 Linear Algebra (Gilbert Strang)](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)

### 2b. Calculus and optimisation
- Derivatives, partial derivatives, the chain rule, Jacobians; backpropagation as the chain rule over a graph.
- Gradient descent, momentum, Adam; learning-rate warm-up and decay; why large batches need care.
- Convexity, and why deep networks train anyway.
- **Video:** [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Book (free):** [Convex Optimization (Boyd and Vandenberghe)](https://web.stanford.edu/~boyd/cvxbook/), chapters 1–3 and 9.

### 2c. Probability and information theory
- Random variables, expectation, variance, the normal distribution; maximum likelihood.
- Entropy, cross-entropy, KL divergence; why the training loss is a cross-entropy and what perplexity means.
- **Course:** [MIT 18.05 Introduction to Probability and Statistics](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Book (free):** [Mathematics for Machine Learning (Deisenroth, Faisal, Ong)](https://mml-book.github.io/): chapters 2–7.

### 2d. Numbers in a computer
- Floating point: fp32, bf16, fp16, fp8; overflow, underflow, why loss scaling exists.
- **Paper:** [Mixed Precision Training (2017)](https://arxiv.org/abs/1710.03740)

**Show at the end:** derive by hand the gradient of a softmax cross-entropy loss and of one attention layer, then check both against PyTorch's autograd.

## Level 3: deep learning and transformers (weeks 15–24)
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html): all of it, from micrograd to "Let's build GPT" and the tokenizer lecture.
- **Book (free):** [Dive into Deep Learning](https://d2l.ai/): chapters on optimisation, attention and transformers.
- **Book (free):** [Deep Learning (Goodfellow, Bengio, Courville)](https://www.deeplearningbook.org/): part I and chapter 8.
- **Code:** [nanochat (Karpathy)](https://github.com/karpathy/nanochat): a small, complete pipeline from tokenizer to chat model.
- Tokenisers for Bangla: byte-level BPE, vocabulary size, how many tokens a Bangla sentence costs.

**Show at the end:** a GPT-style model of 10–50 million parameters trained from scratch on Bangla text, with a loss curve, sample outputs and a short note on what you would change.

## Level 4: training at scale (weeks 25–36)
- **Course:** [Stanford CS336: Language Modeling from Scratch](https://stanford-cs336.github.io/): the whole course with its assignments.
- **Guide (free):** [The Ultra-Scale Playbook: Training LLMs on GPU Clusters (Hugging Face)](https://huggingface.co/spaces/nanotron/ultrascale-playbook): data, tensor, pipeline and context parallelism, ZeRO.
- **Book (free):** [Machine Learning Engineering Open Book (Stas Bekman)](https://github.com/stas00/ml-engineering): hardware, debugging, instabilities, checkpoints.
- GPUs: memory hierarchy, why attention is memory-bound, what a kernel is. [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), chapters 1–5.
- Measuring a run: tokens per second, model FLOPs utilisation, where the time goes (profiling).

**Show at the end:** the same small model trained on two or more GPUs with data parallelism and then with ZeRO, a table of memory and throughput for each, and the profiler trace explained.

## Level 5: expert (months 9–12 and on)

### Papers to read (in this order)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762): the transformer.
2. [Language Models are Few-Shot Learners (GPT-3, 2020)](https://arxiv.org/abs/2005.14165): what scale gives.
3. [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361) and [Training Compute-Optimal Large Language Models (Chinchilla, 2022)](https://arxiv.org/abs/2203.15556): how to split compute between model size and data.
4. [Decoupled Weight Decay Regularization (AdamW, 2017)](https://arxiv.org/abs/1711.05101).
5. [RoFormer: rotary position embedding (2021)](https://arxiv.org/abs/2104.09864) and [GQA: grouped-query attention (2023)](https://arxiv.org/abs/2305.13245): two choices most current models make.
6. [FlashAttention (2022)](https://arxiv.org/abs/2205.14135) and [FlashAttention-2 (2023)](https://arxiv.org/abs/2307.08691): attention that respects the memory hierarchy.
7. [Megatron-LM (2019)](https://arxiv.org/abs/1909.08053) and [ZeRO (2019)](https://arxiv.org/abs/1910.02054): splitting a model across many GPUs.
8. [Tensor Programs V: μTransfer (2022)](https://arxiv.org/abs/2203.03466): tuning on a small model and moving the settings to a large one.
9. [LLaMA (2023)](https://arxiv.org/abs/2302.13971) and [The Llama 3 Herd of Models (2024)](https://arxiv.org/abs/2407.21783): full recipes of open models, including what went wrong.
10. [Pythia (2023)](https://arxiv.org/abs/2304.01373) and [OLMo (2024)](https://arxiv.org/abs/2402.00838): open training runs with every checkpoint and the data.
11. [Scaling Data-Constrained Language Models (2023)](https://arxiv.org/abs/2305.16264): what to do when there is not enough text, the usual case for Bangla.
12. [DiLoCo: Distributed Low-Communication Training (2023)](https://arxiv.org/abs/2311.08105) and [SWARM Parallelism (2023)](https://arxiv.org/abs/2301.11913): training across computers with slow links between them.

**Show at the end:** a written training plan for a model of a size your Team Lead names: compute budget, model shape, data mix, schedule, parallelism, expected loss from a scaling-law fit on your own small runs, and the risks. It is reviewed by the Team Lead and a Research Scientist.
