---
title: AI Model Security Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
কেউ chat করার অনেক আগেই একটা মডেল আক্রান্ত হতে পারে। training ডেটায় বিষ মেশানো যায়, weight চুরি বা বদলানো যায়, মডেল ব্যক্তিগত লেখা মুখস্থ করে ফাঁস করতে পারে, আর training-এ সাহায্য করা মেশিন খারাপ update পাঠাতে পারে। আপনি আমাদের মডেলের পুরো জীবন রক্ষা করবেন: যে ডেটা ঢোকে, training, রাখা weight, আর চালু হওয়ার পরের মডেল।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Security Team-কে।
- **কাজ করবেন:** AI Red Team Engineer (আচরণের ওপর আক্রমণ), Data দল (ডেটা কোথা থেকে আসে আর কীভাবে যাচাই হয়), Engineering & Research-এর Machine Learning Engineer, Peer-to-Peer Network Engineer (অবিশ্বস্ত মেশিন), Platform Engineer (weight কোথায় রাখা)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. আজ ডেটা কীভাবে training-এ পৌঁছায় তার মানচিত্র বানান: উৎস, যাচাই, রাখা, কে কী বদলাতে পারে।
3. মডেলের weight আর checkpoint কোথায় রাখা, আর কে পড়তে বা লিখতে পারে, তার মানচিত্র বানান।
4. এই পথে সবচেয়ে সম্ভাব্য পাঁচটা আক্রমণ লিখুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। ডেটা আর weight-এর access log দেখুন।
2. data pipeline আর training setup-এর বদলে নতুন আক্রমণের পথ আছে কি না review করুন।
3. প্রতিরক্ষা পরীক্ষা করুন: ক্ষতিহীন চিহ্ন দেওয়া নমুনা রেখে দেখুন filter ধরে কি না; দেখুন অনুমতি ছাড়া weight পড়া যায় না।
4. মুখস্থ করা মাপুন: মডেল training-এর বিরল লেখা হুবহু বলে কি না।
5. গুরুত্ব আর প্রস্তাবিত সমাধানসহ পাওয়া সমস্যা লিখুন।

## প্রতি সপ্তাহে জমা
- ডেটা, training আর weight-এ পাওয়া সমস্যা, গুরুত্বসহ।
- চালানো পরীক্ষা আর তার ফল।
- ডেটা আর weight-এর access-এ বদল, আর কেন।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| কোনো ডেটা-উৎসে বিষ থাকতে পারে | আলাদা করে রাখুন, কোন run এটা ব্যবহার করেছে খুঁজুন, Machine Learning Engineer-দের জানান। |
| মডেল training-এর ব্যক্তিগত লেখা হুবহু বলে | সঙ্গে সঙ্গে জানান; উৎস ডেটা খুঁজে সরান; আবার পরীক্ষা করুন। |
| অপ্রত্যাশিত কেউ weight পড়েছে | incident হিসেবে ধরুন; Head of Security Team-কে জানান। |
| কোনো মেশিন অদ্ভুত training update পাঠায় | বাদ দিন, প্রমাণ রাখুন, অন্যগুলো যাচাই করুন। |

## কখনো না
- weight বা কাঁচা training ডেটায় বিস্তৃত access দেওয়া।
- অজানা উৎসের ডেটায় train করা।
- তদন্তের সময় ব্যক্তিগত ডেটা কপি করা; সবচেয়ে ছোট নমুনায় কাজ করুন।

## কাজ ভালো হচ্ছে কি না
- training ডেটার প্রতিটা অংশ কোথা থেকে এল আমরা জানি।
- weight নিরাপদে রাখা আর প্রতিটা access log করা।
- মুখস্থ করা আর বিষ মেশানো মাপা হয়, ধরে নেওয়া হয় না।

# শেখার বই

## ধাপ ১: ভিত্তি (সপ্তাহ ১–৮)
- **Python, PyTorch, Linux:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **মডেল কীভাবে train হয়:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html)
- **Systems নিরাপত্তা:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)

**শেষে দেখাবেন:** আপনার train করা একটা ছোট মডেল, আর প্রক্রিয়ার যেখানে যেখানে আক্রমণকারী হস্তক্ষেপ করতে পারে তার তালিকা।

## ধাপ ২: গণিত (সপ্তাহ ৯–১৮)
- **সম্ভাবনা আর পরিসংখ্যান:** hypothesis test, ভুয়া ধনাত্মক, membership পরীক্ষায় কেন যত্নের baseline লাগে। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **রৈখিক বীজগণিত আর optimisation:** gradient কীভাবে মডেল সরায়, আর অল্প কয়েকটা খারাপ নমুনা কীভাবে অনেক সরাতে পারে। [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- **Cryptography:** hash, signature, আর একটা file বদলায়নি কীভাবে প্রমাণ করা যায়। [A Graduate Course in Applied Cryptography (Boneh ও Shoup)](https://toc.cryptobook.us/)
- **Robust পরিসংখ্যান:** median, trimmed mean, আর এগুলো কেন খারাপ input ঠেকায়।

**শেষে দেখাবেন:** একটা পরীক্ষা যা দেখায় ছোট মডেল রাখা লেখাগুলো মুখস্থ করেছে কি না, ভুয়া ধনাত্মকের হারসহ।

## ধাপ ৩: মডেলের ওপর আক্রমণ (সপ্তাহ ১৯–৩০)
- **কাঠামো:** [MITRE ATLAS](https://atlas.mitre.org/), [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/)
- **গবেষণাপত্র:** [Membership Inference Attacks against Machine Learning Models (2016)](https://arxiv.org/abs/1610.05820), [Extracting Training Data from Large Language Models (2020)](https://arxiv.org/abs/2012.07805), [Poisoning Web-Scale Training Datasets is Practical (2023)](https://arxiv.org/abs/2302.10149)

**শেষে দেখাবেন:** sandbox-এ একটা ছোট মডেলে বিষ মেশানোর পরীক্ষা: কতগুলো খারাপ নমুনা লাগল, আর কোন প্রতিরক্ষা সেগুলো ধরল।

## ধাপ ৪: দক্ষ (মাস ৮–১২ ও পরে)
- অবিশ্বস্ত মেশিনে training: [Byzantine-Tolerant Machine Learning (2017)](https://arxiv.org/abs/1703.02757)
- লুকানো আচরণ: [Sleeper Agents (2024)](https://arxiv.org/abs/2401.05566)
- সরবরাহ-শৃঙ্খল: মডেল আর ডেটায় সই করা, প্রতিটা কোথা থেকে এল রেকর্ড রাখা।

**শেষে দেখাবেন:** আমাদের মডেল pipeline-এর, ডেটা থেকে চালু weight পর্যন্ত, লিখিত নিরাপত্তা নকশা, প্রধান আক্রমণের পরীক্ষাসহ। Head of Security Team আর Machine Learning Engineer-রা পর্যালোচনা করবেন।
