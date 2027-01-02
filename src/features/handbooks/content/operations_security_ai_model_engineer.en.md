---
title: AI Model Security Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
A model can be attacked long before anyone chats with it. Training data can be poisoned, weights can be stolen or tampered with, a model can memorise and leak private text, and machines that help with training can send bad updates. You protect the whole life of our models: the data that goes in, the training, the stored weights, and the model once it runs.

## Who you work with
- **Reports to:** the Head of Security Team.
- **Works with:** AI Red Team Engineers (attacks on behaviour), the Data team (where data comes from and how it is checked), the Machine Learning Engineers in Engineering & Research, the Peer-to-Peer Network Engineers (untrusted machines), the Platform Engineers (where weights are stored).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Map how data reaches training today: sources, checks, storage, who can change what.
3. Map where model weights and checkpoints are stored and who can read or write them.
4. Write the five most likely attacks on that path.

## A working day, step by step
1. Mark attendance on Home. Check access logs for data and weights.
2. Review changes to the data pipeline and training setup for new attack paths.
3. Test defences: plant harmless marked samples to see whether filters catch them; check that weights cannot be read without permission.
4. Measure memorisation: does the model repeat rare strings from training?
5. Write findings with severity and the fix proposed.

## What you hand in every week
- Findings on data, training and weights, with severity.
- Tests run and their results.
- Changes to access for data and weights, and why.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A data source might be poisoned | Quarantine it, trace which runs used it, tell the Machine Learning Engineers. |
| The model repeats private text from training | Report at once; find the source data and remove it; test again. |
| Weights were read by someone unexpected | Treat it as an incident; tell the Head of Security Team. |
| A machine sends training updates that look wrong | Exclude it, keep the evidence, check the others. |

## Never
- Give wide access to weights or raw training data.
- Train on data whose source is unknown.
- Copy private data while investigating; work on the smallest sample.

## How we know the work is good
- We know where every piece of training data came from.
- Weights are stored safely and every access is logged.
- Memorisation and poisoning are measured, not assumed.

# Learning book

## Level 1: foundations (weeks 1–8)
- **Python, PyTorch, Linux:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **How models are trained:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html)
- **Systems security:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)

**Show at the end:** a small model trained by you, with a list of every place in the process an attacker could interfere.

## Level 2: the mathematics (weeks 9–18)
- **Probability and statistics:** hypothesis tests, false positives, why membership tests need careful baselines. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Linear algebra and optimisation:** how gradients move a model, and how a few bad samples can move it a lot. [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- **Cryptography:** hashes, signatures and how to prove a file has not changed. [A Graduate Course in Applied Cryptography (Boneh and Shoup)](https://toc.cryptobook.us/)
- **Robust statistics:** medians, trimmed means, and why they resist bad inputs.

**Show at the end:** a test that shows whether a small model memorised planted strings, with a false-positive rate.

## Level 3: attacks on models (weeks 19–30)
- **Frameworks:** [MITRE ATLAS](https://atlas.mitre.org/), [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/)
- **Papers:** [Membership Inference Attacks against Machine Learning Models (2016)](https://arxiv.org/abs/1610.05820), [Extracting Training Data from Large Language Models (2020)](https://arxiv.org/abs/2012.07805), [Poisoning Web-Scale Training Datasets is Practical (2023)](https://arxiv.org/abs/2302.10149)

**Show at the end:** a poisoning experiment on a small model in a sandbox: how many bad samples it took, and which defence caught them.

## Level 4: expert (months 8–12 and on)
- Training with untrusted machines: [Byzantine-Tolerant Machine Learning (2017)](https://arxiv.org/abs/1703.02757)
- Hidden behaviours: [Sleeper Agents (2024)](https://arxiv.org/abs/2401.05566)
- Supply chain: signing models and data, recording where each came from.

**Show at the end:** a written security design for our model pipeline, from data to deployed weights, with tests for the main attacks. Reviewed by the Head of Security Team and the Machine Learning Engineers.
