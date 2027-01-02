---
title: Machine Learning Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
Craftly Alphabet is trained here, taught its behaviours here and made ready for people here. One training run takes days of machines, and one careless change can waste all of it. You make sure every hour of computing turns into a better model, and that nothing reaches people before it was measured.

## The areas of this position
Everybody in this position holds one of these areas. Your chief or head says which one is yours, and the box at the top of this handbook shows it.

### Main model training
You run the main training of Craftly Alphabet. You decide how much of which data goes in, watch the curves, and go back to the last good point when it goes wrong.

**Every week:** Tokens trained, the loss, and what went wrong.

### Fine-tuning
With our cases you teach the model the six behaviours: searching and reading, stopping, asking, correcting, coming back later, explaining a calculation.

**Every week:** The new version and how much better each behaviour became.

### Learning from rewards (RL)
You teach the model by giving points for right answers. The 228 accepted coding tasks are used here. You catch the model when it cheats to get points.

**Every week:** How much the points rose, and how many cheats were caught.

### Small and fast models
You make the model smaller so that it runs on a Mac mini with 24 GB, and measure how much quality it loses.

**Every week:** Size, speed and quality side by side.

### Serving the model
You run the model on a server so that everybody can use it, and handle the queue when many come at once.

**Every week:** Seconds to answer, how often it was down, and the cost.

## What AI does, what you decide
AI writes the training code and the graphs. Stopping a training run or letting it go on is decided by a person.

