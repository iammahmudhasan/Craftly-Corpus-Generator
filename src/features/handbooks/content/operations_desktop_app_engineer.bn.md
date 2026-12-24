---
title: Desktop App Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
আমাদের কিছু কাজ browser tab-এ চলে না: কম্পিউটারের শক্তি ধার দেওয়া, local tool চালানো, বড় file নিয়ে কাজ। তার জন্য মেম্বারদের কম্পিউটারে Windows, macOS আর Linux-এ একটা app install করতে হয়। এমন app মানুষের ব্যক্তিগত file আর মেশিনের খুব কাছে থাকে, তাই এটা হতে হবে ছোট, নিরাপদ, সহজে update হয় এমন, আর কী করে তা নিয়ে সৎ। আপনি এটা বানাবেন আর দেখাশোনা করবেন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Software Engineering-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Backend Engineer (app যে service-এর সঙ্গে কথা বলে), DevOps Engineer (build, signing আর release), Security Engineer আর Security দল (app যে প্রতিটা অনুমতি চায়), Inference & Serving Engineer (app যখন মডেল চালায়)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. app-এর কোড, build-এর ধাপ আর যে অনুমতিগুলো চায় তার তালিকা পড়ুন।
3. দুটো আলাদা operating system-এ build করে install করুন।
4. একটা ছোট, আসল সমস্যা ঠিক করে review করান।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। crash report আর app নিয়ে মেম্বারদের feedback পড়ুন।
2. ঠিক করার আগে যে operating system-এ bug জানানো হয়েছে, সেখানেই আবার ঘটান।
3. সবচেয়ে কম অনুমতি চান; প্রতিটা পর্দায় সহজ ভাষায় ব্যাখ্যা করুন।
4. release-এর আগে Windows, macOS আর Linux-এ পরীক্ষা করুন, আগের version থেকে update-সহ।
5. মেম্বার বুঝতে পারেন এমন release note লিখুন।

## প্রতি সপ্তাহে জমা
- check পাস করা merge হওয়া বদল।
- operating system ধরে বন্ধ করা crash আর bug।
- release কতটা তৈরি: কী পরীক্ষা হয়েছে, কী হয়নি।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| একটা operating system-এ release ভেঙে যায় | rollout থামান, পুরোনো version পাওয়া যায় রাখুন, ঠিক করে আবার পরীক্ষা করুন। |
| app-এর নতুন অনুমতি লাগে | কেন, লিখুন; Security দলের অনুমোদন নিন; মেম্বারকে কারণ দেখান। |
| update মাঝপথে ব্যর্থ | app তবুও চালু হতে হবে; নতুনটা যাচাই না হওয়া পর্যন্ত পুরোনোটা রাখুন। |
| শক্তি ধার দেওয়ার সময় মেম্বারের কম্পিউটার ধীর | মেম্বারের সীমা মানুন; তাঁর নিজের কাজ সবসময় আগে। |

## কখনো না
- মেম্বার যে file বাছেননি, তা পড়া।
- sign না করা বা review না হওয়া build চালু করা।
- মেম্বারকে না জানানো ডেটা সংগ্রহ।
- মেম্বার বন্ধ করার পরও background-এ চলতে থাকা।

## কাজ ভালো হচ্ছে কি না
- মেম্বাররা সাহায্য ছাড়াই install আর update করেন।
- crash কম, আর দ্রুত ঠিক হয়।
- app-এর প্রতিটা অনুমতি Security দল ব্যাখ্যা করতে পারে।

# শেখার বই

## ধাপ ১: প্রোগ্রামিং (সপ্তাহ ১–৮)
- **TypeScript আর web platform:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html), [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn)
- **Rust-এর মূল বিষয়** (ছোট, নিরাপদ native অংশের জন্য): [The Rust Programming Language](https://doc.rust-lang.org/book/)
- **Shell আর Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**শেষে দেখাবেন:** Rust-এ একটা command-line tool, যা একটা folder পড়ে সারাংশ দেখায়, test-সহ।

## ধাপ ২: desktop framework (সপ্তাহ ৯–১৬)
- [Tauri documentation](https://tauri.app/): web interface আর Rust core-সহ ছোট app।
- [Electron documentation](https://www.electronjs.org/docs/latest): জানা দরকার, কারণ অনেক app এটা ব্যবহার করে; এর security checklist শিখুন।
- প্রতিটা operating system-এ packaging, code signing আর automatic update।

**শেষে দেখাবেন:** তিনটা operating system-এর জন্য বানানো একটা ছোট app, যা এক version থেকে পরেরটায় নিজে update হয়।

## ধাপ ৩: operating system (সপ্তাহ ১৭–২৮)
- **বই (ফ্রি):** [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/): process, memory, file, concurrency।
- **কোর্স:** [MIT 6.1810 Operating System Engineering](https://ocw.mit.edu/courses/6-1810-operating-system-engineering-fall-2023): xv6 নিয়ে লেকচার আর lab।
- **গণিত:** CPU, memory আর power-এর ব্যবহার মাপা; সাড়া দেওয়ার সময়ের গড় আর percentile।

**শেষে দেখাবেন:** দুটো মেশিনে আপনার app অলস আর ব্যস্ত অবস্থায় কত CPU, memory আর battery খরচ করে তার মাপ, আর এর একটা কমানোর সমাধান।

## ধাপ ৪: দক্ষ (মাস ৮–১২ ও পরে)
- মেম্বারদের মেশিনে নিরাপদে ভারী কাজ চালানো: sandbox, সীমা, মেম্বারের কম্পিউটার দরকার হলে থামা।
- Desktop app-এর নিরাপত্তা: [MIT 6.5660 Computer Systems Security](https://ocw.mit.edu/courses/6-5660-computer-systems-security-spring-2024)
- Local-এ মডেল চালানো: [llama.cpp](https://github.com/ggml-org/llama.cpp)

**শেষে দেখাবেন:** আমাদের app কীভাবে মেম্বারের কম্পিউটারে তাঁকে বিরক্ত না করে আর তাঁর file উন্মুক্ত না করে ভারী কাজ চালায়, তার লিখিত নকশা। Team Lead আর Security দল পর্যালোচনা করবেন।
