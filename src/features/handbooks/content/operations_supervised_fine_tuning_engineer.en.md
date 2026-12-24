---
title: Supervised Fine-Tuning Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
A base model can continue text but cannot yet follow an instruction, use a tool or say "I don't know". Supervised fine-tuning teaches it that, with the cases the Data team writes. You turn our corpus into a model that answers the way the cases show.

## Who you work with
- **Reports to:** your Team Lead in Model, and above them COO (1).
- **Works with:** Data Engineers (training sets with their policy and hash), Bangla Language Data Specialists and Data Quality Reviewers (the cases themselves), AI Evaluation Engineers (they measure every fine-tuned model), Pre-training Engineers (the base model), RL Engineers (they start from your model).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read 200 cases from the corpus across all six behaviours. You must know what the model is being taught.
3. Read the last fine-tuning report: base checkpoint, training set version, settings, scores.
4. Reproduce the last fine-tuning run on a small base model and get the same scores within the stated error.

## A working day, step by step
1. Mark attendance on Home. Check running jobs and the evaluation log.
2. Pick the next question to answer, for example "does adding refusal cases lower wrong answers without making the model refuse too often?"
3. Run it as a controlled experiment: one change, the same base, the same test set.
4. Read 30 outputs yourself before you trust any score.
5. Write the result in the run log: training set hash, settings, scores ± error, what you saw in the outputs.
6. Send the Data team concrete requests: which kind of case is missing or harmful.

## What you hand in every week
- Experiments run, each with its question, the result and the decision.
- The best model so far, with its exact recipe.
- Data requests and data problems found.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A score rises a lot after one change | Check for test leakage first, then read outputs. |
| The model gets worse at general things after fine-tuning | Lower the learning rate or epochs, mix in general data, and re-test. |
| The model copies a pattern from many cases (same opening, same length) | Tell the Data team; that pattern is in the corpus. |
| The training loss goes to almost zero | It is memorising. Stop earlier and check the test score. |

## Never
- Train on cases that failed review or carry a gate flag.
- Train on the sealed test set.
- Publish a model to anyone outside Model and evaluation without the Team Lead's approval.
- Report a score without its training set version and base checkpoint.

## How we know the work is good
- Each new model beats the last on the agreed tests, beyond the error.
- Every model can be rebuilt from its recipe.
- Your data requests lead to cases that measurably help.

# Learning book

Fine-tuning needs the same deep-learning base as pre-training, less distributed systems, and much more care with data, evaluation and the behaviour of a chat model.

## Level 1: programming and tools (weeks 1–4)
- **Python, Git and the shell:** [Python tutorial](https://docs.python.org/3/tutorial/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **PyTorch:** tensors, autograd, training loops, saving and loading. [PyTorch tutorials](https://pytorch.org/tutorials/)
- **Hugging Face libraries:** Transformers, Datasets, tokenizers. [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)

**Show at the end:** load an open small model, run it on 20 Bangla prompts and save the outputs, all in one script.

## Level 2: the mathematics (weeks 5–12)
- **Linear algebra:** vectors, matrices, rank, singular value decomposition; why a low-rank update (LoRA) can change a large matrix cheaply. [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab), [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- **Calculus and optimisation:** the chain rule, gradients, Adam, learning-rate schedules. [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Probability and information:** likelihood, cross-entropy, KL divergence; why SFT is maximum likelihood on the answer tokens only. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/), [Mathematics for Machine Learning](https://mml-book.github.io/)
- **Statistics for comparing models:** standard error, paired comparison, bootstrap. Read [Adding Error Bars to Evals (2024)](https://arxiv.org/abs/2411.00640).

**Show at the end:** write the SFT loss with masking of the prompt tokens by hand, implement it, and show on a tiny example that the prompt tokens get no gradient.

## Level 3: transformers and fine-tuning (weeks 13–22)
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html): through "Let's build GPT".
- **Course:** [Stanford CS336: Language Modeling from Scratch](https://stanford-cs336.github.io/): the lectures on alignment and data.
- **Code:** [Hugging Face TRL](https://github.com/huggingface/trl): `SFTTrainer`, chat templates, packing.
- **Code:** [nanochat (Karpathy)](https://github.com/karpathy/nanochat): read its fine-tuning stage end to end.
- Chat templates, special tokens, multi-turn data, tool-call formats; how our corpus format maps onto them.
- Full fine-tuning versus LoRA and QLoRA: memory, speed, quality.

**Show at the end:** fine-tune a small open model on a training set from our corpus with LoRA, and compare it with the base model on our Bangla test set, with errors and 20 read examples.

## Level 4: expert (months 6–9 and on)

### Papers to read (in this order)
1. [Finetuned Language Models Are Zero-Shot Learners (FLAN, 2021)](https://arxiv.org/abs/2109.01652): instruction tuning across many tasks.
2. [Training language models to follow instructions with human feedback (InstructGPT, 2022)](https://arxiv.org/abs/2203.02155): the SFT stage and what comes after it.
3. [LIMA: Less Is More for Alignment (2023)](https://arxiv.org/abs/2305.11206): a thousand careful examples.
4. [Self-Instruct (2022)](https://arxiv.org/abs/2212.10560): models writing their own training examples, and the risks.
5. [LoRA (2021)](https://arxiv.org/abs/2106.09685) and [QLoRA (2023)](https://arxiv.org/abs/2305.14314): fine-tuning with little memory.
6. [Toolformer (2023)](https://arxiv.org/abs/2302.04761): teaching a model to use tools.
7. [Textbooks Are All You Need (2023)](https://arxiv.org/abs/2306.11644): data quality over size.
8. [Aya Dataset (2024)](https://arxiv.org/abs/2402.06619): multilingual instruction data, Bangla among it.
9. [Tülu 3: Pushing Frontiers in Open Language Model Post-Training (2024)](https://arxiv.org/abs/2411.15124): a full open recipe from SFT to preference training.
10. [Direct Preference Optimization (2023)](https://arxiv.org/abs/2305.18290): the usual step after SFT, which you hand to the RL Engineers.

**Show at the end:** a full ablation report: the same base model fine-tuned on three versions of a training set (for example with and without refusal cases), each with scores, errors and read examples, and a recommendation the Data team can act on.
