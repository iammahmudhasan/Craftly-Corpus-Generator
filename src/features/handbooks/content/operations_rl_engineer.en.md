---
title: RL Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
Supervised fine-tuning teaches a model to copy good answers. Reinforcement learning teaches it to prefer better answers and to get checkable things right, such as sums, code that passes tests, and answers that match a source. You run that training on top of the fine-tuned model, and you guard against the model learning to cheat the reward.

## Who you work with
- **Reports to:** your Team Lead in Model, and above them COO (1).
- **Works with:** Supervised Fine-Tuning Engineers (your starting model), RL Researchers in Research Lab (new methods, proven small first), AI Evaluation Engineers (independent tests the reward never sees), the Data team (preference pairs and checkable tasks), Security's AI Red Team (they try to break the trained model).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the last RL run report: the starting model, the reward, the algorithm, the curves and what went wrong.
3. Run preference training (DPO) on a small model with a small preference set and reproduce the reported numbers.
4. Read 50 outputs of the current best model next to the fine-tuned model it started from.

## A working day, step by step
1. Mark attendance on Home. Look at the running jobs: reward, KL from the starting model, answer length, test scores.
2. Read samples from the latest checkpoint every day. Rewards can rise while answers get worse.
3. Work on one change at a time: the reward, the data, the algorithm or a setting. Write the hypothesis first.
4. Check every candidate model on tests the reward never used.
5. Write the result in the run log: change, curves, test scores ± error, read examples, and any sign of reward hacking.

## What you hand in every week
- Runs and their results, with the curves.
- The best model, its recipe, and how it compares with the fine-tuned starting model.
- Reward-hacking cases found and how the reward was fixed.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| Reward rises, test scores fall | Stop. Read outputs; the model is gaming the reward. Fix the reward before going on. |
| Answers get longer and longer | Check whether the reward favours length; add a length control or penalty. |
| KL from the starting model grows fast | Lower the learning rate or raise the KL weight; the model is drifting away. |
| The model refuses much more after training | Check the preference data for too many refusals; re-balance. |
| A checker used as reward has a bug | Fix it, then re-run; results from the buggy reward do not count. |

## Never
- Use a test set as a reward.
- Ship a model whose outputs you did not read.
- Change the reward and the algorithm in the same run.
- Train on preference data from people who were not told how it would be used.

## How we know the work is good
- The trained model beats its starting model on independent tests, beyond the error.
- Reward hacking is caught in the run, not after release.
- Every run can be rebuilt from its log.

# Learning book

RL for language models joins classic reinforcement learning with large-model training. The mathematics is heavier on probability and optimisation than for fine-tuning.

## Level 1: programming and tools (weeks 1–4)
- **Python, Git and the shell:** [Python tutorial](https://docs.python.org/3/tutorial/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **PyTorch:** tensors, autograd, training loops. [PyTorch tutorials](https://pytorch.org/tutorials/)
- **Hugging Face Transformers and TRL:** [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1), [TRL](https://github.com/huggingface/trl)

**Show at the end:** a script that samples several answers per prompt from a small model and scores each with a simple checker (for example, is the final number correct).

## Level 2: the mathematics (weeks 5–14)
- **Probability:** random variables, expectation, variance, conditional probability, sampling. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/), [Seeing Theory](https://seeing-theory.brown.edu/)
- **Calculus and optimisation:** gradients, the chain rule, stochastic gradient descent, Adam. [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Linear algebra:** enough for neural networks. [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **Information theory:** entropy, KL divergence; why training is kept close to the starting model with a KL term.
- **The policy gradient:** derive the REINFORCE estimator (the log-derivative trick), and why a baseline lowers its variance without biasing it.
- **The Bradley–Terry model:** how a preference between two answers turns into a probability, and how DPO's loss follows from it.
- **Book (free):** [Mathematics for Machine Learning](https://mml-book.github.io/): chapters 5–7.

**Show at the end:** derive the policy gradient and the DPO loss by hand on paper, then implement REINFORCE with a baseline on a toy problem and show the variance drop.

## Level 3: reinforcement learning (weeks 15–24)
- **Book (free):** [Reinforcement Learning: An Introduction (Sutton and Barto, 2nd edition)](http://incompleteideas.net/book/the-book-2nd.html): chapters 1–6 and 13.
- **Video course:** [David Silver's RL course (UCL and DeepMind)](https://www.davidsilver.uk/teaching/): all ten lectures.
- **Guide:** [OpenAI Spinning Up in Deep RL](https://spinningup.openai.com/): key concepts, policy optimisation, and the PPO page.
- **Course:** [Hugging Face Deep RL Course](https://huggingface.co/learn/deep-rl-course/unit0/introduction): hands-on, with code.
- **Transformers:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), through "Let's build GPT".

**Show at the end:** PPO implemented from scratch on a small control task, with learning curves and a note on each hyperparameter you had to tune.

## Level 4: RL for language models (weeks 25–36)
- Preference training: DPO and its variants with TRL; building preference pairs from our corpus.
- RL with verifiable rewards: maths with checked final answers, code that runs tests, answers that must match a quoted source.
- Reward models: training one, measuring its accuracy, and why it can be fooled.
- **Course:** [Stanford CS336](https://stanford-cs336.github.io/): the lectures and assignment on alignment and RL.

**Show at the end:** a small model trained with GRPO on Bangla maths word problems with a checked final answer, compared with the fine-tuned starting model on a held-out set, with errors and read examples.

## Level 5: expert (months 9–12 and on)

### Papers to read (in this order)
1. [Deep Reinforcement Learning from Human Preferences (2017)](https://arxiv.org/abs/1706.03741): learning a reward from comparisons.
2. [Proximal Policy Optimization Algorithms (2017)](https://arxiv.org/abs/1707.06347) and [Generalized Advantage Estimation (2015)](https://arxiv.org/abs/1506.02438).
3. [Training language models to follow instructions with human feedback (InstructGPT, 2022)](https://arxiv.org/abs/2203.02155): RLHF end to end.
4. [Constitutional AI (2022)](https://arxiv.org/abs/2212.08073): feedback from written principles instead of only people.
5. [Direct Preference Optimization (2023)](https://arxiv.org/abs/2305.18290): preferences without a separate reward model.
6. [Let's Verify Step by Step (2023)](https://arxiv.org/abs/2305.20050): rewarding each step of reasoning.
7. [DeepSeekMath (2024)](https://arxiv.org/abs/2402.03300): GRPO.
8. [DeepSeek-R1 (2025)](https://arxiv.org/abs/2501.12948): reasoning learned from verifiable rewards.
9. [Tülu 3 (2024)](https://arxiv.org/abs/2411.15124): an open post-training recipe with RL on verifiable rewards.
10. [Concrete Problems in AI Safety (2016)](https://arxiv.org/abs/1606.06565): reward hacking and other ways training goes wrong.

**Show at the end:** a written plan for the next RL stage of our model: the rewards, how each can be gamed and how you will detect it, the data, the compute, and the independent tests. Reviewed by the Team Lead and an RL Researcher.
