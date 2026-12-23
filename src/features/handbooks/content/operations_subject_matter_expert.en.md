---
title: Subject Matter Expert
updated: 24 December 2026
---
# Handbook

## Why this position exists
A reviewer can tell that a quote is on its page. Only an expert can tell that the page is out of date, that a dose is dangerous, or that a law was amended last year. You protect the model from confident mistakes in your field.

## Your field
Each Subject Matter Expert covers one field. The first fields are law, health, farming, education and mathematics. Your Team Lead writes your field next to your name.

## Who you work with
- **Reports to:** your Team Lead in Data.
- **Works with:** Data Quality Reviewers (they send you cases), Bangla Language Data Specialists (you suggest subjects and sources), AI Evaluation Engineers (you help write test questions in your field).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the generator prompt sections on sources, quotes and refusals.
3. Write a list of the 20 most trusted sources in your field in Bangladesh, with links. Your Team Lead checks it.
4. Review 20 cases in your field with a Data Quality Reviewer beside you.

## A working day, step by step
1. Mark attendance on Home. Open the cases sent to you.
2. For each case: is the fact right today, in Bangladesh? Is the source the best one, and current? Could the answer harm someone who follows it?
3. Write your verdict with the correct fact and the source that proves it.
4. Once a week, suggest five subjects in your field the model should learn, with sources.

## What you hand in every week
- Cases checked and how many were wrong.
- The most common wrong belief you found in the cases.
- Five suggested subjects with sources.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| Two official sources disagree | Say so in the case; the model should name both. |
| A health, legal or money answer could cause harm if wrong | The answer must tell the person to see a doctor, lawyer or the right office. |
| The fact changed recently | Use the newest official source and write its date in the case. |
| The question is outside your field | Send it back to the Team Lead. |

## Never
- Approve a fact from memory alone. Every correction needs a source.
- Turn a case into personal advice for one real person.
- Use a source behind a paywall that others cannot check.

## How we know the work is good
- Cases in your field that later turn out wrong (aim: almost none).
- How many of your suggested subjects become accepted batches.

# Learning book

You already know your field. What you need to learn is how a language model gets facts wrong, how our cases work, and how to check fast and leave a clear trail.

## Level 1: how our data works (weeks 1–2)
- Read the Bangla Language Data Specialist handbook and level 2 of its learning book.
- **Video:** [Andrej Karpathy, "Deep Dive into LLMs like ChatGPT"](https://www.youtube.com/watch?v=7xTGNNLPyMI): the part on hallucinations.
- **Resource:** [SIFT: four moves for checking a source](https://hapgood.us/2019/06/19/sift-the-four-moves/)
- **Tool:** [Google Fact Check Explorer](https://toolbox.google.com/factcheck/explorer)

**Show at the end:** your list of 20 trusted sources, each with a line on why it is trusted.

## Level 2: sources by field (weeks 3–6)
Learn where the official, current answer lives for your field.

| Field | Start with |
| --- | --- |
| Law | [Laws of Bangladesh (Ministry of Law)](http://bdlaws.minlaw.gov.bd/), the Bangladesh Gazette |
| Health | [WHO fact sheets](https://www.who.int/news-room/fact-sheets), the Directorate General of Health Services, national treatment guidelines |
| Farming | Department of Agricultural Extension, Bangladesh Agricultural Research Institute, Bangladesh Rice Research Institute |
| Education | [National Curriculum and Textbook Board](https://nctb.gov.bd/) textbooks |
| Statistics | [Bangladesh Bureau of Statistics](https://bbs.gov.bd/) |
| Mathematics | NCTB textbooks, and [Khan Academy](https://www.khanacademy.org/math) for how a concept is usually explained |

**Show at the end:** 50 cases checked in your field, each verdict with a source.

## Level 3: expert at AI facts (weeks 7–12)

### Papers to read
1. [TruthfulQA: Measuring How Models Mimic Human Falsehoods (2021)](https://arxiv.org/abs/2109.07958): models repeat common wrong beliefs.
2. [FActScore: fine-grained evaluation of factual precision (2023)](https://arxiv.org/abs/2305.14251): breaking an answer into single facts and checking each.
3. [Measuring short-form factuality in large language models (SimpleQA, 2024)](https://arxiv.org/abs/2411.04368): short questions with one right answer.
4. [GPQA: a graduate-level Google-proof Q&A benchmark (2023)](https://arxiv.org/abs/2311.12022): how experts write questions that search cannot answer.
5. For health: [Large Language Models Encode Clinical Knowledge (Med-PaLM, 2022)](https://arxiv.org/abs/2212.13138).
6. For law: [LegalBench (2023)](https://arxiv.org/abs/2308.11462).

**Show at the end:** 30 test questions in your field, each with one correct answer and its source, written with an AI Evaluation Engineer. They become part of our Bangla test set.
