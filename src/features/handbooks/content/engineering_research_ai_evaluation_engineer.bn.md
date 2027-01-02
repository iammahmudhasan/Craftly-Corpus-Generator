---
title: AI Evaluation Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
পরীক্ষা না থাকলে কেউ বলতে পারবে না Craftly Alphabet-এর নতুন সংস্করণ আগেরটার চেয়ে ভালো, নাকি শুধু আলাদা। আপনি পরীক্ষা বানাবেন, চালাবেন, আর মডেল কী পারে আর কী পারে না তা এমন সংখ্যায় জানাবেন যার ওপর ভরসা করা যায়।

## এই পদের কাজের ভাগ
এই পদের প্রত্যেকে এর একটা ভাগের দায়িত্বে থাকেন। কোনটা আপনার, আপনার chief বা head বলে দেবেন; এই হ্যান্ডবুকের ওপরের বাক্সে সেটা দেখা যায়।

### Bangla tests · বাংলার পরীক্ষা
বাংলা ভাষা, বাংলাদেশ আর রোজকার জীবনের প্রশ্ন দিয়ে মডেলের পরীক্ষা বানাবেন ও চালাবেন।

**প্রতি সপ্তাহে:** প্রতি সংস্করণের বাংলা নম্বর আর ৩টা বড় দুর্বলতা।

### Reasoning, maths and code tests · যুক্তি, অঙ্ক ও কোডের পরীক্ষা
হিসাব আর কোডের প্রশ্ন বানাবেন। কোড সত্যিই চলে কি না, চালিয়ে দেখবেন।

**প্রতি সপ্তাহে:** কোন ধরনের প্রশ্নে কত ভুল।

### Tool and source tests · টুল আর উৎসের পরীক্ষা
মডেল ঠিক টুল ডাকে কি না, উদ্ধৃতি সত্যি পাতায় আছে কি না, দরকারে থামে কি না।

**প্রতি সপ্তাহে:** ভুল টুল, ভুল উদ্ধৃতি আর ভুল "জানি না"-র হার।

### Last test before a release · ছাড়ার আগের শেষ পরীক্ষা
নতুন মডেল পুরোনোটার চেয়ে সত্যিই ভালো কি না বলবেন। পরীক্ষার প্রশ্ন ট্রেনিংয়ে ঢুকে গেছে কি না ধরবেন।

**প্রতি সপ্তাহে:** ছাড়া যাবে বা যাবে না, প্রমাণসহ।

## AI কী করে, আপনি কী ঠিক করেন
AI হাজার উত্তর মাপবে। মাপটা ঠিক কি না, মানুষ দেখবে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Engineering & Research-কে, তাঁর ওপরে Chief Technology Officer।
- **কাজ করবেন:** Machine Learning Engineer (তাঁরা train করেন, আপনি মাপেন), Applied AI Researcher (নতুন ধরনের পরীক্ষা), Operations-এর Bangla Language Data Specialist আর Data Quality Reviewer (বিশেষজ্ঞ প্রশ্ন, আর ডেটা কোথায় দুর্বল), Quality & Release Engineer (মডেল ছাড়া)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. শেষ তিনটা মডেল সংস্করণের evaluation নোট পড়ুন।
3. এখনকার পরীক্ষা-সেট এখনকার মডেলে নিজে চালান, আর শেষ রিপোর্টের স্কোর লেখা error-এর মধ্যে মিলিয়ে দেখান।
4. corpus থেকে ১০০টা কেস পড়ুন, যাতে জানেন মডেলকে কী শেখানো হয়েছে।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। নতুন মডেল সংস্করণ বা নতুন ডেটাসেট এসেছে কি না দেখুন।
2. প্রতিটা নতুন সংস্করণে নিয়মিত পরীক্ষাগুলো চালান। এক রানে কখনো পরীক্ষা আর মডেল দুটো একসঙ্গে বদলাবেন না।
3. আগের সংস্করণের সঙ্গে তুলনা করুন: স্কোর, তার standard error, আর কোন কেস ঠিক থেকে ভুল হলো।
4. ব্যর্থ উত্তরগুলো নিজে পড়ুন। বিশটা উদাহরণ না পড়ে শুধু একটা সংখ্যা কোনো ফলাফল না।
5. evaluation log-এ লিখুন: সংস্করণ, পরীক্ষা, স্কোর ± error, সবচেয়ে জরুরি তিনটা ব্যর্থতা।
6. বারবার হওয়া ব্যর্থতাকে Data দলের জন্য ডেটার অনুরোধে বদলান।

