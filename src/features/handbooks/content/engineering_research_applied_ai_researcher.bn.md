---
title: Applied AI Researcher
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
Operations-এর Research Lab জানতে চায় model কীভাবে শেখে। আপনি তার পরের প্রশ্ন করেন: আমাদের মানুষের জন্য, বাংলায়, আমাদের যে মেশিন আছে তাতে এটা কাজ করে কি? আপনি দ্রুত চেষ্টা করেন, সৎভাবে মাপেন, আর যা কাজ করে তা অন্যরা চালাতে পারেন এমনভাবে দেন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Engineering & Research-কে।
- **কাজ করবেন:** Operations-এর Research Lab আর Model দল, Peer-to-Peer Network Engineer, Full-Stack Engineer, AI Evaluation Engineer।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. Research Lab-এর শেষ তিনটা ফল পড়ুন, একটা সংখ্যা নিজে আবার বের করুন।
3. যে তিনটা প্রশ্নের উত্তর আমাদের কাজ বদলে দেবে, লিখুন।
4. একটা মাপ বেছে দেখুন প্রতিবার চালালে কতটা নড়ে।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। রাতে কী চলল দেখুন, শুধু score না, ভুলগুলোও।
2. একবারে একটা জিনিস বদলান।
3. পরীক্ষা শুরুর আগে প্রশ্ন আর কী আশা করছেন লিখুন।
4. কোড, setting, ডেটার version আর ফল একসঙ্গে রাখুন।

## প্রতি সপ্তাহে জমা
- প্রশ্ন, উত্তর, আর আপনি কতটা নিশ্চিত।
- কী কাজ করেনি, যাতে কেউ আবার না করেন।
- কী বানানো উচিত, কী বাদ থাকা উচিত।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| ফল অবাক করার মতো ভালো | আগে দেখুন test-এর ডেটা প্রশিক্ষণে ঢুকেছে কি না। |
| দুবার চালিয়ে দুরকম ফল | দুটোই জানান, তফাতসহ। একবারের ফল কোনো ফল না। |
| ইংরেজির চেয়ে বাংলা অনেক দুর্বল | আরও ডেটা চাওয়ার আগে পঞ্চাশটা উত্তর নিজে পড়ুন। |
| Computing-এর সময় আর নেই | ভাবুন ছোট model দিয়ে প্রশ্নটার উত্তর হয় কি না। |

## কখনো না
- Test-এর ডেটা বা sealed case দিয়ে প্রশিক্ষণ।
- শুধু সবচেয়ে ভালো ফলটা দেখানো।
- বাইরের service-এ সদস্যদের বা অপ্রকাশিত ডেটা দেওয়া।

## কাজ ভালো হচ্ছে কি না
- অন্যরা আপনার ফল আবার পান।
- একটা প্রশ্ন একটা সিদ্ধান্তে শেষ হয়।
- আপনার চেষ্টা করা কিছু রোজ ব্যবহার হচ্ছে।

# শেখার বই

## ধাপ ১: হাতিয়ার আর গণিত (সপ্তাহ ১–৮)
- [Python tutorial](https://docs.python.org/3/tutorial/) আর [PyTorch tutorials](https://pytorch.org/tutorials/)
- [MIT 18.06 Linear Algebra](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- [MIT 18.05 Introduction to Probability and Statistics](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- [S. Keshav, How to Read a Paper](https://www.cs.princeton.edu/courses/archive/fall10/cos597B/papers/howtoread-keshav.pdf)

**শেষে দেখাবেন:** একটা গবেষণাপত্রের একটা ছবি নিজে আবার বানানো, আর কী আলাদা হলো।

## ধাপ ২: ভাষার model কীভাবে কাজ করে (সপ্তাহ ৯–১৮)
- [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html)
- [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762)
- [Stanford CS224N](https://web.stanford.edu/class/cs224n/)
- [Andrej Karpathy, A Recipe for Training Neural Networks](http://karpathy.github.io/2019/04/25/recipe/)

**শেষে দেখাবেন:** নিজে প্রশিক্ষণ দেওয়া একটা ছোট ভাষার model, loss-এর রেখার ব্যাখ্যাসহ।

## ধাপ ৩: সৎভাবে মাপা (সপ্তাহ ১৯–২৮)
- [Adding Error Bars to Evals (2024)](https://arxiv.org/abs/2411.00640)
- [The Belebele Benchmark (2023)](https://arxiv.org/abs/2308.16884)
- [Aya Model (2024)](https://arxiv.org/abs/2402.07827)
- ২০০ প্রশ্নের একটা score-এর confidence interval হিসাব করুন, আর তা দিয়ে কী দাবি করা যায় না বলুন।

**শেষে দেখাবেন:** বাংলায় দুটো model-এর তুলনা, error bar আর ভুলের উদাহরণসহ।

## ধাপ ৪: ফল থেকে ব্যবহার (মাস ৮–১২ ও পরে)
- [Stanford CS336](https://stanford-cs336.github.io/)
- ছোট আর দ্রুত model, আর তাতে কী হারায়।
- এমনভাবে লেখা যাতে একজন engineer বানাতে পারেন।

**শেষে দেখাবেন:** আপনার একটা ফল ব্যবহারে আছে, আর এক মাস পরে তার মাপ।
