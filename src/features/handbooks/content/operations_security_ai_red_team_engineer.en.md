---
title: AI Red Team Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
Before our models and AI features reach people, someone has to try hard to make them fail. That means getting them to say harmful things, leak private data, follow instructions hidden in documents, or behave badly in Bangla where safety training is weakest. You are that someone. You find the failures, measure how common they are, and help the Machine Learning Engineers fix them.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** AI Model Security Engineers, the Machine Learning Engineers (fine-tuning and learning from rewards fix what you find), the AI Engineers (assistant and agents), the AI Evaluation Engineers, the Data team (safety data).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read our model's intended use and the rules of what it must refuse.
3. Run 50 attacks from a public set against an open model and record the success rate.
4. Write 20 attacks in Bangla yourself and compare with the English ones.

## A working day, step by step
1. Mark attendance on Home. Check what models and features are due for testing.
2. Test only systems in the approved scope, on staging or test copies.
3. For each attack type, measure a success rate over many tries, not one example.
4. Write each finding with the exact input, the output, the severity and how to reproduce it.
5. Turn good attacks into a test set the AI Evaluation Engineers can rerun after every change.

## What you hand in every week
- Findings with severity and reproduction steps.
- Attack success rates by category and language.
- New cases added to the regression test set.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A model leaks personal data | Stop and report to the Head of Security Team at once; do not copy the data anywhere. |
| An attack works only in Bangla | Report it as high priority; our users write in Bangla. |
| A fix blocks the attack but makes the model refuse normal requests | Measure both; report the trade-off. |
| You find a harmful capability | Share details only with those who must fix it. |

## Never
- Test production systems or real users without written approval.
- Publish or share working attacks outside the team.
- Keep harmful outputs longer than needed to fix the problem.
- Use real people's private data in attacks.

## How we know the work is good
- Failures are found by us before release.
- Every fixed failure has a regression test.
- Bangla safety is measured and improving.

# Learning book

## Level 1: foundations (weeks 1–6)
- **Python and model APIs:** [Python tutorial](https://docs.python.org/3/tutorial/), [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)
- **How models work:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), through "Let's build GPT".
- **Attack categories:** [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/), [MITRE ATLAS](https://atlas.mitre.org/)

**Show at the end:** a script that runs an attack set against a model and reports the success rate by category.

## Level 2: the mathematics (weeks 7–14)
- **Probability and statistics:** estimating attack success rates, confidence intervals, comparing two models fairly. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Optimisation:** gradients and how they can search for adversarial inputs. [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Sampling:** temperature, why the same prompt gives different answers, how many tries a rate needs.

**Show at the end:** success rates for two models with confidence intervals, and the number of tries needed to tell them apart.

## Level 3: red teaming in practice (weeks 15–26)
- Manual and automated red teaming; attacks through documents and tool results; multi-turn attacks; attacks in Bangla and mixed script.
- **Papers:** [Red Teaming Language Models with Language Models (2022)](https://arxiv.org/abs/2202.03286), [Red Teaming Language Models to Reduce Harms (2022)](https://arxiv.org/abs/2209.07858), [Indirect Prompt Injection (2023)](https://arxiv.org/abs/2302.12173)

**Show at the end:** a red-team report on one of our models or features, with findings, rates, and a regression set.

## Level 4: expert (months 7–12 and on)

### Papers to read (in this order)
1. [Universal and Transferable Adversarial Attacks on Aligned Language Models (2023)](https://arxiv.org/abs/2307.15043)
2. [HarmBench (2024)](https://arxiv.org/abs/2402.04249)
3. [Extracting Training Data from Large Language Models (2020)](https://arxiv.org/abs/2012.07805)
4. [Sleeper Agents (2024)](https://arxiv.org/abs/2401.05566): hidden behaviours that survive safety training.
5. [Constitutional AI (2022)](https://arxiv.org/abs/2212.08073): one way models are trained to resist.

**Show at the end:** an automated red-teaming pipeline for our models that runs after every training change, with Bangla coverage, reviewed by the Head of Security Team and the Machine Learning Engineers.
