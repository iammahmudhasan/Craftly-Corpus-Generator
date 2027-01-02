---
title: Data Analyst
updated: 2 January 2027
---
# Handbook

## Why this position exists
Leaders make decisions every week: which teams need people, whether corpus quality is rising, where uploads fail, whether members stay. Without someone who turns raw records into honest numbers, those decisions run on impressions. You answer questions with data, show how sure the answer is, and say plainly when the data cannot answer.

## The areas of this position
Everybody in this position holds one of these areas. Your chief or head says which one is yours, and the box at the top of this handbook shows it.

### Data gaps
You find where data is thin: subjects, languages, difficulty and behaviours. From that you give the Data Specialists their work for next week.

**Every week:** The five biggest gaps.

### Company numbers
The numbers of uploads, reviews, attendance and stuck work. The score of a person is still seen by the CEOs only.

**Every week:** A one-page picture of the week: what rose and what fell.

## What AI does, what you decide
AI gives the charts and the numbers. Why it happened is found by a person.

## Who you work with
- **Reports to:** the Head of Operations.
- **Works with:** department chiefs and heads (who ask the questions), the Data team (corpus and review numbers), the Data Engineers (where the data lives), HR and Finance (people and money numbers, with care for privacy).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Learn which tables hold uploads, reviews, members and attendance, and what each column means.
3. Reproduce one number shown on Home from the raw records.
4. Write one page: a question leaders should be asking, and how you would answer it.

## A working day, step by step
1. Mark attendance on Home.
2. For each question, write it precisely first: what is counted, over which dates, for whom.
3. Check the data before trusting it: missing values, duplicates, test accounts, changes in how something was recorded.
4. Answer with the simplest analysis that is honest; show the uncertainty.
5. Write the result so a busy leader understands it in one minute, with the query attached.

## What you hand in every week
- Answers to the questions asked, each with its query and its limits.
- One finding nobody asked for but leaders should know.
- Any data problem you found and who is fixing it.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A number jumped overnight | Check for a recording change or a bug before reporting it as real. |
| Someone wants a number that supports a decision already made | Give the honest number; explain it. |
| The question needs personal data | Use the least you can; aggregate; never show individuals without a clear need and approval. |
| Two reports disagree | Find the difference in definitions and write it down. |

## Never
- Report a number without saying how it was counted.
- Run heavy queries on the production database.
- Share data about individual members outside those who need it.
- Rank people by scores we have not agreed are fair.

## How we know the work is good
- Leaders use your numbers and trust them.
- Every number can be rebuilt from its query.
- Mistakes are found by you before others find them.

# Learning book

## Level 1: tools (weeks 1–6)
- **SQL:** [PostgreSQL documentation](https://www.postgresql.org/docs/current/): the tutorial, joins, aggregates, window functions.
- **Python and pandas:** [Python tutorial](https://docs.python.org/3/tutorial/), [Python for Data Analysis (Wes McKinney), free online](https://wesmckinney.com/book/)
- **Spreadsheets:** sorting, filters, pivot tables, charts.

**Show at the end:** five real questions about our workspace answered in SQL, each checked by a second method.

## Level 2: the mathematics (weeks 7–16)
- **Statistics:** averages and medians, spread, sampling, confidence intervals, comparing two groups, correlation against cause. [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/), [Seeing Theory](https://seeing-theory.brown.edu/)
- **Video course:** [Khan Academy Statistics and Probability](https://www.khanacademy.org/math/statistics-probability)
- **Rates and growth:** percentages, rates per member, growth over time, why small groups give noisy rates.

**Show at the end:** a comparison of two groups (for example two months of upload quality) with a confidence interval, and a one-paragraph explanation for a non-specialist.

## Level 3: analysis and communication (weeks 17–26)
- **Charts:** choosing the right chart, honest axes, labels people can read on a phone.
- **Experiments:** before-and-after against a fair comparison; what can and cannot be concluded.
- **Privacy:** aggregation, minimum group sizes, removing names.

**Show at the end:** a monthly report for one department with five numbers, their trends, their uncertainty and their definitions.

## Level 4: expert (months 7–12 and on)
- Causal questions: what changed because of a decision, and how to tell.
- Building dashboards that stay correct as data changes.
- Forecasting with honest ranges: how many members, uploads or reviewers we will need.

**Show at the end:** an analysis that changed a decision, written up with the question, data, method, result, limits and the decision taken. Reviewed by the Head of Operations.
