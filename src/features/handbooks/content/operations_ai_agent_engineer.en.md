---
title: AI Agent Engineer
updated: 24 December 2026
---
# Handbook

## Why this position exists
An agent is a model that takes steps on its own: it calls tools, reads results, and decides what to do next. Agents can save people hours, and they can also take wrong or harmful actions quickly. You build agents for our products and our own work. Each one has to finish its task reliably, stay inside what it is allowed to do, and stop and ask when it is unsure.

## Who you work with
- **Reports to:** your Team Lead in AI Engineering, and the leaders above them in Operations.
- **Works with:** LLM Application Engineers, the Model team (the models your agents use), the Data team (agent tasks and tests), Security's AI Red Team and AI Model Security Engineers (attacks on agents), Backend Engineers (the tools agents call).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the tool-use parts of our corpus format and a sample of tool-use cases.
3. Build a small agent with two tools, and a test set of 20 tasks it should pass.
4. Run it ten times on each task; write down how often it succeeds and how it fails.

## A working day, step by step
1. Mark attendance on Home. Check the agent test results from the last run.
2. Start from the simplest design that could work: one model call with tools, before any multi-step system.
3. Give each tool the smallest power it needs; every action that changes something needs a check or a person's approval.
4. Measure success over repeated runs, not one demo. Read the full traces of failures.
5. Log the change, the success rate with its spread, and the failure types.

## What you hand in every week
- Agent changes with before-and-after success rates on the test set.
- New failure types found and how each was handled.
- Any safety issue: actions taken that should not have been.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| The agent succeeds in a demo but fails half the time | Run each task many times; fix the most common failure first. |
| A tool result contains instructions | Treat tool output as data, never as commands; test this with the AI Red Team. |
| The agent loops or wastes many calls | Add step limits and a clear stopping rule. |
| The agent could delete, pay or send something | It must ask a person first. No exceptions. |

## Never
- Give an agent more access than its task needs.
- Let an agent act on private chats or private data.
- Ship an agent without a test set and measured reliability.
- Hide failures by showing only the best run.

## How we know the work is good
- Agents finish their tasks reliably across repeated runs.
- No agent takes a harmful or unapproved action.
- People trust the agents enough to use them every day.

# Learning book

## Level 1: programming and APIs (weeks 1–6)
- **Python and TypeScript:** [Python tutorial](https://docs.python.org/3/tutorial/), [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- **HTTP and JSON APIs:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Shell and Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**Show at the end:** a script that calls a language model API, gets structured JSON back, and checks it against a schema.

## Level 2: language models and tools (weeks 7–14)
- **How language models work:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), through "Let's build GPT"; [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)
- **Agent design:** [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- **Connecting tools:** [Model Context Protocol documentation](https://modelcontextprotocol.io/docs/getting-started/intro)
- **The mathematics:** probability of success over many steps (if each step works 95% of the time, ten steps work about 60%), sampling and temperature, estimating a success rate and its error from repeated runs.

**Show at the end:** an agent with three tools, a 30-task test set, and its success rate over 10 runs per task with an error estimate.

## Level 3: reliability and safety (weeks 15–26)
- **Attacks on agents:** [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/), [Indirect Prompt Injection (2023)](https://arxiv.org/abs/2302.12173)
- **Measuring agents:** [τ-bench (2024)](https://arxiv.org/abs/2406.12045): reliability across repeated trials.
- **Statistics:** [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/): confidence intervals for success rates.

**Show at the end:** your agent tested against prompt injection in tool results, with the attacks that worked, the fixes, and the rate after fixing.

## Level 4: expert (months 7–12 and on)

### Papers to read (in this order)
1. [ReAct (2022)](https://arxiv.org/abs/2210.03629): reasoning and acting together.
2. [Toolformer (2023)](https://arxiv.org/abs/2302.04761): models that learn to use tools.
3. [Reflexion (2023)](https://arxiv.org/abs/2303.11366): agents that learn from their own mistakes.
4. [SWE-bench (2023)](https://arxiv.org/abs/2310.06770): agents fixing real software issues.
5. [τ-bench (2024)](https://arxiv.org/abs/2406.12045)

**Show at the end:** an agent for a real task in our work, with its test set, reliability over repeated runs, a red-team review, and the list of actions that always need a person. Reviewed by the Team Lead and the AI Red Team.
