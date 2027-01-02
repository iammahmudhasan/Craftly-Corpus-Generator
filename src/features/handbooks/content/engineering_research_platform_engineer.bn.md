---
title: Platform Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
ওয়ার্কস্পেস, তার database আর ফাইল ভাড়া করা service থেকে আমাদের নিজেদের Mac mini-তে যাচ্ছে। আপনি সেই সরানো প্রস্তুত করেন, তারপর platform চালু রাখেন: মেশিন, database, backup, update, আর কিছু ভুল হলে ফেরার পথ।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Engineering & Research-কে।
- **কাজ করবেন:** Full-Stack Engineer (কী প্রকাশ হচ্ছে), Operations-এর DevOps & Infrastructure Engineer (কোন মেশিন কে চালান ঠিক করুন), Security দল।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. `docs/runbooks/move-to-m6.md` আর backup runbook পড়ুন।
3. শেষ backup একটা খালি database-এ restore করে সারির সংখ্যা মেলান।
4. সবচেয়ে বড় মেশিনটা এখনই নষ্ট হলে কী কী থামবে তালিকা করুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। Alert, খালি জায়গা আর শেষ backup দেখুন।
2. পরিকল্পিত কাজ আগে কপিতে, তারপর চালু system-এ।
3. প্রতিটা বদল লিখুন: কী, কেন, কীভাবে ফেরা যাবে।
4. হাতে করতে হয় এমন একটা কাজ সহজ করুন।

## প্রতি সপ্তাহে জমা
- কতক্ষণ বন্ধ ছিল, backup, আর শেষ restore-এর ফল।
- Database আর disk কত বাড়ছে, কবে ভরবে।
- নিজেদের মেশিনে সরানোর অগ্রগতি।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| Disk ৮০%-এর বেশি ভরা | কী বাড়ছে খুঁজুন। কিছু মোছার আগে জিজ্ঞেস করুন। |
| বিদ্যুৎ বা ইন্টারনেট নেই | Runbook মানুন, Head-কে জানান, পরে ডেটা মিলিয়ে দেখুন। |
| একটা update অপেক্ষায় | Backup নিন, কপিতে চালান, কম ব্যস্ত সময় বাছুন, তারপর update। |
| কপি আর চালু system আলাদা আচরণ করছে | কারণ না জানা পর্যন্ত সরানো থামান। |

## কখনো না
- কপিকে চালু system-এর ফাইল, key বা notification-এর সঙ্গে জোড়া।
- লিখিত অনুমতি ছাড়া ডেটা বা backup মোছা।
- তাড়াতাড়ি হবে বলে ইন্টারনেটে port খোলা।

## কাজ ভালো হচ্ছে কি না
- এই মাসে একটা backup restore করে দেখা হয়েছে।
- Restart হলে কাউকে লাগে না।
- অন্য কেউ runbook দেখে সবকিছু আবার দাঁড় করাতে পারেন।

# শেখার বই

## ধাপ ১: মেশিন আর network (সপ্তাহ ১–৬)
- [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **Network:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- macOS আর Linux-এ service, permission, disk আর log।

**শেষে দেখাবেন:** এমন একটা মেশিন যা প্লাগ খুলে আবার লাগালে নিজেই একটা ছোট website চালু করে।

## ধাপ ২: Database আর container (সপ্তাহ ৭–১৪)
- [Docker: Get started](https://docs.docker.com/get-started/)
- [PostgreSQL documentation](https://www.postgresql.org/docs/current/): backup, restore, index, replication।
- [Supabase documentation](https://supabase.com/docs)

**শেষে দেখাবেন:** নিজের কম্পিউটারে অনুশীলনের ডেটাসহ পুরো একটা Supabase, backup থেকে ফেরানো।

## ধাপ ৩: নির্ভরযোগ্যতা (সপ্তাহ ১৫–২৬)
- [Google SRE book](https://sre.google/sre-book/table-of-contents/)
- [Prometheus documentation](https://prometheus.io/docs/introduction/overview/)
- হিসাব করুন: মাসে ৯৯.৯% মানে প্রায় ৪৩ মিনিট বন্ধ।

**শেষে দেখাবেন:** মহড়ায় মানুষ টের পাওয়ার আগেই বাজে এমন alert, আর লিখিত রিপোর্ট।

## ধাপ ৪: কিছু না হারিয়ে সরানো (মাস ৭–১২ ও পরে)
- অল্প সময় বন্ধ রেখে database সরানো, দুই দিক মেলানো, কখন ফিরতে হবে ঠিক করা।
- [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/)

**শেষে দেখাবেন:** ওয়ার্কস্পেস সরানোর একটা মহড়া, সময় মেপে, প্রতিটা সংখ্যা মিলিয়ে।
