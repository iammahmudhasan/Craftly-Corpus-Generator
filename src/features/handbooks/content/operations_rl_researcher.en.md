---
title: RL Researcher
updated: 24 December 2026
---
# Handbook

## Why this position exists
RL Engineers run training that works today. You find what should work next: better rewards, cheaper algorithms, ways to catch reward hacking earlier, and rewards that suit Bangla tasks where there is no ready checker. You prove each idea on a small model before the Model team spends compute on it.

## Who you work with
- **Reports to:** your Team Lead in Research Lab, and the leaders above them in Operations.
- **Works with:** RL Engineers in Model (they adopt what you prove), Research Scientists, Benchmark & Evaluation Researchers (independent tests), the Data team (checkable tasks and preference data), Security's AI Red Team.

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the last RL run reports from the Model team and the lab's open RL questions.
3. Reproduce a small GRPO or DPO run and its numbers.
4. Write one page: one weakness you saw in our RL runs and an experiment that would test a fix.

## A working day, step by step
1. Mark attendance on Home. Check your experiments: reward, KL, length, held-out scores.
2. Write the hypothesis before each run. Compare against a fixed, well-tuned baseline.
3. Use several seeds; RL results swing more than most.
4. Read model outputs, not only the curves. Most reward hacking is visible in the text.
5. Log question, setup, curves, held-out scores with errors, read examples and the conclusion.

## What you hand in every week
- Experiments and their results with logs.
- One note: what worked, what did not, and how sure you are.
- When an idea is proven small, a hand-over note for the RL Engineers.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A new method beats the baseline in one seed | Not a result yet. Run more seeds and tune the baseline as hard as the new method. |
| The reward model can be fooled | Write down how, add the case to the red-team list, and test the fix. |
| A task has no automatic checker | Try a learned reward with human checks on samples; measure how often it is wrong. |
| A result holds small but not when scaled | Report it plainly; that is useful to know. |

## Never
- Compare a tuned new method with an untuned baseline.
- Use held-out tests as reward or for tuning.
- Hand a method to the Model team without a small, repeatable proof.
- Hide failed experiments.

## How we know the work is good
- Ideas you hand over keep working in the Model team's larger runs.
- Reward hacking is caught in your experiments before it reaches theirs.
- Your write-ups state their uncertainty honestly.

# Learning book

RL research needs the mathematics of RL in depth, not only the recipes, because new methods come from understanding why the old ones work.

## Level 1: programming and tools (weeks 1–4)
- **Python, PyTorch, Git:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **TRL:** [TRL](https://github.com/huggingface/trl)
- **Reading papers:** [S. Keshav, How to Read a Paper](https://www.cs.princeton.edu/courses/archive/fall10/cos597B/papers/howtoread-keshav.pdf)

**Show at the end:** a DPO run on a small model with a held-out score and three seeds.

## Level 2: the mathematics (weeks 5–16)
- **Probability and statistics:** expectation, variance, importance sampling, confidence intervals. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Linear algebra and calculus:** [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Markov decision processes:** states, actions, returns, Bellman equations, value and policy iteration.
- **Policy gradients:** REINFORCE, baselines, advantage estimation, trust regions and why PPO clips.
- **Information theory:** KL divergence, entropy bonuses, the KL-regularised RL objective and its closed-form solution, which DPO builds on.
- **Book (free):** [Mathematics for Machine Learning](https://mml-book.github.io/)

**Show at the end:** derive the closed-form optimum of the KL-regularised objective and from it the DPO loss, then show in code that GAE with λ=0 and λ=1 gives the two estimators you expect.

## Level 3: reinforcement learning in depth (weeks 17–30)
- **Book (free):** [Reinforcement Learning: An Introduction (Sutton and Barto)](http://incompleteideas.net/book/the-book-2nd.html): the whole book.
- **Video course:** [David Silver's RL course](https://www.davidsilver.uk/teaching/)
- **Course:** [Berkeley CS 285, Deep Reinforcement Learning (Sergey Levine)](https://rail.eecs.berkeley.edu/deeprlcourse/): lectures on video, with homework.
- **Guide:** [OpenAI Spinning Up in Deep RL](https://spinningup.openai.com/)

**Show at the end:** PPO and one other policy-gradient method written from scratch, compared on two tasks with five seeds each and error bands.

## Level 4: research (months 8–12 and on)

### Papers to read (in this order)
1. [Trust Region Policy Optimization (2015)](https://arxiv.org/abs/1502.05477)
2. [Generalized Advantage Estimation (2015)](https://arxiv.org/abs/1506.02438) and [PPO (2017)](https://arxiv.org/abs/1707.06347)
3. [Deep RL from Human Preferences (2017)](https://arxiv.org/abs/1706.03741)
4. [InstructGPT (2022)](https://arxiv.org/abs/2203.02155) and [Constitutional AI (2022)](https://arxiv.org/abs/2212.08073)
5. [Scaling Laws for Reward Model Overoptimization (2022)](https://arxiv.org/abs/2210.10760): how far a reward model can be pushed before it breaks.
6. [Direct Preference Optimization (2023)](https://arxiv.org/abs/2305.18290)
7. [Let's Verify Step by Step (2023)](https://arxiv.org/abs/2305.20050)
8. [DeepSeekMath (2024)](https://arxiv.org/abs/2402.03300) and [DeepSeek-R1 (2025)](https://arxiv.org/abs/2501.12948)
9. [Tülu 3 (2024)](https://arxiv.org/abs/2411.15124)
10. [Concrete Problems in AI Safety (2016)](https://arxiv.org/abs/1606.06565)

**Show at the end:** a research write-up on one open RL question for our models, with a method proven on a small model across seeds, a hand-over note for the RL Engineers, and a review by two other researchers.
