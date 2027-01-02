---
title: Applied AI Researcher
updated: 2 January 2027
---
# Handbook

## Why this position exists
The Machine Learning Engineers train our models. You ask the question before that: what works for our people, in Bangla, on the machines we have? You try ideas quickly, measure them honestly, and hand over what works in a form others can run.

## The areas of this position
Everybody in this position holds one of these areas. Your chief or head says which one is yours, and the box at the top of this handbook shows it.

### Bangla language
You measure how the model splits and understands Bangla: conjunct letters, sadhu and cholito, Banglish, regional words. You bring down how many more tokens Bangla needs than English for the same sentence.

**Every week:** One measured comparison: before and now.

### Reasoning and calculation
You find ways to teach the model to think step by step and to check its sums with calc and Python.

**Every week:** How many questions each method got right, and where it went wrong.

### Truthfulness
The model should answer from its sources and say "I do not know" when it does not. You find out why made-up answers appear.

**Every week:** The rate of made-up answers and 20 examples.

### Long text and memory
Joining two far-apart parts of a long document, and coming back days later and working on from what was said before.

**Every week:** Up to what length of text the model stays right.

### Training on small machines
You find ways to run training on many small computers, such as Mac minis and Craftly Cloud.

**Every week:** How much training one hour gave, and how much quality was lost.

## What AI does, what you decide
AI reads papers, writes code and runs experiments. Which question gets the time is decided by a person.

## Who you work with
- **Reports to:** the Head of Engineering & Research.
- **Works with:** the Machine Learning Engineers (who use what works at full size), the AI Evaluation Engineers, the Peer-to-Peer Network Engineers, the Data team in Operations (the data an idea needs).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the last three results of the Applied AI Researchers and repeat one number yourself.
3. Write down the three questions whose answers would change what we do.
4. Choose one measurement and find out how much it changes from run to run.

## A working day, step by step
1. Mark attendance on Home. Look at what ran overnight and at the mistakes, not only at the score.
2. Change one thing at a time.
3. Write the question and the expected result before you start an experiment.
4. Save code, settings, data version and result together.

## What you hand in every week
- The question, the answer, and how sure you are.
- What did not work, so that nobody repeats it.
- What should be built, and what should be left alone.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| The result is surprisingly good | Look for leakage between training and test data first. |
| Two runs differ | Report both, with the spread. One run is no result. |
| Bangla is much weaker than English | Read fifty outputs yourself before you ask for more data. |
| There is no computing time left | Ask whether a smaller model can answer the question. |

## Never
- Train on a test set, or on sealed cases.
- Show only the best run.
- Give data of members or unreleased data to an outside service.

## How we know the work is good
- Others get your result again.
- A question ends in a decision.
- Something you tried is in daily use.

# Learning book

## Level 1: Tools and mathematics (weeks 1–8)
- [Python tutorial](https://docs.python.org/3/tutorial/) and [PyTorch tutorials](https://pytorch.org/tutorials/)
- [MIT 18.06 Linear Algebra](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- [MIT 18.05 Introduction to Probability and Statistics](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- [S. Keshav, How to Read a Paper](https://www.cs.princeton.edu/courses/archive/fall10/cos597B/papers/howtoread-keshav.pdf)

**Show at the end:** one figure from a paper made again by you, and what was different.

## Level 2: How language models work (weeks 9–18)
- [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html)
- [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762)
- [Stanford CS224N](https://web.stanford.edu/class/cs224n/)
- [Andrej Karpathy, A Recipe for Training Neural Networks](http://karpathy.github.io/2019/04/25/recipe/)

**Show at the end:** a small language model that you trained, with its loss curve explained.

## Level 3: Measuring honestly (weeks 19–28)
- [Adding Error Bars to Evals (2024)](https://arxiv.org/abs/2411.00640)
- [The Belebele Benchmark (2023)](https://arxiv.org/abs/2308.16884)
- [Aya Model (2024)](https://arxiv.org/abs/2402.07827)
- Calculate the confidence interval of a score on 200 questions, and say what it does not allow you to claim.

**Show at the end:** a comparison of two models in Bangla, with error bars and examples of mistakes.

## Level 4: From result to use (months 8–12 and on)
- [Stanford CS336](https://stanford-cs336.github.io/)
- Smaller and faster models, and what they lose.
- Writing so that an engineer can build it.

**Show at the end:** one of your results in use, and its measurement a month later.
