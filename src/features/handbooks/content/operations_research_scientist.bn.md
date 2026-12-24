---
title: Research Scientist
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
ভাষা-মডেলের বেশির ভাগ open গবেষণা হয় ইংরেজিতে, আর এমন hardware-এ যা আমাদের নেই। কাউকে প্রশ্ন করতে হবে, এই ফলগুলোর কোনটা বাংলায়, কম বাজেটে আর অনেক বাড়িতে ছড়ানো কম্পিউটারে খাটে, আর উত্তর দিতে হবে মত দিয়ে না, পরীক্ষা দিয়ে। আপনি প্রশ্ন বাছবেন, পরিষ্কার উত্তর দেয় এমন ছোট পরীক্ষা চালাবেন, আর এমনভাবে লিখবেন যাতে Model দল সেটা কাজে লাগাতে পারে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Research Lab-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Research Lab-এর অন্য গবেষক, Model দল (তারা আপনার ফল ব্যবহার করে), AI Evaluation Engineer আর Benchmark & Evaluation Researcher (ফল কীভাবে মাপা হয়), Data দল (corpus কী দেখাতে পারে আর কী পারে না)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. Research Lab-এর শেষ তিনটা লেখা আর খোলা প্রশ্নের তালিকা পড়ুন।
3. ওই লেখাগুলোর একটা থেকে একটা figure ছোট মডেলে আবার বানান।
4. এক পাতা লিখুন: আমাদের জন্য জরুরি মনে হয় এমন একটা প্রশ্ন, কেন, আর সবচেয়ে ছোট কোন পরীক্ষা তার উত্তর দেবে।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। চলমান পরীক্ষা দেখুন।
2. কিছু চালানোর আগে hypothesis আর প্রত্যাশিত ফল লিখুন।
3. যে সবচেয়ে ছোট পরীক্ষা আপনাকে ভুল প্রমাণ করতে পারে, সেটা চালান। একবারে একটা জিনিস বদলান।
4. একাধিক seed দিয়ে আবার চালান; শুধু সেরা run না, ছড়ানোটা জানান।
5. lab log-এ লিখুন: প্রশ্ন, setup, ফল, এর মানে কী, পরে কী চেষ্টা করবেন।

## প্রতি সপ্তাহে জমা
- কোন কোন পরীক্ষা চালালেন, প্রতিটার log আর code commit-সহ।
- একটা ছোট নোট: এক সপ্তাহ আগে যা জানতাম না, এখন কী জানি।
- প্রতি দুই মাসে একটা পূর্ণ লেখা, যা একজন Model engineer আপনাকে না জিজ্ঞেস করেই অনুসরণ করতে পারেন।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| ফল অবিশ্বাস্য রকম ভালো | আগে bug বা পরীক্ষা-ডেটা ফাঁস খুঁজুন। অন্য seed আর নতুন পরীক্ষা-সেটে আবার চালান। |
| পরীক্ষায় হাতে থাকা compute-এর চেয়ে বেশি লাগে | প্রশ্নের একটা ছোট রূপ খুঁজুন। না থাকলে যুক্তি লিখে Team Lead-কে বলুন। |
| কোনো paper-এর দাবি আবার পাওয়া যাচ্ছে না | ঠিক কী করেছেন লিখে সবাইকে জানান; যত্ন করে পাওয়া নেতিবাচক ফলও ফল। |
| দুজন একই compute চান | Model দলের কোন উত্তর আগে দরকার, সেটা দেখে Team Lead ঠিক করবেন। |

## কখনো না
- একটা run-কে আবিষ্কার বলে জানানো।
- পরীক্ষা-সেটে tuning।
- অন্যের ধারণা বা কোড নিজের বলে দেখানো; উৎস লিখুন।
- Team Lead-এর অনুমতি ছাড়া অপ্রকাশিত ফল কোম্পানির বাইরে দেওয়া।

## কাজ ভালো হচ্ছে কি না
- আপনার লেখার কারণে Model দল কিছু বদলায়।
- অন্য একজন গবেষক আপনার log থেকে ফলটা আবার বানাতে পারেন।
- আপনার প্রশ্নগুলো আমাদের সমস্যা নিয়ে, শুধু এই মাসে কী জনপ্রিয় তা নিয়ে না।

# শেখার বই