## প্রতি সপ্তাহে জমা
- পরীক্ষা করা প্রতিটা সংস্করণের স্কোর, standard error-সহ।
- সবচেয়ে বড় তিনটা দুর্বলতা, উদাহরণসহ।
- ডেটার অনুরোধ: কোন ধরনের কেস কোন দুর্বলতা সারাবে।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| স্কোর হঠাৎ অনেক বেড়ে গেল | আগে leak সন্দেহ করুন: পরীক্ষার প্রশ্ন training ডেটায় ঢুকেছে কি না দেখুন। |
| দুই সংস্করণের পার্থক্য error-এর চেয়ে কম | লিখুন "মাপার মতো পার্থক্য নেই"। |
| পরীক্ষার কোনো প্রশ্ন ভুল | ঠিক করুন, পরীক্ষার change log-এ লিখুন, পুরোনো সংস্করণগুলো আবার চালান। |
| launch-এর আগে কেউ ভালো সংখ্যা চাইছে | আসল সংখ্যাই জানান। Head of Engineering & Research-কে বলুন। |

## কখনো না
- sealed পরীক্ষার প্রশ্ন দিয়ে train করা, বা Machine Learning Engineer-দের দেখানো।
- error আর নমুনার আকার ছাড়া স্কোর জানানো।
- মডেল দিয়ে উত্তর বিচার করানো, অথচ তার কিছু রায় হাতে যাচাই না করা।

## কাজ ভালো হচ্ছে কি না
- প্রতিটা সংস্করণের রিপোর্ট দুই কর্মদিবসের মধ্যে।
- log দেখে অন্য কেউ একই স্কোর পান।
- আপনার জানানো দুর্বলতা ডেটায় পরিণত হয়, আর পরে স্কোর বাড়ে।

# শেখার বই

এই পজিশনে সত্যিকারের প্রোগ্রামিং আর সত্যিকারের পরিসংখ্যান লাগে। নিচের গণিত স্কুলের পর্যায় থেকে শুরু করে evaluation-এর পেপারে যা লাগে সেখানে যায়। ক্রমে করুন; গণিত বাদ দিলে পরের ধাপগুলো জাদুর মতো লাগবে।

