---
title: Security Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
বিশেষায়িত Security দল পরীক্ষা করে, নজর রাখে আর সাড়া দেয়। আপনি Software Engineering-এর ভেতরে থেকে নিশ্চিত করবেন যে আমরা যা বানাই তা শুরু থেকেই নিরাপদ: sign-in আর দুই ধাপের যাচাই, database-এর row rule, encrypted chat আর call, secret, আর প্রতিটা নতুন feature-এর নকশা। release-এর পর ফাঁক বন্ধ করতে, ফাঁক না খোলার চেয়ে অনেক বেশি খরচ।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Software Engineering-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Software Engineering-এর প্রত্যেক engineer (আপনি তাঁদের বদল review করেন), Security দল (Application Security, Penetration Tester, Incident Response), DevOps (secret আর infrastructure)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. নিরাপত্তার সিদ্ধান্তের লেখাগুলো পড়ুন: sign-in, দুই ধাপের যাচাই, chat encryption, upload screening, key।
3. `scripts/lib/`-এর নিরাপত্তা check পড়ুন আর চালান।
4. সাম্প্রতিক একটা বদল নিরাপত্তার দিক থেকে review করে যা পেলেন লিখুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। নিরাপত্তার alert আর dependency-র নতুন সতর্কতা পড়ুন।
2. sign-in, access rule, encryption, upload বা secret ছোঁয় এমন বদল merge-এর আগে review করুন।
3. প্রতিটা নতুন feature-এ জিজ্ঞেস করুন: কে এটা ডাকতে পারে, কী দিয়ে, আর কী পর্যন্ত পৌঁছাতে পারে?
4. বন্ধ করা প্রতিটা ফাঁককে automatic check বানান, যাতে আর ফিরে না আসে।
5. কী review করলেন আর কী পেলেন লিখুন।

## প্রতি সপ্তাহে জমা
- review করা বদল আর পাওয়া সমস্যা।
- যোগ করা নতুন automatic check।
- জানা ঝুঁকির অবস্থা: খোলা, বন্ধ, মেনে নেওয়া (আর কে মেনে নিলেন)।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| কোনো বদল নিরাপত্তা দুর্বল করে | আটকান, কেন বলুন, নিরাপদ পথ খুঁজতে সাহায্য করুন। |
| production-এ ফাঁক পেলেন | সঙ্গে সঙ্গে Head of Security Team আর Team Lead-কে জানান; প্রকাশ্যে বলার আগে নীরবে ঠিক করুন। |
| কোনো dependency-তে জানা দুর্বলতা | আমরা আক্রান্ত কি না দেখুন; সেই সপ্তাহেই update বা বিকল্প ব্যবস্থা। |
| কেউ সুবিধার জন্য দুই ধাপের যাচাই বন্ধ করতে বলেন | না। admin ক্ষমতায় এটা সবসময় লাগবে। |

## কখনো না
- feature সহজ করতে encryption বা access rule দুর্বল করা।
- লিখিত অনুমতি ছাড়া production-এর বিরুদ্ধে পরীক্ষা।
- কারও encrypted বার্তার লেখা পড়া।
- যাঁদের ঠিক করতে হবে তাঁদের বাইরে বন্ধ না হওয়া ফাঁক নিয়ে কথা বলা।

## কাজ ভালো হচ্ছে কি না
- ফাঁক review-তে ধরা পড়ে, আক্রমণকারী খুঁজে পাওয়ার আগে।
- বন্ধ হওয়া প্রতিটা সমস্যার automatic check আছে।
- engineer-রা শেষ হওয়া কোড নিয়ে দেরিতে না, নকশা নিয়ে আগেই আপনার কাছে আসেন।

# শেখার বই

## ধাপ ১: প্রোগ্রামিং আর web (সপ্তাহ ১–৮)
- **TypeScript, Python, SQL:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html), [Python tutorial](https://docs.python.org/3/tutorial/), [PostgreSQL documentation](https://www.postgresql.org/docs/current/)
- **Web কীভাবে চলে:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Shell আর Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**শেষে দেখাবেন:** আপনার বানানো sign-in-সহ একটা ছোট web app, আর আক্রমণকারী এর বিরুদ্ধে কী কী চেষ্টা করতে পারে তার তালিকা।

## ধাপ ২: web আর application নিরাপত্তা (সপ্তাহ ৯–১৮)
- **কোর্স:** [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/): লেকচারের ভিডিও আছে।
- **অনুশীলন:** [PortSwigger Web Security Academy](https://portswigger.net/web-security): প্রতিটা সাধারণ web আক্রমণের ফ্রি lab।
- **মানদণ্ড:** [OWASP Top 10](https://owasp.org/www-project-top-ten/), [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/)

**শেষে দেখাবেন:** Web Security Academy-র ৩০টা lab সমাধান, আর আমাদের একটা feature-এর নিরাপত্তা review, পাওয়া সমস্যা আর সমাধানসহ।

## ধাপ ৩: cryptography আর systems নিরাপত্তা (সপ্তাহ ১৯–৩২)
- **কোর্স:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Cryptography:** [A Graduate Course in Applied Cryptography (Boneh ও Shoup), ফ্রি বই](https://toc.cryptobook.us/): encryption, signature, key exchange।
- **গণিত:** modular arithmetic, group, discrete logarithm, hash function-কে কেন collision ঠেকাতে হয়, key আন্দাজ করার সম্ভাবনা, আর post-quantum পদ্ধতি যে lattice সমস্যার ওপর দাঁড়ানো তার মূল কথা।

**শেষে দেখাবেন:** আমাদের chat encryption কীভাবে কাজ করে আর প্রতিটা অংশ কী থেকে রক্ষা করে, তার লিখিত ব্যাখ্যা, দ্বিতীয় একজন engineer-এর পর্যালোচনা করা।

## ধাপ ৪: দক্ষ (মাস ৯–১২ ও পরে)
- Post-quantum cryptography: NIST-এর মানদণ্ড (ML-KEM, ML-DSA) আর আমরা কেন এগুলো ব্যবহার করি।
- প্রতিটা নতুন feature-এর threat model।
- AI feature-এর নিরাপত্তা: [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/), [Indirect Prompt Injection (2023)](https://arxiv.org/abs/2302.12173)

**শেষে দেখাবেন:** আমাদের workspace-এর একটা বড় অংশের threat model, প্রধান ঝুঁকি, সমাধান আর automatic check-সহ। Head of Security Team পর্যালোচনা করবেন।
