---
title: Security Operations Analyst
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
কেউ না দেখলে alert-এর কোনো দাম নেই। দেখার মানুষটা আপনি: sign-in, ব্যর্থ upload, key-র ব্যবহার আর ব্যবস্থার অবস্থা দেখবেন, সাধারণ থেকে সন্দেহজনক আলাদা করবেন, আর আগেভাগে সতর্ক করবেন। বেশির ভাগ দিন গুরুতর কিছু পাবেন না। যেদিন পাবেন, সেদিন প্রতিটা মিনিট দামি।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Security Team-কে।
- **কাজ করবেন:** Defensive Security Expert (যিনি alert নকশা করেন), Incident Response (যাঁরা আসল incident হাতে নেন), Threat Intelligence, Platform Engineer, আর account-এর প্রশ্ন কোনো মানুষকে নিয়ে হলে HR।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. alert আর diagnostics কোথায় দেখা যায়, কোনটার মানে কী, শিখুন।
3. এক সপ্তাহের স্বাভাবিক কাজ দেখে লিখুন স্বাভাবিক কেমন: কোন সময়ে, কত পরিমাণে, কোন ভুলগুলো সাধারণ।
4. একজন সহকর্মীর সঙ্গে দশটা পুরোনো alert দেখুন: কোনগুলো আসল ছিল, আর কীভাবে বোঝা গেল?

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। আগের জনের রেখে যাওয়া নোট পড়ুন।
2. গুরুত্বের ক্রমে নতুন alert দেখুন।
3. প্রতিটায়: কী ঘটেছে, কোন account বা ব্যবস্থায়, এটা কি প্রত্যাশিত, কাছাকাছি সময়ে আর কী ঘটেছে?
4. কারণ লিখে বন্ধ করুন, অথবা যা জানেন সব দিয়ে Incident Response-এর হাতে দিন।
5. পরের জনের জন্য নোট লিখুন: কী খোলা, কীসে চোখ রাখতে হবে।

## প্রতি সপ্তাহে জমা
- দেখা alert, আর তার কতগুলো আসল।
- যে নিয়মগুলো বেশি বাজে, উদাহরণসহ, Defensive Security Expert-এর জন্য।
- অস্বাভাবিক কিছু যা কোনো alert ধরেনি।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| এক account-এ অনেক ব্যর্থ sign-in | এরপর কোনোটা সফল হয়েছে কি না দেখুন; হলে সঙ্গে সঙ্গে Incident Response-কে ডাকুন। |
| কোনো key অদ্ভুত জায়গা থেকে বা স্বাভাবিকের চেয়ে অনেক বেশি ব্যবহার হচ্ছে | Incident Response-কে দিন, তাঁরা বাতিল করতে পারেন। |
| একই ভুয়া alert দশমবার | উপেক্ষা করতে শুরু করবেন না; ঠিক করতে পাঠান। |
| গুরুতর কি না নিশ্চিত না | জানান। ভুল সতর্কতায় কয়েক মিনিট যায়, না জানালে সব যেতে পারে। |

## কখনো না
- লিখিত কারণ ছাড়া alert বন্ধ করা।
- মেম্বারের ব্যক্তিগত জীবন বা ব্যক্তিগত বার্তা ঘাঁটা।
- সন্দেহ যাচাই করতে কারও account-এ sign in করা।

## কাজ ভালো হচ্ছে কি না
- alert দ্রুত দেখা হয়, আর প্রতিটার কারণ লেখা থাকে।
- আসল সমস্যা আগেভাগে জানানো হয়।
- নোট পড়ে পরের জন কিছু জিজ্ঞেস না করেই শুরু করতে পারেন।

# শেখার বই

## ধাপ ১: ভিত্তি (সপ্তাহ ১–৮)
- **Linux, shell, networking:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/), [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **HTTP আর status code:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **log খোঁজার SQL:** [PostgreSQL tutorial](https://www.postgresql.org/docs/current/tutorial.html)

**শেষে দেখাবেন:** অনুশীলনের একটা log থেকে দশটা প্রশ্নের উত্তর, প্রতিটার query-সহ।

## ধাপ ২: আক্রমণ পড়া (সপ্তাহ ৯–১৮)
- **আক্রমণকারীর আচরণ:** [MITRE ATT&CK](https://attack.mitre.org/): initial access, credential access, persistence, exfiltration।
- **Network traffic:** [Wireshark documentation](https://www.wireshark.org/docs/)
- **অনুশীলন:** [picoCTF](https://picoctf.org/): forensics-এর সমস্যা।

**শেষে দেখাবেন:** অনুশীলনের ২০টা alert-এর লিখিত বিচার, আপনার সিদ্ধান্ত আর কারণসহ।

## ধাপ ৩: alert-এর গণিত (সপ্তাহ ১৯–২৬)
- **Conditional probability আর Bayes-এর নিয়ম:** ১০,০০০ ঘটনায় ১টা আক্রমণ হলে, আর নিয়ম ৯৯% সঠিক হলে, তার বেশির ভাগ alert তবু ভুয়া। হাতে হিসাব করে দেখুন। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Precision, recall আর threshold:** নিয়ম শান্ত করলে কী হারান।
- **Baseline:** গড়, median, ছড়ানো, আর রাত ৩টায় কোনটা অস্বাভাবিক।

**শেষে দেখাবেন:** আমাদের বেশি বাজে এমন একটা নিয়মের সংখ্যাসহ বিশ্লেষণ, আর আরও ভালো একটা threshold-এর প্রস্তাব।

## ধাপ ৪: দক্ষ (মাস ৭–১২ ও পরে)
- **সাড়া দেওয়া:** [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- বিচারের প্রথম প্রশ্নগুলো ছোট Python script দিয়ে স্বয়ংক্রিয় করা: [Python tutorial](https://docs.python.org/3/tutorial/)
- Hunting: alert থেকে না, আক্রমণকারী নিয়ে একটা ধারণা থেকে খোঁজা শুরু করা।

**শেষে দেখাবেন:** আমাদের সবচেয়ে সাধারণ দশটা alert বিচারের নির্দেশিকা, যা নতুন একজন analyst মেনে চলতে পারেন। Head of Security Team পর্যালোচনা করবেন।
