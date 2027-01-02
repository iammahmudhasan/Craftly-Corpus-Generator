---
title: Data Engineer
updated: 2 January 2027
---
# Handbook

## Why this position exists
Thousands of archives arrive. Before a model can learn from them they must be read, cleaned, checked for repeats and leaks, packed into training files, and every step must be repeatable. You build and run that path from upload to training set.

## The areas of this position
Everybody in this position holds one of these areas. Your chief or head says which one is yours, and the box at the top of this handbook shows it.

### Upload to storage
Whether uploaded files reached the right place, were copied, or got stuck on the way.

**Every week:** How many files came, how many got stuck, and why.

### Training sets
You choose the good cases and build the training files, without copies and without test questions. Anybody who builds it again must get exactly the same.

**Every week:** Cases in the set, how many left out, and by which rule.

### Sources and licences
You gather real Bangla and English pages, check their licences, and clean them of personal data.

**Every week:** How many new pages, from which sources, and which could not be taken.

## What AI does, what you decide
AI writes the code of the pipeline. That no data is lost is the duty of a person.

## Who you work with
- **Reports to:** the Head of Operations.
- **Works with:** the Machine Learning Engineers in Engineering & Research (they take your training sets), the AI Evaluation Engineers (they need clean test sets that never leak into training), the Platform Engineers (storage, database, servers), Security (who may read which data).

## Your first week
1. Sign the Code of Conduct and turn on the authenticator app.
2. Read ADRs 0013, 0017, 0018 and 0019 in the repository, and the Training page guide.
3. Get read access from the Head of Operations and build last week's training set yourself from its frozen policy. It must match the published one exactly (same case count and hash).
4. Read 50 cases so you know what the data looks like.

## A working day, step by step
1. Mark attendance on Home. Look at the health alerts and the upload diagnostics.
2. Check the night's jobs: offload to storage, vault copy, backups, hash sweeps. A failed job is fixed before new work.
3. Work on the pipeline: one change at a time, with a test, in a small commit.
4. When you build a set, write down its policy, the code version, the case count and the hash.
5. Check every new set for overlap with the sealed test questions.

## What you hand in every week
- Sets built, with policy, count and hash.
- Pipeline changes and what they fixed.
- Any data problem found (repeats, broken files, leaks) and how it was handled.

## When this happens, do this
| Situation | What to do |
| --- | --- |
| A job fails at night | Look at its log, fix the cause, run it again, write one line in the ops log. |
| Test questions are found in training data | Stop the release. Tell the Head of Operations and the AI Evaluation Engineers the same day. |
| Personal data is found in archives | Tell the Head of Operations and Security. Do not copy the data anywhere to "look at it later". |
| You need to delete data | Only with written approval, only the named items, and only after a backup exists. Never in bulk. |

## Never
- Change a published training set. Build a new version instead.
- Run heavy measurements on the production database.
- Keep secrets in code, notebooks or chat.
- Delete many things at once.

## How we know the work is good
- Every set can be rebuilt by someone else and gives the same hash.
- Night jobs are green on most days, and a red one is fixed within a working day.
- No test question ever reaches a training set.

# Learning book

Data engineering for language models is software engineering plus databases plus a good sense of what "bad data" looks like. The math needed is lighter than for modelling, but hashing and sampling are a must.

