---
title: Bangla Language Data Specialist
updated: 2 January 2027
---
# Handbook

## Why this position exists
Craftly Alphabet learns from the cases we write. You make Bangla cases that are correct, natural and taken from real sources, so the model learns to answer the way a careful Bangladeshi expert would.

## The areas of this position
Everybody in this position holds one of these areas. Your chief or head says which one is yours, and the box at the top of this handbook shows it.

### Law, tax and government services
You make cases from the real pages of laws, the gazette, VAT and tax, and government services.

**Every week:** How many batches passed, and the mistakes that came most.

### Health, farming and disasters
Medicine, crops, fish, weather and disasters. A wrong fact does harm here, so you check every source twice.

**Every week:** Batches passed, and facts left out.

### Money, work and transport
Questions about banks, jobs, daily life and travel, asked the way people really ask them.

**Every week:** Batches passed, and new kinds of questions.

### Education, science and technology
Education, science, mathematics, electricity, engineering and software.

**Every week:** Batches passed, and mistakes in calculations.

### Language, history and writing rules
You make cases of history and culture, and write the rules of writing Bangla for everybody: spelling, Bangla digits, Banglish, regional words.

**Every week:** What was added to the rules, with examples.

## What AI does, what you decide
AI writes the draft of a case. Whether the Bangla is natural and the facts are right is checked by a person. Fourteen subjects are divided among five places.

## Who you work with
- **Reports to:** the Head of Operations.
- **Works with:** Data Quality Reviewers (they read your cases), the other Bangla Language Data Specialists (each knows the facts of their own subjects), AI Evaluation Engineers in Engineering & Research (they tell you where the model is weak).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Download the generator prompt and `corpus_check.py` from the Training page and read the prompt from start to end. Note every word you do not understand and ask the Head of Operations.
3. Sit with an experienced member while they make one batch, from choosing a source page to the upload.
4. Make one batch yourself and show it to the Head of Operations. Regular work starts only after they say it is good.

## A working day, step by step
1. Mark attendance on Home. Read Notifications and the Data chat.
2. Choose today's subject and find its real source pages: government sites, Banglapedia, laws, textbooks, published reports. Note each page's licence.
3. Let the AI write a batch with the current prompt and `corpus_check.py`.
4. Read every case yourself. Ask four questions: would a real person ask this? Is the answer right? Is every quote really on the page? Does the Bangla sound like a person, not a translation?
5. Fix or delete the bad cases. Put your pseudonym in the review field only for cases you have read.
6. Run the check. Upload only when it says PASS and the ZIP is between 200 and 800 KB.
7. If the upload fails, copy every problem to the AI and fix them. If the same fault comes back three times, report it in Feedback.

## What you hand in every week
- How many batches were accepted.
- The three faults that came back most often.
- Next week's subjects.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| The page's licence is unclear | Do not use it. Take another page. |
| A page shows a person's phone number or email | Remove it before you save. |
| You are not sure a fact is right | Drop the case, or ask the specialist whose subject it is. |
| No time to read the cases today | Do not upload. Finish tomorrow. |
| The check fails on something you think is right | Report it in Feedback with the case id. Do not work around the check. |

## Never
- Write "reviewed" on a case you did not read.
- Send the same question again with only the numbers changed.
- Invent a source, a date, a quote or a tool result.
- Put real personal data of a private person in a case.

## How we know the work is good
- Batches accepted per week.
- Share of batches that pass the check on the first try.
- Share of your cases that a reviewer later finds wrong. This one matters most.

# Learning book

You do not need a degree for this position. You need very good Bangla, careful reading, and enough English and computer skill to work with an AI and a command line. Work through the levels in order. Each level ends with something you show the Head of Operations.

## Level 1: the ground (weeks 1–3)

