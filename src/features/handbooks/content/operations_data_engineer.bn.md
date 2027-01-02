---
title: Data Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
হাজার হাজার archive আসে। মডেল শেখার আগে সেগুলো পড়তে হয়, পরিষ্কার করতে হয়, পুনরাবৃত্তি আর leak খুঁজতে হয়, training ফাইলে সাজাতে হয়, আর প্রতিটা ধাপ এমন হতে হয় যা আবার চালালে একই ফল দেয়। আপলোড থেকে training set পর্যন্ত এই পথটা আপনি বানাবেন আর চালাবেন।

## এই পদের কাজের ভাগ
এই পদের প্রত্যেকে এর একটা ভাগের দায়িত্বে থাকেন। কোনটা আপনার, আপনার chief বা head বলে দেবেন; এই হ্যান্ডবুকের ওপরের বাক্সে সেটা দেখা যায়।

### Upload to storage · আপলোড থেকে গুদাম
আপলোড হওয়া ফাইল ঠিক জায়গায় গেল কি না, কপি হলো কি না, কোথাও আটকাল কি না।

**প্রতি সপ্তাহে:** কত ফাইল এল, কত আটকাল, কেন।

### Training sets · ট্রেনিং সেট বানানো
ভালো কেস বেছে ট্রেনিংয়ের ফাইল বানাবেন। নকল আর পরীক্ষার প্রশ্ন বাদ দেবেন। যে কেউ আবার বানালে যেন হুবহু একই হয়।

**প্রতি সপ্তাহে:** সেটে কত কেস, কত বাদ, কোন নিয়মে।

### Sources and licences · উৎস ও অনুমতি
সত্যিকারের বাংলা আর ইংরেজি পাতা জোগাড় করবেন, লাইসেন্স মেলাবেন, ব্যক্তিগত তথ্য মুছে পরিষ্কার করবেন।

**প্রতি সপ্তাহে:** নতুন কত পাতা, কোন উৎস, কোনটা নেওয়া যায়নি।

## AI কী করে, আপনি কী ঠিক করেন
AI পাইপলাইনের কোড লিখবে। ডেটা যেন না হারায়, সেটা মানুষের দায়।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Operations-কে।
- **কাজ করবেন:** Engineering & Research-এর Machine Learning Engineer (আপনার training set নেন), AI Evaluation Engineer (তাঁদের পরিষ্কার পরীক্ষা-সেট লাগে, যা কখনো training-এ ঢোকে না), Platform Engineer (storage, database, server), Security (কে কোন ডেটা পড়তে পারে)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. রিপোজিটরির ADR 0013, 0017, 0018 আর 0019, আর Training পেজের নির্দেশনা পড়ুন।
3. Head of Operations-এর কাছ থেকে পড়ার অনুমতি নিন, আর গত সপ্তাহের training set তার frozen policy থেকে নিজে বানান। প্রকাশিতটার সঙ্গে হুবহু মিলতে হবে (একই কেস সংখ্যা আর hash)।
4. ৫০টা কেস পড়ুন, যাতে জানেন ডেটা দেখতে কেমন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। health alert আর upload diagnostics দেখুন।
2. রাতের job-গুলো দেখুন: storage-এ offload, vault copy, backup, hash sweep। কোনো job ফেইল হলে নতুন কাজের আগে সেটা ঠিক করুন।
3. pipeline-এ কাজ: একবারে একটা বদল, টেস্টসহ, ছোট commit-এ।
4. কোনো set বানালে তার policy, কোডের সংস্করণ, কেস সংখ্যা আর hash লিখে রাখুন।
5. প্রতিটা নতুন set-এ sealed পরীক্ষার প্রশ্নের সঙ্গে মিল আছে কি না দেখুন।

