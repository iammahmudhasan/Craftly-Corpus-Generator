---
title: LLM Application Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
A model alone is not a product. People need it inside an app that finds the right documents, gives answers that can be checked against a source, handles Bangla well, and admits when it does not know. You build those applications: retrieval, prompts, structured output, evaluation and the parts that connect the model to our users.

## Who you work with
- **Reports to:** your Team Lead in AI Engineering, and the leaders above them in Operations.
- **Works with:** AI Agent Engineers, Inference & Serving Engineers (how the model is served), Frontend and Backend Engineers, AI Evaluation Engineers (tests), Security (what data the app may see).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the answer-quality rules in our corpus prompt: quoting sources, refusing when the source does not answer.
3. Build a small question-answering app over 50 Bangla documents.
4. Write 30 test questions with answers and measure your app.

## A working day, step by step
1. Mark attendance on Home. Check test results and user reports.
2. When answers are wrong, find whether retrieval or generation failed before changing anything.
3. Change one thing at a time: chunking, the embedding model, the prompt, or the model.
4. Measure on a fixed test set and read failures; keep Bangla and English results separate.
5. Log the change, the scores and the examples.

## What you hand in every week
- Changes with before-and-after scores on the test set.
- The most common failure types and what you did about them.
- Reports from users that you closed.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| The app answers confidently without a source | It must quote the source or say it does not know; test that it does. |
| Bangla search works worse than English | Check tokenisation and the embedding model on Bangla; test Bangla separately. |
| The right document is found but the answer is wrong | Look at how the context is ordered and how long it is. |
| A prompt change helps one case and breaks others | Always run the full test set before keeping a change. |

## Never
- Send private chats or personal data to an outside model.
- Ship a change without running the test set.
- Make up a source or a quote in any answer.

## How we know the work is good
- Answers can be checked against a source, and the app says "I don't know" when it should.
- Bangla quality is measured and improving.
- Users come back because the answers are useful.

# Learning book

## Level 1: programming and APIs (weeks 1–6)
- **Python and TypeScript:** [Python tutorial](https://docs.python.org/3/tutorial/), [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- **APIs and JSON:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Shell and Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**Show at the end:** a script that calls a model API and returns JSON that passes a schema check, with retries on failure.

## Level 2: models, text and retrieval (weeks 7–16)
- **Language models:** [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1), [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html)
- **Natural language processing:** [Stanford CS224N](https://web.stanford.edu/class/cs224n/)
- **The mathematics:** vectors and dot products, cosine similarity, nearest-neighbour search, precision and recall, and why approximate search trades accuracy for speed. [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)

**Show at the end:** a retrieval system over Bangla documents, with recall at 5 measured on 50 questions, before and after one improvement.

## Level 3: quality and evaluation (weeks 17–26)
- **Testing:** fixed test sets, judge models and their biases, human checks of samples.
- **Statistics:** [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/): comparing two versions with confidence intervals.
- **Safety:** [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/)

**Show at the end:** a test suite for your app with retrieval and answer scores, a judge model checked against people, and a report of what to fix next.

## Level 4: expert (months 7–12 and on)

### Papers to read (in this order)
1. [Sentence-BERT (2019)](https://arxiv.org/abs/1908.10084): embeddings for sentences.
2. [Dense Passage Retrieval (2020)](https://arxiv.org/abs/2004.04906)
3. [Retrieval-Augmented Generation (2020)](https://arxiv.org/abs/2005.11401)
4. [Lost in the Middle (2023)](https://arxiv.org/abs/2307.03172): how models use long contexts.
5. [RAGAS (2023)](https://arxiv.org/abs/2309.15217): evaluating retrieval-augmented answers.
6. [Judging LLM-as-a-Judge (2023)](https://arxiv.org/abs/2306.05685)

**Show at the end:** a Bangla question-answering app for a real use in our work, with source quotes in every answer, a test suite, measured quality, and a review by the Team Lead and an AI Evaluation Engineer.