### Standard Bangla
- Spelling by the Bangla Academy rules (প্রমিত বানান): ই/ঈ, উ/ঊ, ণ/ন, শ/ষ/স, হসন্ত, compound letters.
- Punctuation and sentence order in formal prose; when to use চলিত and never mix it with সাধু.
- Numbers, dates, currency and units written the Bangladeshi way (১২ ডিসেম্বর ২০২৬, ৳১,২৫০, লাখ/কোটি).
- **Resource:** Bangla Academy, *প্রমিত বাংলা বানানের নিয়ম* (book, sold by Bangla Academy).
- **Resource:** [Unicode chart of the Bengali script](https://www.unicode.org/charts/PDF/U0980.pdf), to understand why some letters look the same but are different characters.

### Computer basics
- Files and folders, ZIP files, copying a path, plain text versus Word files.
- Typing Bangla with Avro or the system keyboard, and checking for invisible characters.
- **Video course:** [The Missing Semester of Your CS Education (MIT)](https://missing.csail.mit.edu/): lessons 1 and 2 (shell, files).

### Reading sources well
- Who published the page, when, and why. Primary source versus a copy.
- Licences: what "CC BY-SA" allows, and why "all rights reserved" means we leave it.
- **Resource:** [Creative Commons licence list](https://creativecommons.org/licenses/)
- **Resource:** [SIFT: four moves for checking a source (Mike Caulfield)](https://hapgood.us/2019/06/19/sift-the-four-moves/)

**Show at the end:** one page of formal Bangla you wrote about a source, with no spelling fault a reviewer can find, and the licence of the source written under it.

## Level 2: working with AI (weeks 4–6)

### How a language model works, in plain terms
- Tokens, a model predicting the next word, why it can sound sure and still be wrong.
- Pre-training versus fine-tuning, and why our cases are fine-tuning data.
- **Video:** [Andrej Karpathy, "Deep Dive into LLMs like ChatGPT"](https://www.youtube.com/watch?v=7xTGNNLPyMI) (3.5 hours; watch the first hour and the part on post-training).
- **Course:** [Hugging Face LLM Course, chapter 1](https://huggingface.co/learn/llm-course/chapter1/1)

### Prompting and checking
- Writing clear instructions; giving examples; asking the AI to show its source.
- Reading a JSON file: keys, values, lists. Our cases are JSON.
- Running `corpus_check.py` and reading its messages.
- **Course:** [Kaggle Learn: Python](https://www.kaggle.com/learn/python) (lessons 1–4 are enough here).

**Show at the end:** three batches in a row that pass the check on the first try, and a short note on what you fixed by hand in each.

## Level 3: an expert maker (weeks 7–12)

### Case design
- The six behaviours in the prompt and when each fits; cases that need a tool and cases that do not.
- Writing a question a real person would ask, in their words, including Banglish and mixed script.
- Hard cases: a source that disagrees with another, a missing fact, a question the model must refuse.

### Quality thinking
- Why one wrong case teaches more harm than ten good cases teach good.
- Diversity: subjects, regions, ages, ways of speaking.

### Papers to read (in this order)
1. [LIMA: Less Is More for Alignment (2023)](https://arxiv.org/abs/2305.11206): a few careful examples beat many careless ones. This is why we read every case.
2. [Training language models to follow instructions with human feedback (InstructGPT, 2022)](https://arxiv.org/abs/2203.02155): sections 1–3, how human-written examples shape a model.
3. [Quality at a Glance: An Audit of Web-Crawled Multilingual Datasets (2021)](https://arxiv.org/abs/2103.12028): how bad Bangla data on the web often is.
4. [Data Statements for NLP (Bender and Friedman, 2018)](https://aclanthology.org/Q18-1041/): describing who wrote the data and for whom.
5. [Aya Dataset: an open-access collection for multilingual instruction tuning (2024)](https://arxiv.org/abs/2402.06619): how a large group of people wrote instruction data in 65 languages, Bangla among them.
6. [BanglaBERT (2022)](https://arxiv.org/abs/2101.00204): what Bangla benchmarks exist.

**Show at the end:** a batch of hard cases (conflicting sources, refusals) that a Data Quality Reviewer passes without changes, and a one-page summary of the LIMA paper in Bangla.

## After level 3
Strong specialists can grow into a Data Quality Reviewer, the Head of Operations, or, with Python and statistics, an AI Evaluation Engineer.