## প্রতি সপ্তাহে জমা
- কয়টা set বানালেন, policy, সংখ্যা আর hash-সহ।
- pipeline-এ কী বদলালেন, কী ঠিক হলো।
- ডেটায় কোনো সমস্যা (পুনরাবৃত্তি, ভাঙা ফাইল, leak) আর কীভাবে সামলালেন।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| রাতে কোনো job ফেইল | log দেখুন, কারণ ঠিক করুন, আবার চালান, ops log-এ এক লাইন লিখুন। |
| training ডেটায় পরীক্ষার প্রশ্ন পাওয়া গেল | release থামান। সেদিনই Head of Operations আর AI Evaluation Engineer-কে জানান। |
| archive-এ ব্যক্তিগত তথ্য পাওয়া গেল | Head of Operations আর Security-কে জানান। "পরে দেখব" বলে কোথাও কপি করবেন না। |
| ডেটা মুছতে হবে | শুধু লিখিত অনুমোদনে, শুধু নাম ধরে বলা জিনিস, আর backup থাকার পরে। কখনো একসঙ্গে অনেক কিছু না। |

## কখনো না
- প্রকাশিত training set বদলানো। নতুন সংস্করণ বানান।
- production database-এ ভারী মাপজোখ চালানো।
- কোড, notebook বা চ্যাটে secret রাখা।
- একসঙ্গে অনেক কিছু মুছে ফেলা।

## কাজ ভালো হচ্ছে কি না
- অন্য কেউ প্রতিটা set আবার বানালে একই hash পান।
- বেশির ভাগ দিন রাতের job সবুজ, আর লাল হলে এক কর্মদিবসে ঠিক হয়।
- কোনো পরীক্ষার প্রশ্ন কখনো training set-এ পৌঁছায় না।

# শেখার বই

ভাষা-মডেলের জন্য data engineering মানে software engineering, তার সঙ্গে database, আর "খারাপ ডেটা" দেখতে কেমন তা চেনার চোখ। মডেল বানানোর চেয়ে গণিত কম লাগে, তবে hashing আর sampling জানতেই হবে।