## ধাপ ১: প্রোগ্রামিং আর ডেটা (সপ্তাহ ১–৪)
- **Python:** variable, function, list, dictionary, ফাইল, JSON, class। [Python tutorial (অফিসিয়াল)](https://docs.python.org/3/tutorial/), [Kaggle Learn: Python](https://www.kaggle.com/learn/python)
- **ভিডিও কোর্স:** [MIT 6.0001 Introduction to Computer Science and Programming in Python](https://ocw.mit.edu/courses/6-0001-introduction-to-computer-science-and-programming-in-python-fall-2016/)
- **ডেটা:** pandas, CSV আর JSON Lines পড়া, group করে গোনা। [Kaggle Learn: Pandas](https://www.kaggle.com/learn/pandas)
- **টুল:** shell, Git, virtual environment। [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git বই](https://git-scm.com/book/en/v2)

**শেষে দেখাবেন:** একটা script, যা আমাদের কেস পড়ে behaviour আর বিষয় ধরে গুনে একটা টেবিল দেখায়।

## ধাপ ২: গণিত (সপ্তাহ ৫–১২)

### ২ক. সম্ভাবনা
- ঘটনা, নমুনা-ক্ষেত্র, শর্তসাপেক্ষ সম্ভাবনা, Bayes-এর নিয়ম।
- Random variable, প্রত্যাশিত মান, variance; Bernoulli, binomial, normal বিন্যাস।
- বৃহৎ সংখ্যার নিয়ম আর central limit theorem: অনেকগুলো ঠিক/ভুল উত্তরের গড় কেন normal-এর মতো আচরণ করে।
- **কোর্স:** [MIT 18.05 Introduction to Probability and Statistics](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **ছবিতে শেখা:** [Seeing Theory (Brown University)](https://seeing-theory.brown.edu/)
- **ভিডিও:** [StatQuest](https://www.youtube.com/@statquest)

### ২খ. evaluation-এর পরিসংখ্যান
- গড়ের standard error; ৯৫% interval মানে গড় ± ১.৯৬ × standard error।
- একই প্রশ্নে দুই মডেলের তুলনা: paired পার্থক্য, আর কেন জোড়া করলে error কমে।
- একই document থেকে অনেক প্রশ্ন হলে clustered standard error।
- নির্দিষ্ট আকারের পার্থক্য ধরতে পরীক্ষায় কয়টা প্রশ্ন লাগে (power)।
- Bootstrap: আবার নমুনা নিয়ে error অনুমান।
- **কোর্স:** একই MIT 18.05 (পরিসংখ্যানের ইউনিট), [Khan Academy: Statistics and probability](https://www.khanacademy.org/math/statistics-probability)

### ২গ. রৈখিক বীজগণিত আর ক্যালকুলাস, machine learning-এর জন্য যতটুকু লাগে
- Vector, dot product, matrix, matrix গুণ; কেন embedding হলো vector আর মিল মাপা হয় dot product দিয়ে।
- Derivative, chain rule, gradient; "training loss কমায়" কথাটার মানে।
- Log probability, cross-entropy আর perplexity।
- **ভিডিও:** [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **ভিডিও:** [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **ভিডিও:** [3Blue1Brown, Neural Networks](https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi)
- **বই (ফ্রি):** [Mathematics for Machine Learning (Deisenroth, Faisal, Ong)](https://mml-book.github.io/): অধ্যায় ২, ৫ আর ৬।
- **আরও গভীরে:** [MIT 18.06 Linear Algebra (Gilbert Strang)](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)

**শেষে দেখাবেন:** একই ৫০০ প্রশ্নে দুই মডেলের রান নিয়ে এক পাতার ফলাফল: দুটো স্কোর ৯৫% interval-সহ, paired পার্থক্য তার interval-সহ, আর পার্থক্যটা আসল কি না।

## ধাপ ৩: ভাষা-মডেল আর evaluation-এর টুল (সপ্তাহ ১৩–১৮)
- Transformer কীভাবে লেখা তৈরি করে; sampling, temperature, কেন একই প্রশ্নে আলাদা উত্তর আসে।
- **ভিডিও কোর্স:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html): অন্তত "Let's build GPT"।
- **কোর্স:** [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)
- **আরও গভীরে:** [Stanford CS224N: Natural Language Processing with Deep Learning](https://web.stanford.edu/class/cs224n/)
- **টুল:** [EleutherAI lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness), [Inspect (UK AI Security Institute)](https://inspect.aisi.org.uk/)
- Exact match, F1, pass@k আর মডেল দিয়ে নম্বর দেওয়া; কোনটা কখন ঠিক।

**শেষে দেখাবেন:** আমাদের বাংলা পরীক্ষা-সেট এর একটা টুলে চলছে, আর রিপোর্ট এমন যে সহকর্মী এক কমান্ডে আবার চালাতে পারেন।

## ধাপ ৪: দক্ষ (মাস ৫–৬ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Adding Error Bars to Evals (Miller, 2024)](https://arxiv.org/abs/2411.00640): evaluation-এর পরিসংখ্যান। পুরোটা পড়ুন।
2. [Holistic Evaluation of Language Models (HELM, 2022)](https://arxiv.org/abs/2211.09110): একটা সংখ্যা না, অনেক কিছু মাপা।
3. [MMLU (2020)](https://arxiv.org/abs/2009.03300) আর [Global MMLU (2024)](https://arxiv.org/abs/2412.03304): একটা বিখ্যাত পরীক্ষা কীভাবে বানানো হয়েছিল, আর পরে বাংলাসহ অনেক ভাষার জন্য কীভাবে নতুন করে বানানো হলো।
4. [GSM8K (2021)](https://arxiv.org/abs/2110.14168): যাচাই করা যায় এমন উত্তরের পরীক্ষা।
5. [Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena (2023)](https://arxiv.org/abs/2306.05685) আর [Large Language Models are not Fair Evaluators (2023)](https://arxiv.org/abs/2305.17926): মডেল কখন মডেলকে নম্বর দিতে পারে, আর তার পক্ষপাত।
6. [Chatbot Arena (2024)](https://arxiv.org/abs/2403.04132): মানুষের পছন্দ দিয়ে মডেলের ক্রম।
7. [Proving Test Set Contamination in Black Box Language Models (2023)](https://arxiv.org/abs/2310.17623): ফাঁস হওয়া পরীক্ষার ডেটা খুঁজে বের করা।
8. [BIG-bench (2022)](https://arxiv.org/abs/2206.04615): অনেক মানুষের লেখা অনেক ছোট পরীক্ষা।

**শেষে দেখাবেন:** যে দুর্বলতা আপনি খুঁজে পেয়েছেন তার জন্য অন্তত ৩০০ প্রশ্নের নতুন বাংলা পরীক্ষা, সঙ্গে পেপারের ধাঁচে ছোট লেখা: কেন দরকার, কীভাবে বানানো, আমাদের মডেল আর একটা open মডেলের স্কোর error-সহ।
