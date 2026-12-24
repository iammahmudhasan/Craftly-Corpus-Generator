---
title: Research Scientist
updated: 24 December 2026
---
# Handbook

## Why this position exists
Most open research on language models is done in English, on hardware we do not have. Someone has to ask which of those results hold for Bangla, for small budgets and for computers spread across many homes, and then answer with experiments rather than opinion. You choose the questions, run small experiments that give clear answers, and write them up so the Model team can act on them.

## Who you work with
- **Reports to:** your Team Lead in Research Lab, and the leaders above them in Operations.
- **Works with:** the other researchers in Research Lab, the Model team (they use what you find), AI Evaluation Engineers and Benchmark & Evaluation Researchers (how results are measured), the Data team (what the corpus can and cannot show).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the last three Research Lab write-ups and the open-questions list.
3. Reproduce one figure from one of those write-ups on a small model.
4. Write one page: a question you think matters for us, why, and the smallest experiment that would answer it.

## A working day, step by step
1. Mark attendance on Home. Check your running experiments.
2. Write the hypothesis and the expected result before you run anything.
3. Run the smallest experiment that can prove you wrong. Change one thing at a time.
4. Repeat with more than one seed; report the spread, not only the best run.
5. Write in the lab log: question, setup, result, what it means, what you would try next.

## What you hand in every week
- Experiments run, with the log and the code commit for each.
- One short note: what we now know that we did not know a week ago.
- Every two months, a full write-up that a Model engineer can follow without asking you.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A result looks too good | Look for a bug or test leakage first. Rerun with another seed and a fresh test set. |
| The experiment needs more compute than you have | Find a smaller version of the question. If there is none, write the case and ask the Team Lead. |
| A paper's claim does not reproduce | Write down exactly what you did and share it; a careful negative result is a result. |
| Two people want the same compute | The Team Lead decides by which answer the Model team needs first. |

## Never
- Report one run as a finding.
- Tune on the test set.
- Present someone else's idea or code as yours; cite it.
- Share unpublished results outside the company without the Team Lead's approval.

## How we know the work is good
- The Model team changes something because of your write-up.
- Another researcher can rebuild your result from the log.
- Your questions are about our problems, not only about what is popular this month.

# Learning book

A research scientist needs enough mathematics to read any paper in the field, enough engineering to run their own experiments, and the habit of doubting their own results first.

## Level 1: programming and research tools (weeks 1–6)
- **Python, Git and the shell:** [Python tutorial](https://docs.python.org/3/tutorial/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **PyTorch:** [PyTorch tutorials](https://pytorch.org/tutorials/)
- **How to read a paper:** [S. Keshav, How to Read a Paper](https://www.cs.princeton.edu/courses/archive/fall10/cos597B/papers/howtoread-keshav.pdf): the three-pass method.
- **How to run training:** [Andrej Karpathy, A Recipe for Training Neural Networks](http://karpathy.github.io/2019/04/25/recipe/)

**Show at the end:** one paper read with the three-pass method, and a one-page summary: claim, evidence, what is missing.

## Level 2: the mathematics (weeks 7–18)
- **Linear algebra:** [MIT 18.06 (Gilbert Strang)](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **Calculus and optimisation:** gradients, the chain rule, SGD and Adam. [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Probability and statistics:** distributions, estimation, confidence intervals, hypothesis tests, why one run proves little. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Information theory:** entropy, cross-entropy, perplexity, KL divergence.
- **Book (free):** [Mathematics for Machine Learning](https://mml-book.github.io/)

**Show at the end:** for one of your experiments, a confidence interval for the difference between two models, worked out by hand and checked in code.

## Level 3: deep learning and language models (weeks 19–30)
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), all of it.
- **Book (free):** [Dive into Deep Learning](https://d2l.ai/)
- **Courses:** [Stanford CS224N](https://web.stanford.edu/class/cs224n/) (language and transformers), [Stanford CS336](https://stanford-cs336.github.io/) (language models from scratch).

**Show at the end:** a small GPT trained from scratch on Bangla text, with a short study of one choice (for example tokenizer size) across three settings and several seeds.

## Level 4: research (months 8–12 and on)

### Papers to read (in this order)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762)
2. [Language Models are Few-Shot Learners (GPT-3, 2020)](https://arxiv.org/abs/2005.14165)
3. [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361) and [Training Compute-Optimal Large Language Models (Chinchilla, 2022)](https://arxiv.org/abs/2203.15556)
4. [Pythia (2023)](https://arxiv.org/abs/2304.01373): a suite of models built for research on training.
5. [OLMo (2024)](https://arxiv.org/abs/2402.00838): a fully open model with its data and code.
6. [Distributed Deep Learning in Open Collaborations (2021)](https://arxiv.org/abs/2106.10207): volunteers trained a Bangla model (sahajBERT) together.
7. [Aya Model (2024)](https://arxiv.org/abs/2402.07827): instruction tuning in 101 languages.
8. [The Belebele Benchmark (2023)](https://arxiv.org/abs/2308.16884): reading comprehension in 122 language variants, Bangla included.
9. [Adding Error Bars to Evals (2024)](https://arxiv.org/abs/2411.00640): reporting results honestly.

**Show at the end:** a full research write-up on a question the Team Lead agreed: question, related work, method, results with errors, what failed, and what the Model team should do. Reviewed by two other researchers before it is shared.