Research scientist-এর এতটা গণিত লাগে যাতে এই ক্ষেত্রের যেকোনো paper পড়া যায়, এতটা engineering যাতে নিজের পরীক্ষা নিজে চালানো যায়, আর নিজের ফলকেই আগে সন্দেহ করার অভ্যাস।

## ধাপ ১: প্রোগ্রামিং আর গবেষণার টুল (সপ্তাহ ১–৬)
- **Python, Git আর shell:** [Python tutorial](https://docs.python.org/3/tutorial/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **PyTorch:** [PyTorch tutorials](https://pytorch.org/tutorials/)
- **কীভাবে paper পড়তে হয়:** [S. Keshav, How to Read a Paper](https://www.cs.princeton.edu/courses/archive/fall10/cos597B/papers/howtoread-keshav.pdf): তিন ধাপে পড়ার পদ্ধতি।
- **কীভাবে training চালাতে হয়:** [Andrej Karpathy, A Recipe for Training Neural Networks](http://karpathy.github.io/2019/04/25/recipe/)

**শেষে দেখাবেন:** তিন ধাপের পদ্ধতিতে পড়া একটা paper, আর এক পাতার সারাংশ: দাবি, প্রমাণ, কী নেই।

## ধাপ ২: গণিত (সপ্তাহ ৭–১৮)
- **রৈখিক বীজগণিত:** [MIT 18.06 (Gilbert Strang)](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **ক্যালকুলাস আর optimisation:** gradient, chain rule, SGD আর Adam। [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **সম্ভাবনা আর পরিসংখ্যান:** distribution, estimation, confidence interval, hypothesis test, কেন একটা run প্রায় কিছুই প্রমাণ করে না। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Information theory:** entropy, cross-entropy, perplexity, KL divergence।
- **বই (ফ্রি):** [Mathematics for Machine Learning](https://mml-book.github.io/)

**শেষে দেখাবেন:** আপনার একটা পরীক্ষায় দুই মডেলের পার্থক্যের confidence interval, হাতে বের করা আর কোডে যাচাই করা।

## ধাপ ৩: deep learning আর ভাষা-মডেল (সপ্তাহ ১৯–৩০)
- **ভিডিও কোর্স:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), পুরোটা।
- **বই (ফ্রি):** [Dive into Deep Learning](https://d2l.ai/)
- **কোর্স:** [Stanford CS224N](https://web.stanford.edu/class/cs224n/) (ভাষা আর transformer), [Stanford CS336](https://stanford-cs336.github.io/) (শুরু থেকে ভাষা-মডেল)।

**শেষে দেখাবেন:** বাংলা লেখায় শুরু থেকে train করা একটা ছোট GPT, আর একটা সিদ্ধান্তের (যেমন tokenizer-এর আকার) তিনটা setting আর কয়েকটা seed-এ ছোট গবেষণা।

## ধাপ ৪: গবেষণা (মাস ৮–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762)
2. [Language Models are Few-Shot Learners (GPT-3, 2020)](https://arxiv.org/abs/2005.14165)
3. [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361) আর [Chinchilla (2022)](https://arxiv.org/abs/2203.15556)
4. [Pythia (2023)](https://arxiv.org/abs/2304.01373): training নিয়ে গবেষণার জন্য বানানো মডেলের সারি।
5. [OLMo (2024)](https://arxiv.org/abs/2402.00838): ডেটা আর কোডসহ পুরোপুরি open মডেল।
6. [Distributed Deep Learning in Open Collaborations (2021)](https://arxiv.org/abs/2106.10207): স্বেচ্ছাসেবকেরা মিলে একটা বাংলা মডেল (sahajBERT) train করেছিলেন।
7. [Aya Model (2024)](https://arxiv.org/abs/2402.07827): ১০১ ভাষায় instruction tuning।
8. [The Belebele Benchmark (2023)](https://arxiv.org/abs/2308.16884): বাংলাসহ ১২২টা ভাষারূপে পড়ে বোঝার পরীক্ষা।
9. [Adding Error Bars to Evals (2024)](https://arxiv.org/abs/2411.00640): সৎভাবে ফল জানানো।

**শেষে দেখাবেন:** Team Lead-এর সম্মতি পাওয়া একটা প্রশ্নে পূর্ণ গবেষণা-লেখা: প্রশ্ন, আগের কাজ, পদ্ধতি, error-সহ ফল, কী কাজ করেনি, আর Model দলের কী করা উচিত। শেয়ার করার আগে অন্য দুজন গবেষক পর্যালোচনা করবেন।
