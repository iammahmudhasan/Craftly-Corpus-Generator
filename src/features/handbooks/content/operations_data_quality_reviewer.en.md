---
title: Data Quality Reviewer
updated: 2 January 2027
---
# Handbook

## Why this position exists
A case that nobody but its maker has read is a guess. You are the second pair of eyes: you read other people's cases, pass the good ones and send the rest back with a reason the maker can act on.

## The areas of this position
Everybody in this position holds one of these areas. Your chief or head says which one is yours, and the box at the top of this handbook shows it.

### Quotes: law, tax and government
You look at the cases whose quote is not in the source (1,684 of them). This place takes the cases from pages of law, tax and government.

**Every week:** How many were seen, fixed and left out.

### Quotes: health, farming, money and daily life
Of the same 1,684, the cases about health, farming, money and daily life.

**Every week:** How many were seen, fixed and left out.

### Quotes: science, education and history
Of the same 1,684, the cases about science, technology, education and history.

**Every week:** How many were seen, fixed and left out.

### Changed pages: English
The 846 cases whose source page was changed. This place takes the English pages, with the real web page open.

**Every week:** How many pages matched, and how many did not.

### Changed pages: Bangla and mixed
Of the same 846, the pages in Bangla and in mixed languages.

**Every week:** How many pages matched, and how many did not.

### Script marks
The 728 cases that do not say in which script they are written: Bangla, Bangla in English letters, or mixed.

**Every week:** How many got their mark, and how many are doubtful.

### Repeated cases and small faults
The 123 cases that are the same or nearly the same, and 105 with other small faults. After that you look for copies in new uploads.

**Every week:** How many copies, and which pattern they follow.

### New uploads: search and reading
Every week you take a sample of new uploads without choosing. You check whether somebody would really ask the question and whether the answer can be trusted.

**Every week:** Of 100, how many are good and how many are left out.

### New uploads: calculation and tools
The same work, in cases of calculation, tools and coming back days later. You work every calculation out again yourself.

**Every week:** Of 100, how many are good and how many are left out.

### Coding tasks
The 228 accepted coding tasks, which no person has looked at yet. You need to know code. You give your verdict along the list of six questions.

**Every week:** How many approved, and how many need a fix.

## What AI does, what you decide
AI shows the doubtful places. Pass or fail is said by a person. The reviewer never sees who made a case.

## Who you work with
- **Reports to:** the Head of Operations.
- **Works with:** Bangla Language Data Specialists (whose cases you read, and who know the facts of their subjects), the other reviewers, AI Evaluation Engineers (who use your findings to see where the data is weak).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read the generator prompt fully, then the review page guide. You must know every rule a maker follows.
3. Review 50 cases that a senior reviewer has already judged, without seeing their verdict. Compare. Talk through every case where you disagreed.
4. Start real reviews only when you agree with the senior reviewer on at least 9 cases in 10.

## A working day, step by step
1. Mark attendance on Home. Open the Review page.
2. Take cases from the queue. You never review your own cases.
3. For each case check, in this order: is the question natural; is the answer correct; is every quote on its source page, word for word; do tool calls and results fit together; is the Bangla clean; does it hold any personal data.
4. Give a verdict. When you send a case back, write the exact fault and where it is ("quote in message 3 is not on page e2"), never only "bad".
5. Facts outside your knowledge go to the Bangla Language Data Specialist of that subject. Do not guess.
6. Note faults that repeat. They go into your weekly report.

## What you hand in every week
- Cases reviewed, passed, sent back.
- The five most common faults, with one example each.
- Any maker who needs help (to the Head of Operations, privately).

## When this happens, do this
| Situation | What to do |
| --- | --- |
| You know the maker personally | Skip the case; another reviewer takes it. |
| Two reviewers disagree | The Head of Operations decides and writes down why. |
| A whole batch has the same fault | Stop, tell the maker and the Head of Operations once, not on every case. |
| The rule itself looks wrong | Report it in Feedback. Review by the rule as it stands until it changes. |

## Never
- Pass a case you did not read in full.
- Fix a case silently. Send it back so the maker learns.
- Share who made a case outside the review.
- Let speed decide. A slow correct review is worth more than ten fast ones.

## How we know the work is good
- Agreement with the second reviewer on double-reviewed cases (aim: 9 in 10).
- Share of your passed cases that a later check finds wrong (aim: under 1 in 50).
- How often makers fix a fault after your note and do not repeat it.

# Learning book

This position needs everything a Bangla Language Data Specialist knows, plus a reviewer's habits: consistency, writing clear notes, and basic statistics to understand agreement and error rates.

## Level 1: know the maker's work (weeks 1–3)
- Finish level 1 and 2 of the Bangla Language Data Specialist learning book first.
- Read the whole generator prompt twice. Make your own one-page list of the rules.
- **Resource:** [Google Technical Writing One](https://developers.google.com/tech-writing/one): short, clear sentences for review notes.

**Show at the end:** 50 calibration cases, at least 45 in agreement with the senior reviewer.

## Level 2: measure your own judgement (weeks 4–8)

### Basic statistics
- Proportions and percentages, mean and median.
- Sampling: why reviewing 50 random cases tells you about 5,000.
- Confidence interval for a proportion, in simple form.
- Agreement between two people: raw agreement, Cohen's kappa, and why kappa is lower.
- **Course:** [Khan Academy: Statistics and probability](https://www.khanacademy.org/math/statistics-probability) (units on displaying data, sampling, and confidence intervals).
- **Visual:** [Seeing Theory (Brown University)](https://seeing-theory.brown.edu/): chapters 1, 3 and 4.
- **Video:** [StatQuest](https://www.youtube.com/@statquest): search the channel for "confidence intervals" and "p-values".
- **Tool:** [scikit-learn: cohen_kappa_score](https://scikit-learn.org/stable/modules/generated/sklearn.metrics.cohen_kappa_score.html)

### Spreadsheet or Python
- Count your verdicts by fault type in a sheet, or with Python and pandas.
- **Course:** [Kaggle Learn: Pandas](https://www.kaggle.com/learn/pandas)

**Show at the end:** a one-page table of your last 200 reviews by fault type, with your kappa against the second reviewer.

## Level 3: expert reviewer (weeks 9–12)

### Papers to read
1. [Inter-Coder Agreement for Computational Linguistics (Artstein and Poesio, 2008)](https://aclanthology.org/J08-4004/): the standard text on agreement measures. Read sections 1–3.
2. [Annotation Artifacts in Natural Language Inference Data (2018)](https://arxiv.org/abs/1803.02324): how makers leave patterns that let a model cheat.
3. [Pervasive Label Errors in Test Sets Destabilize Machine Learning Benchmarks (2021)](https://arxiv.org/abs/2103.14749): even famous datasets are full of mistakes.
4. [Confident Learning: Estimating Uncertainty in Dataset Labels (2019)](https://arxiv.org/abs/1911.00068): finding likely wrong labels with a model.
5. [Quality at a Glance (2021)](https://arxiv.org/abs/2103.12028): how poor multilingual web data is.
6. [LIMA (2023)](https://arxiv.org/abs/2305.11206): why quality matters more than size.

**Show at the end:** a short written guide (one page, Bangla and English) of the ten faults you see most, with one real example each, that new reviewers can use.

## After level 3
Experienced reviewers can lead the Data team or move into evaluation work.
