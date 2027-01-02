---
title: AI Evaluation Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
Without a test, nobody can say whether a new version of Craftly Alphabet is better or only different. You build the tests, run them, and report what the model can and cannot do, with numbers someone can trust.

## The areas of this position
Everybody in this position holds one of these areas. Your chief or head says which one is yours, and the box at the top of this handbook shows it.

### Bangla tests
You build and run tests of the model with questions about the Bangla language, Bangladesh and daily life.

**Every week:** The Bangla score of every version and its three biggest weaknesses.

### Reasoning, maths and code tests
You write questions of calculation and code, and run the code to see whether it really works.

**Every week:** How many mistakes in which kind of question.

### Tool and source tests
Whether the model calls the right tool, whether a quote is really on the page, and whether it stops when it should.

**Every week:** The rates of wrong tools, wrong quotes and wrong "I do not know".

### Last test before a release
You say whether a new model is really better than the old one, and catch test questions that got into the training.

**Every week:** It may go out or it may not, with the proof.

## What AI does, what you decide
AI measures thousands of answers. Whether the measurement is right is checked by a person.

## Who you work with
- **Reports to:** the Head of Engineering & Research, and above them the Chief Technology Officer.
- **Works with:** the Machine Learning Engineers (they train, you measure), the Applied AI Researchers (new kinds of tests), the Bangla Language Data Specialists and Data Quality Reviewers in Operations (expert questions, and where the data is weak), the Quality & Release Engineers (the release of a model).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the evaluation notes of the last three model versions.
3. Run the current test set against the current model on your own and get the same scores as the last report, within the stated error.
4. Read 100 cases from the corpus so you know what the model was taught.

## A working day, step by step
1. Mark attendance on Home. Check whether a new model version or a new dataset arrived.
2. Run the standard tests on every new version. Never change a test and a model in the same run.
3. Compare with the previous version: the score, its standard error, and the cases that changed from right to wrong.
4. Read the failures yourself. A number without twenty read examples is not a finding.
5. Write the result in the evaluation log: version, test, score ± error, the three most important failures.
6. Turn repeated failures into data requests for the Data team.

## What you hand in every week
- Scores of every version tested, with standard errors.
- The three biggest weaknesses, each with examples.
- Data requests: which kind of case would fix each weakness.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A score jumps a lot | Suspect a leak first: check whether test questions are in the training data. |
| Two versions differ by less than the error | Report "no measurable difference". |
| A test question is wrong | Fix it, write it in the test's change log, and re-run the old versions. |
| Somebody asks for a better number before a launch | Report the true number. Tell the Head of Engineering & Research. |

## Never
- Train on the sealed test questions, or show them to the Machine Learning Engineers.
- Report a score without its error and its sample size.
- Use a model to judge answers without checking a sample of its judgements by hand.

## How we know the work is good
- Every version has a report within two working days.
- Scores can be reproduced by somebody else from the log.
- Weaknesses you report turn into data that later raises the score.

# Learning book

This position needs real programming and real statistics. The math below goes from school level to what evaluation papers use. Do it in order; skipping the math makes later steps feel like magic.