## Level 1: programming, shell and Git (weeks 1–4)
- **Python** to a solid level: functions, classes, generators, files, JSON Lines, error handling, tests with `pytest`. [Python tutorial](https://docs.python.org/3/tutorial/), [MIT 6.0001](https://ocw.mit.edu/courses/6-0001-introduction-to-computer-science-and-programming-in-python-fall-2016/)
- **Shell and Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git book](https://git-scm.com/book/en/v2)
- **Unicode:** code points, UTF-8, normalisation (NFC), why Bangla text breaks. [Unicode Bengali chart](https://www.unicode.org/charts/PDF/U0980.pdf)

**Show at the end:** a tested script that reads a corpus ZIP, normalises the text to NFC and writes JSON Lines.

## Level 2: databases and data formats (weeks 5–10)
- **SQL:** select, join, group by, window functions, indexes, transactions. [SQLBolt](https://sqlbolt.com/), [PostgreSQL tutorial (official)](https://www.postgresql.org/docs/current/tutorial.html)
- **How databases work:** [CMU 15-445 Database Systems (Andy Pavlo), videos](https://15445.courses.cs.cmu.edu/): storage, indexes, query plans, concurrency.
- **Columnar data:** Parquet, Arrow, and why they are faster for analysis. [Apache Parquet docs](https://parquet.apache.org/docs/), [DuckDB docs](https://duckdb.org/docs/), [Polars user guide](https://docs.pola.rs/)
- **Pipelines:** jobs, retries, idempotence (running twice gives the same result). [DataTalksClub Data Engineering Zoomcamp](https://github.com/DataTalksClub/data-engineering-zoomcamp) (free, with videos)

**Show at the end:** a DuckDB query over a Parquet export of our cases that counts cases by behaviour, subject and month, and runs in under a minute.

## Level 3: data for language models (weeks 11–18)

### The mathematics you need
- Hash functions and collisions; why SHA-256 is safe as a fingerprint.
- Set similarity: Jaccard; MinHash as an estimate of Jaccard; locality-sensitive hashing for finding near-duplicates. Our templated-work gate (ADR 0019) uses this.
- Sampling: random and stratified samples; estimating an error rate from a sample.
- Basic probability for the above: [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Book (free):** [Mining of Massive Datasets (Leskovec, Rajaraman, Ullman)](http://www.mmds.org/), chapter 3 (similar items, MinHash, LSH). Video lectures are linked from the site.

### Tools
- [Hugging Face datatrove](https://github.com/huggingface/datatrove): filtering, dedup and tokenising at scale.
- Tokenisers: what a tokenizer does to Bangla. [Andrej Karpathy, "Let's build the GPT Tokenizer"](https://www.youtube.com/watch?v=zduSFxRajkE)
- [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1), chapters on datasets and tokenizers.

**Show at the end:** a near-duplicate report over one month of uploads using MinHash, with a sample of 50 pairs read by hand to measure how many are real repeats.

## Level 4: expert (months 5–6 and on)

### Papers to read (in this order)
1. [Datasheets for Datasets (2018)](https://arxiv.org/abs/1803.09010): what every dataset must say about itself.
2. [Deduplicating Training Data Makes Language Models Better (2021)](https://arxiv.org/abs/2107.06499): why repeats hurt and how to find them.
3. [Documenting Large Webtext Corpora: a case study on C4 (2021)](https://arxiv.org/abs/2104.08758): what hides in a big web corpus.
4. [The Pile (2020)](https://arxiv.org/abs/2101.00027): building a mixed corpus from many sources.
5. [CCNet (2019)](https://arxiv.org/abs/1911.00359): language identification and quality filtering for many languages.
6. [The RefinedWeb Dataset for Falcon LLM (2023)](https://arxiv.org/abs/2306.01116) and [The FineWeb Datasets (2024)](https://arxiv.org/abs/2406.17557): how filtering choices change model quality.
7. [Dolma (2024)](https://arxiv.org/abs/2402.00159): an open corpus with its full tooling.
8. [SemDeDup (2023)](https://arxiv.org/abs/2303.09540): removing repeats by meaning, not only by text.
9. [DataComp-LM (2024)](https://arxiv.org/abs/2406.11794): testing data choices with fixed training.
10. [Scaling Data-Constrained Language Models (2023)](https://arxiv.org/abs/2305.16264) and [Training Compute-Optimal Large Language Models (Chinchilla, 2022)](https://arxiv.org/abs/2203.15556): how much data a model of a given size needs, and what repeating data costs.
11. [Textbooks Are All You Need (2023)](https://arxiv.org/abs/2306.11644): small, high-quality data can train a strong small model.

**Show at the end:** a datasheet for our current training set, written by the template in paper 1, with counts, sources, known gaps and the dedup method, in Bangla and English.
