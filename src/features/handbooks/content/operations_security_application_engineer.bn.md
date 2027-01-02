---
title: Application Security Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
আমাদের মতো কোম্পানির ওপর বেশির ভাগ আক্রমণ আসে application দিয়ে: বাদ পড়া একটা access check, screening না হওয়া একটা upload, file ফাঁস করা একটা link, কখনো মেয়াদ না ফুরানো একটা key। আপনি আমাদের website, server function, command-line tool আর app-এ এই ফাঁকগুলো পরীক্ষা করবেন, আর engineer-দের সঙ্গে কাজ করবেন যতক্ষণ না প্রতিটা বন্ধ হয় আর একটা পরীক্ষা দিয়ে ঢাকা পড়ে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Security Team-কে।
- **কাজ করবেন:** Engineering & Research-এর Quality & Release Engineer আর Full-Stack Engineer, Penetration Tester, Platform Engineer।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. নিরাপত্তা audit-এর নোট আর `scripts/lib/`-এর যে check upload, key আর access পাহারা দেয় সেগুলো পড়ুন।
3. staging আর আমাদের command-line tool সাজান; একজন সাধারণ মেম্বার যে সব কাজ ডাকতে পারেন তার তালিকা বানান।
4. staging-এ এর তিনটা কাজে access-control-এর ভুল পরীক্ষা করুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। access, upload, file বা key ছোঁয় এমন নতুন বদল review করুন।
2. শুধু staging-এ, অনুমোদিত পরিধির ভেতরে পরীক্ষা করুন।
3. প্রতিটা কাজ চেষ্টা করুন ভুল ব্যবহারকারী হিসেবে, session ছাড়া, মেয়াদ ফুরানো key দিয়ে, আর খুব বড় বা ভাঙা input দিয়ে।
4. প্রতিটা সমস্যা লিখুন আবার ঘটানোর ধাপ, প্রভাব আর প্রস্তাবিত সমাধানসহ।
5. ঠিক হলে সমাধান যাচাই করুন আর একটা automatic check চান।

## প্রতি সপ্তাহে জমা
- গুরুত্ব আর আবার ঘটানোর ধাপসহ পাওয়া সমস্যা।
- যাচাই করা সমাধান।
- আপনার পাওয়া সমস্যার কারণে যোগ হওয়া automatic check।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| এক মেম্বার অন্যের ডেটা পড়তে পারেন | উচ্চ গুরুত্ব; সঙ্গে সঙ্গে Head of Security Team আর সংশ্লিষ্ট engineer-কে জানান। |
| কোনো upload screening এড়িয়ে যায় | জানান, আর দেখুন আসল upload একই পথ ব্যবহার করেছে কি না। |
| সমাধান শুধু আপনার হুবহু পরীক্ষাটা আটকায় | রকমফের পরীক্ষা করুন; কারণের সমাধান চান। |
| সমস্যা বাইরের কোনো library-তে | আমরা আক্রান্ত কি না দেখুন; update করুন বা আলাদা করুন। |

## কখনো না
- লিখিত অনুমোদন ছাড়া production পরীক্ষা।
- পরীক্ষার সময় পাওয়া আসল মেম্বারদের ডেটা পড়া বা রাখা।
- যাঁরা ঠিক করছেন তাঁদের বাইরে বন্ধ না হওয়া ফাঁক প্রকাশ।

## কাজ ভালো হচ্ছে কি না
- access-control আর upload-এর ফাঁক release-এর আগে ধরা পড়ে।
- বন্ধ করা প্রতিটা ফাঁকের এমন check আছে যা তাকে ফিরতে দেয় না।
- engineer-রা নকশা আগেই আপনাকে দেখাতে চান।

# শেখার বই

## ধাপ ১: ভাঙার আগে বানানো (সপ্তাহ ১–৮)
- **Web:** [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn), [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **TypeScript, Python, SQL:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html), [Python tutorial](https://docs.python.org/3/tutorial/), [PostgreSQL documentation](https://www.postgresql.org/docs/current/)
- **Shell আর Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**শেষে দেখাবেন:** sign-in আর file upload-সহ নিজের বানানো একটা ছোট web app।

## ধাপ ২: web নিরাপত্তা (সপ্তাহ ৯–১৮)
- **কোর্স:** [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/)
- **Lab:** [PortSwigger Web Security Academy](https://portswigger.net/web-security): access control, authentication, file upload, injection, SSRF-এর সব apprentice আর practitioner lab।
- **মানদণ্ড:** [OWASP Top 10](https://owasp.org/www-project-top-ten/), [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/)
- **গণিত:** token আর password-এর entropy, আন্দাজে মেলার সম্ভাবনা, সময়-ভিত্তিক code কেন মেয়াদ ফুরায়।

**শেষে দেখাবেন:** Web Security Academy-র ৫০টা lab সমাধান, আর ধাপ ১-এর নিজের app পরীক্ষা করে ঠিক করা।

## ধাপ ৩: আমাদের stack (সপ্তাহ ১৯–২৮)
- PostgreSQL আর Supabase-এ row level security; signed URL; API key আর তার পরিধি; ZIP আর file পড়ার ঝুঁকি।
- **Systems নিরাপত্তা:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)

**শেষে দেখাবেন:** staging-এ আমাদের একটা feature-এর access-control review, পাওয়া সমস্যা, সমাধান আর check-সহ।

## ধাপ ৪: দক্ষ (মাস ৭–১২ ও পরে)
- Threat modelling, বড় মাপে নিরাপদ code review, parser fuzzing।
- AI feature: [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/), [Indirect Prompt Injection (2023)](https://arxiv.org/abs/2302.12173)

**শেষে দেখাবেন:** আমাদের workspace-এর একটা বড় অংশের পূর্ণ নিরাপত্তা review, threat model, পাওয়া সমস্যা, যাচাই করা সমাধান আর check-সহ। Head of Security Team পর্যালোচনা করবেন।