## ধাপ ১: প্রোগ্রামিং, shell আর Git (সপ্তাহ ১–৪)
- **Python** ভালোভাবে: function, class, generator, ফাইল, JSON Lines, error সামলানো, `pytest` দিয়ে টেস্ট। [Python tutorial](https://docs.python.org/3/tutorial/), [MIT 6.0001](https://ocw.mit.edu/courses/6-0001-introduction-to-computer-science-and-programming-in-python-fall-2016/)
- **Shell আর Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git বই](https://git-scm.com/book/en/v2)
- **Unicode:** code point, UTF-8, normalisation (NFC), বাংলা লেখা কেন ভাঙে। [বাংলা লিপির Unicode চার্ট](https://www.unicode.org/charts/PDF/U0980.pdf)

**শেষে দেখাবেন:** টেস্টসহ একটা script, যা corpus ZIP পড়ে লেখাকে NFC-তে আনে আর JSON Lines লেখে।

## ধাপ ২: database আর ডেটার ফরম্যাট (সপ্তাহ ৫–১০)
- **SQL:** select, join, group by, window function, index, transaction। [SQLBolt](https://sqlbolt.com/), [PostgreSQL tutorial (অফিসিয়াল)](https://www.postgresql.org/docs/current/tutorial.html)
- **database ভেতরে কীভাবে কাজ করে:** [CMU 15-445 Database Systems (Andy Pavlo), ভিডিও](https://15445.courses.cs.cmu.edu/): storage, index, query plan, concurrency।
- **কলামভিত্তিক ডেটা:** Parquet, Arrow, আর কেন বিশ্লেষণে এগুলো দ্রুত। [Apache Parquet docs](https://parquet.apache.org/docs/), [DuckDB docs](https://duckdb.org/docs/), [Polars user guide](https://docs.pola.rs/)
- **Pipeline:** job, retry, idempotence (দুবার চালালেও একই ফল)। [DataTalksClub Data Engineering Zoomcamp](https://github.com/DataTalksClub/data-engineering-zoomcamp) (ফ্রি, ভিডিওসহ)

**শেষে দেখাবেন:** আমাদের কেসের Parquet export-এর ওপর একটা DuckDB query, যা behaviour, বিষয় আর মাস ধরে কেস গোনে, এক মিনিটের কমে।

## ধাপ ৩: ভাষা-মডেলের ডেটা (সপ্তাহ ১১–১৮)

### যে গণিত লাগবে
- Hash function আর collision; কেন SHA-256 আঙুলের ছাপ হিসেবে নিরাপদ।
- সেটের মিল: Jaccard; Jaccard-এর অনুমান হিসেবে MinHash; প্রায়-একই লেখা খুঁজতে locality-sensitive hashing। আমাদের templated-work gate (ADR 0019) এটাই ব্যবহার করে।
- Sampling: এলোমেলো আর stratified নমুনা; নমুনা থেকে ভুলের হার অনুমান।
- এগুলোর জন্য মৌলিক সম্ভাবনা: [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **বই (ফ্রি):** [Mining of Massive Datasets (Leskovec, Rajaraman, Ullman)](http://www.mmds.org/), অধ্যায় ৩ (similar items, MinHash, LSH)। সাইটে ভিডিও লেকচারের লিংক আছে।

### টুল
- [Hugging Face datatrove](https://github.com/huggingface/datatrove): বড় মাপে filter, dedup আর tokenise।
- Tokenizer বাংলার সঙ্গে কী করে: [Andrej Karpathy, "Let's build the GPT Tokenizer"](https://www.youtube.com/watch?v=zduSFxRajkE)
- [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1), dataset আর tokenizer-এর অধ্যায়।

**শেষে দেখাবেন:** MinHash দিয়ে এক মাসের আপলোডের প্রায়-একই কেসের রিপোর্ট, সঙ্গে ৫০ জোড়া হাতে পড়ে মাপা যে কয়টা সত্যিই পুনরাবৃত্তি।

## ধাপ ৪: দক্ষ (মাস ৫–৬ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Datasheets for Datasets (2018)](https://arxiv.org/abs/1803.09010): প্রতিটা ডেটাসেটের নিজের সম্পর্কে কী বলা উচিত।
2. [Deduplicating Training Data Makes Language Models Better (2021)](https://arxiv.org/abs/2107.06499): পুনরাবৃত্তি কেন ক্ষতি করে আর কীভাবে খুঁজতে হয়।
3. [Documenting Large Webtext Corpora: C4 (2021)](https://arxiv.org/abs/2104.08758): বড় ওয়েব corpus-এ কী লুকিয়ে থাকে।
4. [The Pile (2020)](https://arxiv.org/abs/2101.00027): অনেক উৎস মিলিয়ে corpus বানানো।
5. [CCNet (2019)](https://arxiv.org/abs/1911.00359): অনেক ভাষায় ভাষা চেনা আর মান ধরে filter।
6. [RefinedWeb (2023)](https://arxiv.org/abs/2306.01116) আর [FineWeb (2024)](https://arxiv.org/abs/2406.17557): filter-এর সিদ্ধান্ত কীভাবে মডেলের মান বদলায়।
7. [Dolma (2024)](https://arxiv.org/abs/2402.00159): পুরো টুলসহ একটা open corpus।
8. [SemDeDup (2023)](https://arxiv.org/abs/2303.09540): শুধু লেখা না, অর্থ ধরে পুনরাবৃত্তি সরানো।
9. [DataComp-LM (2024)](https://arxiv.org/abs/2406.11794): training স্থির রেখে ডেটার সিদ্ধান্ত পরীক্ষা।
10. [Scaling Data-Constrained Language Models (2023)](https://arxiv.org/abs/2305.16264) আর [Chinchilla (2022)](https://arxiv.org/abs/2203.15556): নির্দিষ্ট আকারের মডেলের কত ডেটা লাগে, আর ডেটা পুনরাবৃত্তির দাম কত।
11. [Textbooks Are All You Need (2023)](https://arxiv.org/abs/2306.11644): অল্প কিন্তু উঁচু মানের ডেটা দিয়ে শক্তিশালী ছোট মডেল।

**শেষে দেখাবেন:** পেপার ১-এর ছক মেনে আমাদের এখনকার training set-এর datasheet: সংখ্যা, উৎস, জানা ঘাটতি আর dedup-এর পদ্ধতি, বাংলা আর ইংরেজিতে।
