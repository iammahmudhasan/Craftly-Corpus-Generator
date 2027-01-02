---
title: Incident Response & Forensics Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
আজ হোক কাল হোক কিছু একটা ভুল হবে: চুরি হওয়া password, ফাঁস হওয়া token, আক্রান্ত মেশিন, কোনো মেম্বারের account দখল। তখন যা জরুরি তা হলো গতি, শান্ত থাকা আর প্রমাণ। আপনি প্রযুক্তিগত সাড়া দেওয়ার নেতৃত্ব দেবেন: ক্ষতি আটকানো, কী ঘটেছে বের করা, টেকে এমন প্রমাণ রাখা, ব্যবস্থা নিরাপদে ফেরানো, আর নিশ্চিত করা একই জিনিস দুবার ঘটতে পারবে না।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Security Team-কে।
- **কাজ করবেন:** Security Operations Analyst (যিনি সতর্ক করেন), Defensive আর Cloud Security, Platform Engineer (ব্যবস্থা ফেরানো), Data Privacy & Compliance Specialist (ব্যক্তিগত ডেটা জড়িত থাকলে), নেতৃত্ব আর CEO (সিদ্ধান্ত আর যোগাযোগ)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. incident response পরিকল্পনা, backup runbook আর আগের incident-এর লেখা পড়ুন।
3. আমাদের প্রতিটা ধরনের access কীভাবে বাতিল করতে হয় জানুন: session, key, token, provider account।
4. staging-এ একটা ঘটনা অনুশীলন করুন: ফাঁস হওয়া key, ধরা পড়া থেকে বন্ধ পর্যন্ত।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। খোলা incident আর alert দেখুন।
2. incident না থাকলে: অনুশীলন করুন, পরিকল্পনা ভালো করুন, tool আর checklist তৈরি রাখুন।
3. incident-এর সময়: আগে আটকান, তারপর তদন্ত। প্রতিটা কাজ আর সময়ের লিখিত সময়রেখা রাখুন।
4. কোনো ব্যবস্থা বদলানোর আগে প্রমাণ রক্ষা করুন: log কপি, snapshot, hash রেকর্ড।
5. প্রতিটা incident-এর পর কাউকে দোষ না দিয়ে রিপোর্ট লিখুন: কী ঘটল, কেন, আমরা কী বদলাব।

## প্রতি সপ্তাহে জমা
- সামলানো incident আর তাদের অবস্থা।
- পরিকল্পনা আর tool-এ উন্নতি।
- চালানো drill আর তা থেকে শিক্ষা।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| মেম্বারের account দখল হয়েছে | তালা দিন, সব session শেষ করুন, স্বাভাবিক recovery প্রক্রিয়ায় মেম্বারকে ফিরতে সাহায্য করুন, account দিয়ে কী করা হয়েছে দেখুন। |
| key বা token ফাঁস | সঙ্গে সঙ্গে বাতিল করুন, নতুন দিন, log-এ এর ব্যবহার খুঁজুন। |
| ব্যক্তিগত ডেটা উন্মুক্ত হয়ে থাকতে পারে | সঙ্গে সঙ্গে Head of Security Team আর privacy specialist-কে জানান; জানানোর দায়িত্ব তাঁরা সামলান। |
| কারণ জানার আগেই দ্রুত ফেরানোর চাপ | জানা-ভালো অবস্থা থেকে ফেরান; আক্রান্ত ব্যবস্থা ফিরিয়ে আনবেন না। |

## কখনো না
- রক্ষার আগে প্রমাণ নষ্ট বা বদল করা।
- তদন্তের সময় ব্যক্তিগত বার্তা পড়া; আমরা কখনো chat decrypt করি না।
- অনুমোদন ছাড়া response দলের বাইরে incident নিয়ে কথা বলা।
- রিপোর্টে মানুষকে দোষ দেওয়া; ব্যবস্থা ঠিক করুন।

## কাজ ভালো হচ্ছে কি না
- incident দ্রুত আটকানো হয় আর আবার ঘটে না।
- রিপোর্ট পরিষ্কার, সৎ, আর আসল বদল আনে।
- drill দেখায় দল জানে কী করতে হবে।

# শেখার বই

## ধাপ ১: systems (সপ্তাহ ১–৮)
- **Linux, shell, networking:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [OverTheWire Bandit](https://overthewire.org/wargames/bandit/), [Cloudflare Learning Center](https://www.cloudflare.com/learning/)
- **Log:** Linux, web server আর আমাদের provider-রা log কোথায় রাখে, আর কীভাবে খুঁজতে হয়।

**শেষে দেখাবেন:** একটা ছোট lab আক্রমণের log-এর folder থেকে কী ঘটেছিল তার সময়রেখা।

## ধাপ ২: সাড়া দেওয়া আর forensics (সপ্তাহ ৯–২০)
- **নির্দেশিকা:** [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- **আক্রমণকারীর আচরণ:** [MITRE ATT&CK](https://attack.mitre.org/)
- **অনুশীলন:** [picoCTF](https://picoctf.org/): forensics-এর সমস্যা।
- **Tool:** disk-এর জন্য [Autopsy আর The Sleuth Kit](https://www.sleuthkit.org/autopsy/), memory-র জন্য [Volatility](https://volatilityfoundation.org/), network traffic-এর জন্য [Wireshark](https://www.wireshark.org/docs/)।
- **গণিত:** hash function আর hash কেন প্রমাণ করে file বদলায়নি, timestamp আর time zone, অস্বাভাবিক কাজ খুঁজতে পরিসংখ্যানের মূল কথা।

**শেষে দেখাবেন:** অনুশীলনের একটা disk image আর memory dump-এর forensic রিপোর্ট, প্রমাণের hash আর সময়রেখাসহ।

## ধাপ ৩: systems নিরাপত্তা (সপ্তাহ ২১–৩২)
- **কোর্স:** [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- **Postmortem:** [Google SRE বই](https://sre.google/sre-book/table-of-contents/): incident আর postmortem সংস্কৃতির অধ্যায়।

**শেষে দেখাবেন:** staging-এ দলের সঙ্গে চালানো একটা পূর্ণ drill, সময়রেখা, রিপোর্ট আর করা বদলসহ।

## ধাপ ৪: দক্ষ (মাস ৯–১২ ও পরে)
- Cloud-এ incident response; বড় মাপে account দখল; AI মডেল জড়িত incident (বিষ মেশানো ডেটা, ফাঁস হওয়া weight)।
- incident-এর সময় নেতৃত্ব আর বাইরের পক্ষের সঙ্গে কাজ।

**শেষে দেখাবেন:** drill-এর পর আপনার সংশোধন করা আমাদের incident response পরিকল্পনা, সবচেয়ে সম্ভাব্য পাঁচটা incident-এর playbook-সহ। Head of Security Team আর CEO পর্যালোচনা করবেন।
