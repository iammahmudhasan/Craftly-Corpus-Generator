---
title: Benchmark & Evaluation Researcher
updated: 24 December 2026
---
# Handbook

## Why this position exists
Few good tests exist for Bangla, and many English tests translated into Bangla measure translation quality more than understanding. Every decision the Model team makes depends on a number from some test. If the test is weak, leaked into training or noisy, the decision is a guess. You design new tests for what our users need, study how much existing tests can be trusted, and set the rules for how results are reported.

## Who you work with
- **Reports to:** your Team Lead in Research Lab, and the leaders above them in Operations.
- **Works with:** AI Evaluation Engineers in Data (they run tests every day), Subject Matter Experts and Bangla Language Data Specialists (who write and check questions), the Model team and other researchers (who rely on your numbers).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read our evaluation suite: what each test measures, where it came from and how it is scored.
3. Run one test on two models and work out whether the difference is larger than the noise.
4. Read 50 questions from one test yourself and note how many are wrong, ambiguous or badly translated.

## A working day, step by step
1. Mark attendance on Home. Check the evaluation runs for strange results.
2. For every test, ask three questions: does it measure what we care about, could it be in the training data, and how big is its noise?
3. When you design a test, write questions with experts, have a second person check each one, and keep a sealed part that nobody trains on.
4. When a judge model scores answers, measure how often it agrees with people, on our own data.
5. Write in the log: the test, the models, the scores with errors, and anything doubtful you found.

## What you hand in every week
- Results of test studies, with errors.
- Problems found in tests (wrong answers, leakage, bias) and how they were fixed.
- Progress on any new test.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A model jumps on one test only | Check for contamination; compare with a fresh or sealed set. |
| Translated questions read unnaturally | Have a Bangla specialist rewrite them; do not mix translated and native questions in one score. |
| A judge model favours long answers | Measure the bias against human ratings; control for length or change the judge. |
| Two models differ within the error | Report them as tied. |

## Never
- Publish a score without its error and the number of questions.
- Put sealed test questions anywhere a model could train on them.
- Use a test you have not read a sample of.
- Change a test silently; a changed test gets a new version name.

## How we know the work is good
- The Model team trusts our tests because their errors and limits are written down.
- Our Bangla tests measure what Bangla users ask for, not only translated English tasks.
- Leakage and broken questions are found by us before anyone else finds them.

# Learning book

Evaluation research is mostly statistics and careful reading, joined with enough knowledge of language models to know how they cheat on tests.

## Level 1: programming and tools (weeks 1–4)
- **Python, pandas, Git:** [Python tutorial](https://docs.python.org/3/tutorial/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **Running tests:** [EleutherAI lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness)
- **Reading papers:** [S. Keshav, How to Read a Paper](https://www.cs.princeton.edu/courses/archive/fall10/cos597B/papers/howtoread-keshav.pdf)

**Show at the end:** two open models run on a Bangla test with the harness, and 50 of its questions read and marked by you.

## Level 2: the mathematics (weeks 5–16)
- **Probability and statistics:** sampling, standard error, confidence intervals, paired comparisons, the bootstrap, multiple comparisons. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/), [Seeing Theory](https://seeing-theory.brown.edu/)
- **Agreement between raters:** Cohen's kappa and why plain agreement misleads.
- **Item response theory:** question difficulty and discrimination; picking a small set of questions that still ranks models well.
- **Linear algebra basics:** [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)

**Show at the end:** for two models, a paired bootstrap interval of the score difference, and the number of questions a test would need to separate them reliably.

## Level 3: language models and tests (weeks 17–28)
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), through "Let's build GPT".
- **Courses:** [Stanford CS224N](https://web.stanford.edu/class/cs224n/), [Stanford CS336](https://stanford-cs336.github.io/) (the lectures on evaluation and data).
- **Practice:** how scoring choices change results (exact match, log-likelihood of options, a judge model); how prompts and few-shot examples move scores.

**Show at the end:** a small new Bangla test (at least 200 questions), written with experts, checked by a second person, with a sealed part, and an agreement study of a judge model against people.

## Level 4: research (months 7–12 and on)

### Papers to read (in this order)
1. [Measuring Massive Multitask Language Understanding, MMLU (2020)](https://arxiv.org/abs/2009.03300)
2. [Holistic Evaluation of Language Models, HELM (2022)](https://arxiv.org/abs/2211.09110)
3. [Evaluating Large Language Models Trained on Code, HumanEval (2021)](https://arxiv.org/abs/2107.03374)
4. [Judging LLM-as-a-Judge (2023)](https://arxiv.org/abs/2306.05685): judge models and their biases.
5. [The Belebele Benchmark (2023)](https://arxiv.org/abs/2308.16884) and [Global MMLU (2024)](https://arxiv.org/abs/2412.03304): tests across languages, and what translation does to them.
6. [Proving Test Set Contamination in Black Box Language Models (2023)](https://arxiv.org/abs/2310.17623)
7. [tinyBenchmarks (2024)](https://arxiv.org/abs/2402.14992): accurate scores from far fewer questions.
8. [Adding Error Bars to Evals (2024)](https://arxiv.org/abs/2411.00640)

**Show at the end:** a write-up on the trustworthiness of our evaluation suite: for each test, what it measures, its noise, its leakage risk and its known faults, with the rules for reporting results. Reviewed by an AI Evaluation Engineer and two other researchers.
