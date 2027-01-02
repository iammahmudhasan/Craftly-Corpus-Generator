---
title: Peer-to-Peer Network Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
মানুষ নিজের কম্পিউটারের শক্তি Craftly Cloud-কে ধার দেন। সেই মেশিনগুলো আসে যায়, কোনোটা ধীর কোনোটা দ্রুত, কোনোটা ভুল উত্তরও দিতে পারে। আপনি এমন network বানান যা তবু সৎ কাজ শেষ করে, আর যিনি মেশিন দিচ্ছেন তাঁর কোনো ক্ষতি করে না।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Engineering & Research-কে।
- **কাজ করবেন:** Applied AI Researcher (কী প্রশিক্ষণ হচ্ছে), Operations-এর Distributed Systems Engineer, Security দল, Community Manager যাঁরা contributor-দের কথা শোনেন।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. একটা কাজ coordinator থেকে contributor হয়ে কীভাবে ফেরে, আঁকুন।
3. নিজের কম্পিউটার দিয়ে contributor হিসেবে network-এ যোগ দিন।
4. কাজের মাঝখানে একজন contributor চলে গেলে কী হয় লিখুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। Coordinator, যুক্ত মেশিন আর ব্যর্থ কাজ দেখুন।
2. প্রতিটা বদল আগে ছোট পরীক্ষার network-এ চালান।
3. আগে-পরে মাপুন: শেষ হওয়া কাজ, হারানো কাজ, traffic।
4. Contributor-রা কী জানালেন পড়ুন, সমাধান বা কারণ দিয়ে উত্তর দিন।

## প্রতি সপ্তাহে জমা
- কত মেশিন অংশ নিল, কত কাজ শেষ, কত হারাল।
- ভুল বা সন্দেহজনক ফল, আর কীভাবে ধরা পড়ল।
- পরের version-এ contributor কী বদল দেখবেন।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| একসঙ্গে অনেক মেশিন চলে গেছে | আগে আমাদের শেষ বদল আর coordinator দেখুন, তারপর contributor-দের। |
| দুই মেশিনের ফল আলাদা | তৃতীয় একটাকে দিয়ে হিসাব করান, তিনটা উত্তরই রাখুন। |
| একজন বললেন তাঁর কম্পিউটার ধীর হয়ে গেছে | অন্য প্রমাণ না পাওয়া পর্যন্ত আমাদের দোষ ধরুন। |
| Coordinator restart করতে হবে | অবস্থা সংরক্ষণ করুন, সবাইকে জানান, কম ব্যস্ত সময় বাছুন। |

## কখনো না
- কাজের যা দরকার তার বেশি contributor বা তাঁর কম্পিউটারের তথ্য নেওয়া।
- এসেছে বলেই কোনো ফল বিশ্বাস করা।
- সব মেশিন একসঙ্গে update করা।
- অনুমতি ছাড়া চালু coordinator restart করা।

## কাজ ভালো হচ্ছে কি না
- মেশিন চলে গেলেও কাজ টিকে থাকে।
- ভুল ফল ব্যবহারের আগেই ধরা পড়ে।
- Contributor-রা থাকেন, অন্যদেরও আনেন।

# শেখার বই

## ধাপ ১: কথা বলে এমন program (সপ্তাহ ১–৬)
- [Go tour](https://go.dev/tour/) বা [The Rust Programming Language](https://doc.rust-lang.org/book/)
- [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/): process, memory, ফাইল।
- **Network:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)

**শেষে দেখাবেন:** তিন কম্পিউটারে তিনটা program, যারা কাজের তালিকা ভাগ করে আর একটা বন্ধ হলেও চলে।

## ধাপ ২: যখন কিছু নষ্ট হয় (সপ্তাহ ৭–১৬)
- [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/)
- [In Search of an Understandable Consensus Algorithm, Raft](https://raft.github.io/raft.pdf)
- [Dynamo (2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- হিসাব করুন: প্রতি ঘণ্টায় দশটার একটা মেশিন চলে গেলে একটা কাজ কতবার দুবার দিতে হবে?

**শেষে দেখাবেন:** একটা ছোট কাজের সারি, যা এলোমেলোভাবে মেশিন বন্ধ করলেও কিছু হারায় না।

## ধাপ ৩: অনেক কম্পিউটারে শেখানো (সপ্তাহ ১৭–২৮)
- [Distributed Deep Learning in Open Collaborations (2021)](https://arxiv.org/abs/2106.10207)
- [SWARM Parallelism (2023)](https://arxiv.org/abs/2301.11913)
- [Petals (2022)](https://arxiv.org/abs/2209.01188)
- [DiLoCo (2023)](https://arxiv.org/abs/2311.08105)

**শেষে দেখাবেন:** অন্তত তিনটা সাধারণ কম্পিউটারে প্রশিক্ষণ দেওয়া একটা ছোট model, এক কম্পিউটারের সঙ্গে তুলনাসহ।

## ধাপ ৪: বিশ্বাস (মাস ৮–১২ ও পরে)
- [Byzantine-Tolerant Machine Learning (2017)](https://arxiv.org/abs/1703.02757)
- ফল যাচাই, প্রতি মেশিনের সীমা, সই করা update, গোপনীয়তা।

**শেষে দেখাবেন:** এমন একটা পরীক্ষার network যেখানে কিছু মেশিন মিথ্যা বলে, আর কত মিথ্যা ধরা পড়ল তার সংখ্যা।
