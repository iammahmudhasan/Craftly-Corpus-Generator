---
title: Inference & Serving Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
A model nobody can reach is worth nothing, and a model that answers in ten seconds or costs too much per answer will not be used. You make our models answer fast, reliably and cheaply, on our own servers and on the computers contributors lend to Craftly Cloud.

## Who you work with
- **Reports to:** your Team Lead in Model, and above them COO (1).
- **Works with:** Distributed Systems Engineers (Craftly Cloud's network of contributor computers), DevOps & Infrastructure Engineers (servers and deploys), Model Optimization Engineers (smaller, quantised models), LLM Application and AI Agent Engineers (they call the API), Security (who may call what).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read how the API pilot serves requests today: from the request to the answer, every hop.
3. Serve a small open model on one machine with an inference engine and measure it: time to first token, tokens per second, memory.
4. Read the last month's incidents for the API.

## A working day, step by step
1. Mark attendance on Home. Look at the serving dashboard: error rate, latency (median and the slow 1%), load, cost.
2. Anything red is handled before new work.
3. Work on one improvement at a time: batching, caching, a new engine version, a quantised model. Measure before and after on the same load.
4. Check that the answers did not change in quality: run the agreed quality test on every change.
5. Write the result in the serving log: change, numbers before and after, how to roll back.

## What you hand in every week
- Requests served, error rate, latency and cost per thousand tokens.
- Incidents and their causes.
- Improvements made, with before and after numbers.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| Error rate jumps | Roll back the last change first, investigate after. |
| Latency grows with load | Look at batching, queue length and memory before adding machines. |
| A contributor computer returns wrong or slow answers | Take it out of rotation, record why, tell the Distributed Systems Engineers. |
| A faster setting changes the answers | It does not ship until the quality test passes. |
| Someone asks to log prompts "for debugging" | Prompts may hold private data. Follow the written data rules; ask Security. |

## Never
- Deploy without a way to roll back.
- Store users' prompts or answers beyond what the written rules allow.
- Ship a speed-up that lowers answer quality without the Team Lead's written approval.
- Expose a model or an endpoint without authentication.

## How we know the work is good
- The API meets its agreed latency and error targets.
- Cost per thousand tokens falls over time.
- Incidents are rare, short and do not repeat.

# Learning book

Serving sits between machine learning and systems engineering. You need to understand what a transformer computes at each step, how GPUs and memory limit it, and how to build a reliable network service.

## Level 1: programming, systems and networks (weeks 1–6)
- **Python and one compiled language** (C++, Rust or Go). [Python tutorial](https://docs.python.org/3/tutorial/)
- **Shell, Git, Linux, processes, containers:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git book](https://git-scm.com/book/en/v2)
- **Networks and HTTP:** requests, streaming responses, timeouts, retries. [MDN: An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Distributed systems basics:** failures, replication, consistency. [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/) (lectures are on video).

**Show at the end:** a small HTTP service that streams tokens from a model, with timeouts and a load test that reports median and 99th-percentile latency.

## Level 2: the mathematics (weeks 7–12)
- **Linear algebra:** matrix multiplication cost in operations; why a model's weights and the KV cache decide memory. [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **Arithmetic intensity:** operations per byte moved; why the prefill step is compute-bound and decoding is memory-bound. The roofline model.
- **Probability for sampling:** softmax, temperature, top-k and top-p, and how they change outputs. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Queueing basics:** arrival rate, service time, utilisation, why latency explodes near full load (Little's law).

**Show at the end:** a one-page estimate, done by hand, of memory and tokens per second for a model of a size your Team Lead names on a GPU they name, then the measured numbers next to it.

## Level 3: transformers and inference engines (weeks 13–22)
- **Video course:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html): through "Let's build GPT", so you know every step of decoding.
- **GPU programming:** [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), chapters 1–5.
- **Engines:** [vLLM](https://github.com/vllm-project/vllm) and [llama.cpp](https://github.com/ggml-org/llama.cpp). Read how each batches requests and stores the KV cache.
- **Book (free):** [Machine Learning Engineering Open Book (Stas Bekman)](https://github.com/stas00/ml-engineering): the inference and hardware chapters.
- **Course:** [MIT 6.5940 Efficient AI Computing (Song Han)](https://hanlab.mit.edu/courses/2024-fall-65940): lectures on efficient inference and quantisation.

**Show at the end:** the same model served with two engines under the same load, with a table of throughput, latency and memory, and a recommendation.

## Level 4: expert (months 6–9 and on)

### Papers to read (in this order)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762): what is computed at each step.
2. [Fast Transformer Decoding: One Write-Head is All You Need (MQA, 2019)](https://arxiv.org/abs/1911.02150) and [GQA (2023)](https://arxiv.org/abs/2305.13245): smaller KV caches.
3. [Efficiently Scaling Transformer Inference (2022)](https://arxiv.org/abs/2211.05102): splitting inference across chips, and the cost model.
4. [FlashAttention (2022)](https://arxiv.org/abs/2205.14135): attention that respects the memory hierarchy.
5. [Efficient Memory Management for LLM Serving with PagedAttention (vLLM, 2023)](https://arxiv.org/abs/2309.06180): the KV cache as pages, and continuous batching.
6. [Fast Inference from Transformers via Speculative Decoding (2022)](https://arxiv.org/abs/2211.17192): a small model drafts, the large one checks.
7. [SGLang: Efficient Execution of Structured Language Model Programs (2023)](https://arxiv.org/abs/2312.07104): reusing prompt prefixes across requests.
8. [LLM.int8() (2022)](https://arxiv.org/abs/2208.07339) and [AWQ (2023)](https://arxiv.org/abs/2306.00978): running models in fewer bits.
9. [Petals: Collaborative Inference and Fine-tuning of Large Models (2022)](https://arxiv.org/abs/2209.01188): serving a large model across volunteers' computers, close to what Craftly Cloud does.

**Show at the end:** a written design for serving a model of a size your Team Lead names across contributor computers: how requests are split, what happens when a computer leaves mid-answer, expected latency and cost, and how quality is checked. Reviewed by the Team Lead and a Distributed Systems Engineer.
