---
title: Cloud & Infrastructure Security Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
আমাদের ডেটা আজ hosting provider-দের কাছে থাকে, পরে থাকবে নিজেদের মেশিনে। একটা ভুল storage setting, অতিরিক্ত ক্ষমতার একটা token বা একটা খোলা port একসঙ্গে সবকিছু উন্মুক্ত করে দিতে পারে। আপনি infrastructure সুরক্ষিত রাখবেন: account, token, storage bucket, network, backup, আর শিগগিরই নিজেদের চালানো মেশিন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Security Team-কে।
- **কাজ করবেন:** Platform Engineer (যাঁরা বানান আর চালান), Full-Stack Engineer, Incident Response, মূল account যাঁদের হাতে সেই নেতৃত্ব।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. আমরা যে সব বাইরের service ব্যবহার করি, কার access আছে, কোন token আছে আর প্রতিটা কী করতে পারে, তার তালিকা বানান।
3. storage setting দেখুন: কোন bucket public, কোনটা তালাবদ্ধ, কোনটায় versioning আছে।
4. দেখুন backup encrypted, restore করা যায়, আর মূল ডেটা থেকে আলাদা জায়গায় রাখা।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। provider-দের access log আর alert দেখুন।
2. infrastructure-এর বদল প্রয়োগের আগে review করুন।
3. প্রতিটা token আর account-কে যতটুকু দরকার ততটুকু ক্ষমতা আর মেয়াদের তারিখ দিন।
4. যা বন্ধ থাকার কথা তা বন্ধ কি না বাইরে থেকে, কোনো পরিচয়পত্র ছাড়া পরীক্ষা করুন।
5. কী দেখলেন, পেলেন আর বদলালেন লিখুন।

## প্রতি সপ্তাহে জমা
- access-এ বদল আর প্রতিটার কারণ।
- ভুল পাওয়া আর ঠিক করা setting।
- নিজেদের মেশিন সুরক্ষার অগ্রগতি।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| কোনো token log, chat বা repository-তে দেখা যায় | সঙ্গে সঙ্গে বাতিল করুন, নতুন দিন, কীভাবে সেখানে গেল খুঁজুন। |
| ভুল করে কোনো bucket public | বন্ধ করুন, access log-এ download হয়েছে কি না দেখুন, Head of Security Team-কে জানান। |
| কেউ "এক মিনিটের জন্য" admin access চান | তার বদলে সংকীর্ণ, সময়-সীমিত অনুমতি দিন, আর log রাখুন। |
| provider সন্দেহজনক sign-in জানায় | incident হিসেবে ধরুন; পরিচয়পত্র বদলান। |

## কখনো না
- chat বা document-এ account-এর password বা token শেয়ার।
- কোনো admin account-এ দুই ধাপের যাচাই বন্ধ করা।
- CEO-র লিখিত অনুমতি ছাড়া bucket, backup বা ডেটা মোছা।

## কাজ ভালো হচ্ছে কি না
- কোনো token বা account-এর প্রয়োজনের বেশি ক্ষমতা নেই।
- যা public হওয়ার কথা না, তা public না।
- আমরা backup থেকে restore করতে পারি আর তা প্রমাণ করেছি।

# শেখার বই

## ধাপ ১: systems আর network (সপ্তাহ ১–৮)
- **Linux আর shell:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/)
- **Networking:** IP, DNS, TCP, TLS, firewall। [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **Container:** [Docker: Get started](https://docs.docker.com/get-started/)

**শেষে দেখাবেন:** Bandit-এর সব level সমাধান, আর আপনার শক্ত করা একটা Linux server, ধাপগুলো লেখা।

## ধাপ ২: cloud আর পরিচয় (সপ্তাহ ৯–১৮)
- পরিচয় আর access: role, ন্যূনতম ক্ষমতা, স্বল্পমেয়াদি পরিচয়পত্র, দুই ধাপের যাচাই।
- Storage-এর নিরাপত্তা: public বনাম private, signed URL, versioning, object lock।
- **মানদণ্ড:** [CIS Benchmarks](https://www.cisecurity.org/cis-benchmarks), [CIS Critical Security Controls](https://www.cisecurity.org/controls)
- **গণিত:** key-এর দৈর্ঘ্য আর আন্দাজে মেলাতে কত সময় লাগে, অনেক token-এর একটা এক বছরে ফাঁস হওয়ার সম্ভাবনা।

**শেষে দেখাবেন:** আমাদের বাইরের service-এর access review, অতিরিক্ত ক্ষমতার প্রতিটা token কমানো।

## ধাপ ৩: infrastructure রক্ষা (সপ্তাহ ১৯–৩০)
- **কোর্স:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **কাঠামো:** [NIST Cybersecurity Framework 2.0](https://www.nist.gov/cyberframework), [MITRE ATT&CK](https://attack.mitre.org/): cloud-এর কৌশল।
- **নির্ভরযোগ্যতা:** [Google SRE বই](https://sre.google/sre-book/table-of-contents/): monitoring আর alerting।

**শেষে দেখাবেন:** আমাদের storage আর account-এ অস্বাভাবিক access-এর monitoring আর alert, একটা কৃত্রিম ঘটনা দিয়ে পরীক্ষা করা।

## ধাপ ৪: দক্ষ (মাস ৮–১২ ও পরে)
- নিজেদের মেশিন নিরাপদে চালানো: ভৌত নিরাপত্তা, network আলাদা করা, disk encryption, secure boot, অন্য জায়গায় backup।
- `docs/runbooks/`-এ আমাদের self-hosting runbook।

**শেষে দেখাবেন:** দরজা থেকে disk পর্যন্ত আমাদের নিজেদের মেশিনের নিরাপত্তা নকশা। Head of Security Team আর Platform Engineer-রা পর্যালোচনা করবেন।
