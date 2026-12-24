---
title: Backend Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
আমাদের workspace-এর প্রতিটা upload, review, chat message আর notification যায় database, server function আর file storage দিয়ে। backend ধীর বা ভুল হলে শত শত মেম্বার তাঁদের কাজ বা ভরসা হারান। আপনি এই অংশটা ঠিক, দ্রুত আর নিরাপদ রাখবেন, আর খেয়াল রাখবেন সময় হলে যেন এটা আমাদের নিজেদের মেশিনে সরানো যায়।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Software Engineering-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Frontend Engineer (যে পর্দাগুলো আপনাকে ডাকে), DevOps & Infrastructure Engineer (যেখানে চলে), Security Engineer আর Security দল (access ছোঁয় এমন প্রতিটা বদল), Data দল (corpus file কীভাবে রাখা আর যাচাই হয়)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. repository-র AGENTS.md, `docs/decisions/`-এর সিদ্ধান্তগুলো, আর একটা feature-এর database migration শুরু থেকে শেষ পড়ুন।
3. `scripts/local-staging/` থেকে local database চালু করে পুরো check চালান।
4. একটা ছোট, আসল সমস্যা ঠিক করে review করান।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। health alert আর নতুন diagnostics দেখুন।
2. কিছু বদলানোর আগে এখন কীভাবে চলে পড়ুন: migration, row rule আর যে function এটা ব্যবহার করে।
3. সমস্যা মেটায় এমন সবচেয়ে ছোট বদল করুন। migration দুবার চালালেও নিরাপদ থাকতে হবে।
4. আগে local-এ check চালান, তারপর staging-এ পরীক্ষা। production-এ কখনো পরীক্ষা না।
5. commit-এ লিখুন কী বদলাল আর কেন, আর একই commit-এ docs ঠিক করুন।

## প্রতি সপ্তাহে জমা
- merge হওয়া বদল, প্রতিটার check পাস করা।
- যে diagnostics আর alert বন্ধ করলেন, আর প্রতিটার কারণ।
- পাওয়া একটা ধীর query বা ঝুঁকির rule, তার পরিকল্পনাসহ।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| চাপে একটা function ধীর | staging-এ বাস্তবের মতো ডেটা দিয়ে মাপুন; index যোগ করুন বা query বদলান; আন্দাজে না। |
| কোনো row rule অন্যের ডেটা পড়তে দিতে পারে | থামুন, Security Engineer-কে জানান, আর সবকিছুর আগে এটা ঠিক করুন। |
| staging-এ migration মাঝপথে ব্যর্থ | দুবার চালানোর মতো নিরাপদ করুন; staging পরিষ্কার হলেই production পাবে। |
| বাইরের কোনো service বন্ধ | পরিষ্কার বার্তা দেখান, ব্যবহারকারীর কাজ রাখুন, পরে আবার চেষ্টা করুন; কোনো upload হারাবে না। |

## কখনো না
- production database-এ পরীক্ষা বা ভারী মাপজোক।
- CEO-র লিখিত অনুমতি ছাড়া production ডেটা মোছা, বা একসঙ্গে অনেক row মোছা।
- কোড, log বা commit-এ secret রাখা।
- encrypted chat-এর লেখা পড়া, log করা বা রাখা।

## কাজ ভালো হচ্ছে কি না
- মেম্বাররা কাজ হারান না, আর ভুল কম ও ব্যাখ্যা করা।
- মেম্বার বাড়লেও পাতা দ্রুত থাকে।
- প্রতিটা বদলের পেছনে একটা commit, একটা check আর একটা কারণ খুঁজে পাওয়া যায়।

# শেখার বই

## ধাপ ১: প্রোগ্রামিং আর web (সপ্তাহ ১–৬)
- **TypeScript আর JavaScript:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- **HTTP কীভাবে চলে:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Shell, Git, editor:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git বই](https://git-scm.com/book/en/v2)

**শেষে দেখাবেন:** TypeScript-এ test-সহ একটা ছোট HTTP API, নিজের কম্পিউটারে চালু।

## ধাপ ২: database (সপ্তাহ ৭–১৬)
- **SQL আর PostgreSQL:** [PostgreSQL documentation](https://www.postgresql.org/docs/current/): tutorial, তারপর index, transaction আর row security।
- **ভিডিও কোর্স:** [CMU 15-445 Database Systems](https://15445.courses.cs.cmu.edu/): database কীভাবে ডেটা রাখে, index ব্যবহার করে, query চালায় আর transaction নিরাপদ রাখে।
- **আমাদের platform:** [Supabase documentation](https://supabase.com/docs): auth, row level security, edge function, storage।
- **গণিত:** set আর relation (join কী), scan বনাম index-এর খরচ (logarithm), চাপ আন্দাজ করতে row গোনা।

**শেষে দেখাবেন:** row rule-সহ একটা ছোট feature-এর schema, পরীক্ষা করা যে এক ব্যবহারকারী অন্যের row পড়তে পারেন না, আর মূল query-র index-এর আগে ও পরে `EXPLAIN`।

## ধাপ ৩: systems আর নিরাপত্তা (সপ্তাহ ১৭–২৮)
- **Distributed systems:** [MIT 6.5840](https://pdos.csail.mit.edu/6.824/): প্রথম অর্ধেক (RPC, fault tolerance, replication)।
- **নিরাপত্তা:** [OWASP Top 10](https://owasp.org/www-project-top-ten/), [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/) (লেকচারের ভিডিও আছে)।
- **নির্ভরযোগ্যতা:** [Google SRE বই](https://sre.google/sre-book/table-of-contents/): monitoring, alerting আর অতিরিক্ত চাপ সামলানোর অধ্যায়।

**শেষে দেখাবেন:** staging-এ আমাদের একটা function-এর load test আর রিপোর্ট: কোথায় ধীর হলো, কেন, আর কী দিয়ে ঠিক হলো।

## ধাপ ৪: দক্ষ (মাস ৮–১২ ও পরে)
- একসঙ্গে অনেক মেম্বারের জন্য নকশা: queue, backpressure, idempotent write, retry।
- ডেটা না হারিয়ে cloud provider থেকে নিজেদের মেশিনে service সরানো।
- পড়বেন: [Dynamo paper (Amazon, 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf), [MapReduce (Google, 2004)](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/), আর Martin Kleppmann-এর বই *Designing Data-Intensive Applications*।

**শেষে দেখাবেন:** আমাদের backend-এর একটা অংশ নিজেদের মেশিনে চালানোর লিখিত নকশা, সরানোর পরিকল্পনা, ব্যর্থতার ঘটনা আর প্রতিটা কীভাবে পরীক্ষা হবে তাসহ। Team Lead আর একজন DevOps engineer পর্যালোচনা করবেন।
