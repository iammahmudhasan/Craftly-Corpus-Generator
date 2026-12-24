---
title: Distributed Systems Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
আমাদের কাজ একসঙ্গে অনেক মেশিনে চলে: server, storage, শক্তি ধার দেওয়া মেম্বারদের কম্পিউটার, আর পরে আমাদের নিজেদের মেশিন। মেশিন বিকল হয়, network ধীর হয়, বার্তা দুবার বা দেরিতে আসে। আপনি সেই অংশগুলো বানাবেন যা তবুও পুরো ব্যবস্থা ঠিক রাখে: job queue, মেশিনের মধ্যে সমন্বয়, ডেটা না হারানো storage, আর কিছু ভাঙলে ফিরে আসার উপায়।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Software Engineering-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Backend আর DevOps Engineer, Research Lab-এর Distributed Computing Researcher (নতুন পদ্ধতি, যা আপনি চালু ব্যবস্থায় বদলান), Inference & Serving আর Pre-training Engineer (আপনার ব্যবস্থা যে job চালায়), Security দল (যে মেশিনকে বিশ্বাস করা যায় না)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. upload, storage offload আর নির্ধারিত job আজ কীভাবে চলে, সিদ্ধান্তের লেখা আর কোড থেকে পড়ুন।
3. অংশগুলো আর তাদের মধ্যের বার্তা এঁকে ফেলুন; যেখানে ব্যর্থতায় কাজ হারাতে বা দুবার হতে পারে, প্রতিটা চিহ্নিত করুন।
4. একটা ছোট, আসল সমস্যা ঠিক করে review করান।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। queue, ব্যর্থ job আর alert দেখুন।
2. প্রতিটা বদলে লিখুন প্রতিটা ধাপে মেশিন মারা গেলে, বা বার্তা হারালে বা দুবার গেলে কী হয়।
3. প্রতিটা operation বারবার চালালেও নিরাপদ (idempotent) আর প্রতিটা job আবার শুরু করা যায় এমন করুন।
4. staging-এ ইচ্ছা করে ব্যর্থতা ঘটিয়ে পরীক্ষা করুন: process মেরে ফেলুন, network কাটুন, ধীর করুন।
5. log-এ লিখুন কী বদলালেন, কী পরীক্ষা করলেন আর কী পেলেন।

## প্রতি সপ্তাহে জমা
- merge হওয়া বদল, তাদের ঢাকা ব্যর্থতার পরীক্ষাসহ।
- incident আর তাদের কারণ।
- আমাদের অংশগুলো একে অপরের সঙ্গে কথা বলার একটা দুর্বলতা, পরিকল্পনাসহ।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| একটা job দুবার চলল | দ্বিতীয়বার কেন সম্ভব হলো খুঁজুন; job-কে idempotent করুন। |
| queue বাড়তেই থাকে | ধীর consumer খুঁজুন; মেশিন বাড়ানোর আগে backpressure যোগ করুন। |
| দুই মেশিন অবস্থা নিয়ে একমত না | কোনটা সত্যের উৎস ঠিক করুন; দুটোকে কখনো ইচ্ছেমতো লিখতে দেবেন না। |
| মেম্বারের মেশিন অদ্ভুত ফল দেয় | বিশ্বাস করবেন না; যাচাই করুন, আর রেকর্ড রাখুন। |

## কখনো না
- ধরে নেওয়া যে network নির্ভরযোগ্য বা ঘড়িগুলো মেলে।
- ইচ্ছা করে ব্যর্থতা ঘটানোর পরীক্ষা ছাড়া সমন্বয়ের কোড চালু করা।
- সম্মতি ছাড়া মেম্বারদের মেশিনে job চালানো।

## কাজ ভালো হচ্ছে কি না
- মেশিন বিকল হলেও কাজ হারায় না বা নষ্ট হয় না।
- বন্ধ হওয়ার পরও queue খালি হয় আর job শেষ হয়।
- প্রতিটা অংশ ব্যর্থ হলে কী করে, তা লেখা আর পরীক্ষা করা।

# শেখার বই

## ধাপ ১: প্রোগ্রামিং আর systems (সপ্তাহ ১–৮)
- **TypeScript, Python, আর একটা systems ভাষা (Go বা Rust):** [Go tour](https://go.dev/tour/), [The Rust Programming Language](https://doc.rust-lang.org/book/)
- **Operating system:** [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/): process, thread, concurrency।
- **Shell আর Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**শেষে দেখাবেন:** worker-সহ একটা ছোট job queue, যা job-এর মাঝখানে worker মেরে ফেললেও টিকে থাকে।

## ধাপ ২: তত্ত্ব (সপ্তাহ ৯–১৮)
- **কোর্স:** [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/): লেকচার আর Raft-সহ সব lab।
- **সময় আর ক্রম:** [Lamport, Time, Clocks, and the Ordering of Events in a Distributed System (1978)](https://www.microsoft.com/en-us/research/publication/time-clocks-ordering-events-distributed-system/)
- **Consensus:** [In Search of an Understandable Consensus Algorithm, Raft](https://raft.github.io/raft.pdf)
- **গণিত:** অনেক মেশিনে ব্যর্থতার সম্ভাবনা, quorum আর কেন সংখ্যাগরিষ্ঠ অংশ একে অপরকে ছোঁয়, logical clock, queue-এর মূল কথা (Little's law)।

**শেষে দেখাবেন:** 6.5840-এর lab থেকে Raft, সব test পাস করা, আর এক পাতায় ব্যাখ্যা: সংখ্যাগরিষ্ঠ quorum কেন সিদ্ধান্ত নিরাপদ রাখে।

## ধাপ ৩: storage আর আসল ব্যবস্থা (সপ্তাহ ১৯–৩০)
- **Database:** [CMU 15-445 Database Systems](https://15445.courses.cs.cmu.edu/): logging, recovery, concurrency control।
- **গবেষণাপত্র:** [Dynamo (2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf), [MapReduce (2004)](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/), [The Google File System (2003)](https://research.google/pubs/the-google-file-system/)
- **বই:** Martin Kleppmann-এর *Designing Data-Intensive Applications*।

**শেষে দেখাবেন:** আমাদের একটা ব্যবস্থার লিখিত ব্যর্থতা-বিশ্লেষণ: প্রতিটা ব্যর্থতা, এখন কী হয়, কী হওয়া উচিত, আর সবচেয়ে বিপজ্জনক তিনটার পরীক্ষা।

## ধাপ ৪: দক্ষ (মাস ৯–১২ ও পরে)
- অনির্ভরযোগ্য মেশিন জুড়ে training আর serving: [SWARM Parallelism (2023)](https://arxiv.org/abs/2301.11913), [Petals (2022)](https://arxiv.org/abs/2209.01188), [DiLoCo (2023)](https://arxiv.org/abs/2311.08105)
- যে মেশিন মিথ্যা বলতে পারে: [Byzantine-Tolerant Machine Learning (2017)](https://arxiv.org/abs/1703.02757)
- নির্ভরযোগ্যতার চর্চা: [Google SRE বই](https://sre.google/sre-book/table-of-contents/)

**শেষে দেখাবেন:** যাওয়া-আসা করা মেশিন জুড়ে job চালানোর একটা নকশা, staging-এ বানানো আর পরীক্ষিত, ব্যর্থতার পরীক্ষা আর Team Lead ও একজন Distributed Computing Researcher-এর পর্যালোচনাসহ।