## Who you work with
- **Reports to:** the Head of Engineering & Research, and above them the Chief Technology Officer.
- **Works with:** the AI Evaluation Engineers (they measure every version), the Applied AI Researchers (ideas are proven small before you use them large), the Data Engineers in Operations (the training sets), the Platform Engineers (machines and storage), the Peer-to-Peer Network Engineers (training across contributors' computers), the AI Model Security Engineer in the Security Team.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the notes of the last training run: the data, the settings, the curves and every incident.
3. Repeat a small run from the repository yourself and get the same curve within noise.
4. Read 100 cases of the corpus, so that you know what the model is taught.

## A working day, step by step
1. Mark attendance on Home. Look at the running job before anything else: loss, speed, memory, errors.
2. Change one thing at a time, first on a small run, with the expected result written down.
3. Write every change in the run log: what, why, what happened. A change without a log line did not happen.
4. Hand every new version to the AI Evaluation Engineers before anybody uses it.
5. Before you stop, check that the checkpoints are saved, readable and copied.

## What you hand in every week
- What was trained, and what changed in it.
- The scores of the new version from the AI Evaluation Engineers, with their errors.
- Problems: jumps in the loss, stops, lost hours, and what you did.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| The loss jumps or becomes NaN | Stop, go back to the last good checkpoint, and find the batch or the change that caused it. |
| A score is far better than expected | Suspect that test questions got into the training data. Ask the AI Evaluation Engineers. |
| The model gets points without solving the task | Treat it as cheating: fix the reward and tell the AI Evaluation Engineers. |
| The machines are needed for something else | Save a checkpoint first, then give them up. |

## Never
- Train on sealed cases or on test questions.
- Put a model in front of people before it was measured.
- Delete a checkpoint or training data without written permission.

## How we know the work is good
- Every run can be repeated from its log.
- Each version is better on the measures we agreed on, or we know why not.
- Computing time is rarely lost.

# Learning book

This position needs real mathematics, deep learning from first principles and some knowledge of machines. Work through the levels in order. Level 4 is the part of your own area of work.

## Level 1: programming and tools (weeks 1–4)
- **Python** to an advanced level: [Python tutorial](https://docs.python.org/3/tutorial/)
- **Shell, Git, remote machines:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git book](https://git-scm.com/book/en/v2)
- **PyTorch:** tensors, autograd, modules, data loaders. [PyTorch tutorials](https://pytorch.org/tutorials/)

**Show at the end:** a small network trained on a toy dataset in PyTorch, with every line explained.

## Level 2: the mathematics (weeks 5–14)
- **Linear algebra:** [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab), [MIT 18.06 Linear Algebra](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- **Calculus and optimisation:** the chain rule, gradients, Adam, learning-rate schedules. [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Probability and information:** likelihood, cross-entropy, KL divergence. [MIT 18.05 Introduction to Probability and Statistics](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/), [Mathematics for Machine Learning](https://mml-book.github.io/)
- **Numbers in a computer:** fp32, bf16, fp8, and why loss scaling exists. [Mixed Precision Training (2017)](https://arxiv.org/abs/1710.03740)

**Show at the end:** the gradient of a softmax cross-entropy loss worked out by hand, then checked against PyTorch's autograd.

## Level 3: transformers (weeks 15–24)
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), all of it.
- **Book (free):** [Dive into Deep Learning](https://d2l.ai/): optimisation, attention and transformers.
- **Code:** [nanochat (Karpathy)](https://github.com/karpathy/nanochat): a small pipeline from tokenizer to chat model.
- **Course:** [Stanford CS336: Language Modeling from Scratch](https://stanford-cs336.github.io/)

**Show at the end:** a GPT-style model of 10–50 million parameters trained from scratch on Bangla text, with its loss curve and sample outputs.

## Level 4: your area of work (weeks 25–36)
- **Main model training:** [The Ultra-Scale Playbook (Hugging Face)](https://huggingface.co/spaces/nanotron/ultrascale-playbook), [Machine Learning Engineering Open Book](https://github.com/stas00/ml-engineering), [Training Compute-Optimal Large Language Models (2022)](https://arxiv.org/abs/2203.15556)
- **Fine-tuning:** [Hugging Face TRL](https://github.com/huggingface/trl), [LoRA (2021)](https://arxiv.org/abs/2106.09685), [QLoRA (2023)](https://arxiv.org/abs/2305.14314), [Tülu 3 (2024)](https://arxiv.org/abs/2411.15124)
- **Learning from rewards (RL):** [Reinforcement Learning: An Introduction (Sutton and Barto)](http://incompleteideas.net/book/the-book-2nd.html), [OpenAI Spinning Up](https://spinningup.openai.com/), [Direct Preference Optimization (2023)](https://arxiv.org/abs/2305.18290), [DeepSeekMath (2024)](https://arxiv.org/abs/2402.03300)
- **Small and fast models:** [MIT 6.5940 Efficient AI Computing](https://hanlab.mit.edu/courses/2024-fall-65940), [llama.cpp](https://github.com/ggml-org/llama.cpp), [GPTQ (2022)](https://arxiv.org/abs/2210.17323), [AWQ (2023)](https://arxiv.org/abs/2306.00978)
- **Serving the model:** [vLLM](https://github.com/vllm-project/vllm), [PagedAttention (2023)](https://arxiv.org/abs/2309.06180), [Speculative Decoding (2022)](https://arxiv.org/abs/2211.17192)

**Show at the end:** one change in your area measured against the last version, with the numbers of an AI Evaluation Engineer and twenty read examples.

## Level 5: expert (months 9–12 and on)

### Papers to read (in this order)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762)
2. [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361)
3. [Training language models to follow instructions with human feedback (2022)](https://arxiv.org/abs/2203.02155)
4. [The Llama 3 Herd of Models (2024)](https://arxiv.org/abs/2407.21783) and [OLMo (2024)](https://arxiv.org/abs/2402.00838): full open recipes.
5. [Scaling Data-Constrained Language Models (2023)](https://arxiv.org/abs/2305.16264): when there is not enough text, the usual case for Bangla.
6. [DiLoCo (2023)](https://arxiv.org/abs/2311.08105): training across computers with slow links.
7. [Concrete Problems in AI Safety (2016)](https://arxiv.org/abs/1606.06565): ways training goes wrong.

**Show at the end:** a written plan for the next version of the model: data, computing, settings, expected results and risks, reviewed by the Head of Engineering & Research and an AI Evaluation Engineer.