## Level 1: programming and data (weeks 1–4)
- **Python:** variables, functions, lists, dictionaries, files, JSON, classes. [Python tutorial (official)](https://docs.python.org/3/tutorial/), [Kaggle Learn: Python](https://www.kaggle.com/learn/python)
- **Video course:** [MIT 6.0001 Introduction to Computer Science and Programming in Python](https://ocw.mit.edu/courses/6-0001-introduction-to-computer-science-and-programming-in-python-fall-2016/)
- **Data:** pandas, reading CSV and JSON Lines, grouping and counting. [Kaggle Learn: Pandas](https://www.kaggle.com/learn/pandas)
- **Tools:** the shell, Git, virtual environments. [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git book](https://git-scm.com/book/en/v2)

**Show at the end:** a script that reads our cases, counts them by behaviour and subject, and prints a table.

## Level 2: the mathematics (weeks 5–12)

### 2a. Probability
- Events, sample space, conditional probability, Bayes' rule.
- Random variables, expectation, variance; Bernoulli, binomial, normal distributions.
- The law of large numbers and the central limit theorem: why an average of many right/wrong answers behaves like a normal variable.
- **Course:** [MIT 18.05 Introduction to Probability and Statistics](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Visual:** [Seeing Theory (Brown University)](https://seeing-theory.brown.edu/)
- **Video:** [StatQuest](https://www.youtube.com/@statquest)

### 2b. Statistics for evaluation
- Standard error of a mean; a 95% interval as mean ± 1.96 × standard error.
- Comparing two models on the same questions: paired differences, why pairing shrinks the error.
- Clustered questions (many questions from one document) and clustered standard errors.
- How many questions a test needs to see a difference of a given size (power).
- Bootstrap: estimating error by resampling.
- **Course:** same MIT 18.05 (units on statistics), [Khan Academy: Statistics and probability](https://www.khanacademy.org/math/statistics-probability)

### 2c. Linear algebra and calculus, enough for machine learning
- Vectors, dot product, matrices, matrix multiplication; why embeddings are vectors and similarity is a dot product.
- Derivatives, the chain rule, gradients; what "training lowers the loss" means.
- Log probabilities, cross-entropy and perplexity.
- **Video:** [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **Video:** [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Video:** [3Blue1Brown, Neural Networks](https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi)
- **Book (free):** [Mathematics for Machine Learning (Deisenroth, Faisal, Ong)](https://mml-book.github.io/): chapters 2, 5 and 6.
- **Course, deeper:** [MIT 18.06 Linear Algebra (Gilbert Strang)](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)

**Show at the end:** take two model runs on the same 500 questions and write a one-page result: both scores with 95% intervals, the paired difference with its interval, and whether the difference is real.

## Level 3: language models and evaluation tools (weeks 13–18)
- How a transformer produces text; sampling, temperature, why the same question gives different answers.
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html): at least "Let's build GPT".
- **Course:** [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)
- **Course, deeper:** [Stanford CS224N: Natural Language Processing with Deep Learning](https://web.stanford.edu/class/cs224n/)
- **Tools:** [EleutherAI lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness), [Inspect (UK AI Security Institute)](https://inspect.aisi.org.uk/)
- Exact match, F1, pass@k, and model-graded scoring; when each is right.

**Show at the end:** our Bangla test set running in one of these tools, with a report a teammate can re-run with one command.

## Level 4: expert (months 5–6 and on)

### Papers to read (in this order)
1. [Adding Error Bars to Evals (Miller, 2024)](https://arxiv.org/abs/2411.00640): the statistics of evaluation. Read all of it.
2. [Holistic Evaluation of Language Models (HELM, 2022)](https://arxiv.org/abs/2211.09110): measuring many things, not one number.
3. [Measuring Massive Multitask Language Understanding (MMLU, 2020)](https://arxiv.org/abs/2009.03300) and [Global MMLU (2024)](https://arxiv.org/abs/2412.03304): how a famous test was built, and how it was redone for many languages, Bangla among them.
4. [Training Verifiers to Solve Math Word Problems (GSM8K, 2021)](https://arxiv.org/abs/2110.14168): a test with checkable answers.
5. [Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena (2023)](https://arxiv.org/abs/2306.05685) and [Large Language Models are not Fair Evaluators (2023)](https://arxiv.org/abs/2305.17926): when a model may grade a model, and its biases.
6. [Chatbot Arena (2024)](https://arxiv.org/abs/2403.04132): ranking models by people's choices.
7. [Proving Test Set Contamination in Black Box Language Models (2023)](https://arxiv.org/abs/2310.17623): finding leaked test data.
8. [Beyond the Imitation Game (BIG-bench, 2022)](https://arxiv.org/abs/2206.04615): many small tests written by many people.

**Show at the end:** a new Bangla test of at least 300 questions for a weakness you found, with a short paper-style write-up: why it is needed, how it was built, scores of our model and one open model, with errors.
