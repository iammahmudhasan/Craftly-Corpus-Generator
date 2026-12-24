---
title: Penetration Tester
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
প্রতিটা নতুন feature, release আর setting-এর বদল একটা ফাঁক খুলতে পারে। নিয়মিত, পদ্ধতিগত পরীক্ষা আক্রমণকারীর আগে এর বেশির ভাগ ধরে ফেলে। আপনি জানা ধরনের দুর্বলতার বিরুদ্ধে আমাদের ব্যবস্থা পরীক্ষা করবেন, সময়সূচি ধরে আর বড় release-এর আগে, আর এত পরিষ্কারভাবে রিপোর্ট করবেন যাতে engineer-রা প্রতিটা সমস্যা দ্রুত ঠিক করতে পারেন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Security Team-কে।
- **কাজ করবেন:** Application Security আর Cloud Security Engineer, Offensive Security Expert, আপনি যা পরীক্ষা করেন তার মালিক engineer-রা।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. কাজের নিয়ম আর শেষ পরীক্ষার রিপোর্ট পড়ুন।
3. পরীক্ষার tool আর staging-এর access সাজান।
4. checklist দিয়ে staging-এ একটা ছোট feature পরীক্ষা করে ছোট রিপোর্ট লিখুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন।
2. শুধু অনুমোদিত পরিধির জিনিস পরীক্ষা করুন, staging-এ, যদি না production পরীক্ষা লিখিতভাবে অনুমোদিত হয়।
3. checklist মেনে চলুন যাতে কিছু বাদ না যায়, তারপর checklist যা ধরে না তা খুঁজুন।
4. জানানোর আগে প্রতিটা সমস্যা দুবার নিশ্চিত করুন।
5. ধাপ, প্রমাণ, প্রভাব আর প্রস্তাবিত সমাধানসহ সমস্যা লিখুন; ঠিক হলে আবার পরীক্ষা করুন।

## প্রতি সপ্তাহে জমা
- শেষ হওয়া পরীক্ষা আর তাদের রিপোর্ট।
- গুরুত্ব ধরে পাওয়া সমস্যা।
- ঠিক হওয়া সমস্যার পুনঃপরীক্ষা।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| গুরুতর সমস্যা | সেদিনই Head of Security Team আর মালিককে জানান; পূর্ণ রিপোর্টের অপেক্ষা করবেন না। |
| নিশ্চিত না কিছু আসল সমস্যা কি না | জানানোর আগে দ্বিতীয় একজন পরীক্ষকের সঙ্গে মিলিয়ে নিন। |
| মালিক দল গুরুত্ব নিয়ে একমত না | আক্রমণের পথ ব্যাখ্যা করুন; Head of Security Team সিদ্ধান্ত নেবেন। |
| পরীক্ষা service-এ প্রভাব ফেলতে শুরু করে | সঙ্গে সঙ্গে থামুন আর মালিককে জানান। |

## কখনো না
- পরিধি বা সময়সূচির বাইরে পরীক্ষা।
- পাওয়া আসল ডেটা রাখা বা কপি করা।
- পরীক্ষার পর tool, account বা বদল রেখে যাওয়া।

## কাজ ভালো হচ্ছে কি না
- release চালুর আগে পরীক্ষা হয়।
- রিপোর্ট পরিষ্কার, আর দ্রুত সমাধান আসে।
- পুনঃপরীক্ষা দেখায় সমস্যা সত্যিই ঠিক হয়েছে।

# শেখার বই

## ধাপ ১: ভিত্তি (সপ্তাহ ১–৮)
- **Linux, networking, shell:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/), [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **Web:** [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn)
- **ছোট tool-এর জন্য Python:** [Python tutorial](https://docs.python.org/3/tutorial/)

**শেষে দেখাবেন:** Bandit-এর সব level, আর এমন একটা script যা পাতার তালিকায় নিরাপত্তার header বাদ পড়েছে কি না দেখে।

## ধাপ ২: web পরীক্ষা (সপ্তাহ ৯–২০)
- **Lab:** [PortSwigger Web Security Academy](https://portswigger.net/web-security)
- **মানদণ্ড আর checklist:** [OWASP Top 10](https://owasp.org/www-project-top-ten/), [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/)
- **অনুশীলন:** [picoCTF](https://picoctf.org/)
- **গণিত:** গুরুত্ব কীভাবে আন্দাজ করবেন (সম্ভাবনা আর প্রভাব), token-এর entropy, খোঁজার জায়গার আকার গোনা।

**শেষে দেখাবেন:** Web Security Academy-র ৬০টা lab, আর আমাদের format-এ অনুশীলনের একটা application-এর পরীক্ষা রিপোর্ট।

## ধাপ ৩: বিস্তৃত পরীক্ষা (সপ্তাহ ২১–৩২)
- **কোর্স:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Network আর cloud:** port, service, ভুল setting; [CIS Benchmarks](https://www.cisecurity.org/cis-benchmarks)
- **কোর্স:** [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/)

**শেষে দেখাবেন:** staging-এ আমাদের একটা feature-এর পূর্ণ পরীক্ষা, পাওয়া সমস্যা, সমাধান আর পুনঃপরীক্ষাসহ।

## ধাপ ৪: দক্ষ (মাস ৯–১২ ও পরে)
- AI feature পরীক্ষা: [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/)
- Desktop app আর command-line tool পরীক্ষা।

**শেষে দেখাবেন:** আমাদের workspace-এর release পরীক্ষার পরিকল্পনা, যা দল প্রতিটা বড় release-এর আগে চালায়। Head of Security Team পর্যালোচনা করবেন।
