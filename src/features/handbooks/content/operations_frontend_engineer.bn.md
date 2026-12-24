---
title: Frontend Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
আমাদের বেশির ভাগ মেম্বার ফোনে কাজ করেন, প্রায়ই ধীর সংযোগে, আর অনেকে ইংরেজির চেয়ে বাংলা সহজে পড়েন। workspace তাঁদের জন্য পরিষ্কার, দ্রুত আর ব্যবহারযোগ্য হতে হবে, light আর dark mode দুটোতেই, আর network চলে গেলেও কাজ হারাবে না। তাঁরা প্রতিদিন যে পর্দা ব্যবহার করেন, আপনি সেগুলো বানাবেন আর দ্রুত ও সবার ব্যবহারযোগ্য রাখবেন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Software Engineering-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Backend Engineer (প্রতিটা পর্দার পেছনের ডেটা), Graphic & Brand Designer (দেখতে কেমন), Security Engineer (browser কী করতে পারবে আর পারবে না), যে মেম্বাররা Feedback দিয়ে bug জানান।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. AGENTS.md, `src/features/`-এর module সাজানো আর dark mode-এর রঙের নিয়ম পড়ুন।
3. সাইটটা local-এ চালান আর একটা আসল ফোনে ধীর network-এ খুলুন।
4. পর্দার একটা ছোট, আসল সমস্যা ঠিক করে review করান।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। পর্দা নিয়ে নতুন feedback আর diagnostics পড়ুন।
2. বানানোর আগে নকশাটা প্রথমে ফোনের মাপে, তারপর desktop-এ দেখুন।
3. প্রতিটা file ছোট আর নিজের module-এর ভেতরে রাখুন; ডেটা যাবে controller দিয়ে, view দিয়ে না।
4. যাচাই: typecheck, build, ফোনে পাতা, dark mode, শুধু keyboard দিয়ে একবার, আর বাংলা লেখা।
5. commit-এ লিখুন কী বদলাল আর কেন; চোখে পড়ার মতো বদলে screenshot দিন।

## প্রতি সপ্তাহে জমা
- merge হওয়া বদল, প্রতিটার check পাস আর screenshot-সহ।
- মেম্বারদের যে bug বন্ধ করলেন।
- কোন পাতা ধীর বা ব্যবহারে কঠিন, মেপে, পরিকল্পনাসহ।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| ফোনে পাতা ধীর | bundle-এর আকার আর request মাপুন; কোড ভাগ করুন, কম লোড করুন, খালি dash-এর বদলে skeleton দেখান। |
| ছোট পর্দায় লেখা বাইরে চলে যায় | ৩৬০ pixel চওড়ায় layout ঠিক করুন; জায়গা করতে কখনো লেখা লুকাবেন না। |
| মেম্বারের upload মাঝপথে ব্যর্থ | file queue-তে রাখুন, সহজ ভাষায় কী হলো দেখান, আবার চেষ্টা করতে দিন। |
| dark mode-এ নকশা কাজ করে না | theme-এর নাম দেওয়া রঙ ব্যবহার করুন; কখনো সরাসরি রঙ লিখবেন না। |

## কখনো না
- encrypted chat-এর লেখা log, analytics বা crash report-এ পাঠানো।
- ব্যবহারকারীর লেখা কিছুতে `dangerouslySetInnerHTML` ব্যবহার।
- ফোনে না দেখে কোনো বদল চালু করা।
- ছোট কাজের জন্য বড় library যোগ করা।

## কাজ ভালো হচ্ছে কি না
- মেম্বাররা সাহায্য না চেয়েই কাজ শেষ করেন।
- সাধারণ ফোনে পাতা দ্রুত খোলে।
- বিভ্রান্তিকর পর্দা নিয়ে feedback সময়ের সঙ্গে কমে।

# শেখার বই

## ধাপ ১: web platform (সপ্তাহ ১–৮)
- **HTML, CSS আর JavaScript:** [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn)
- **TypeScript:** [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- **Shell আর Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**শেষে দেখাবেন:** কোনো framework ছাড়া form-সহ একটা ছোট পাতা, যা ফোন আর desktop দুটোতেই চলে।

## ধাপ ২: React আর আমাদের stack (সপ্তাহ ৯–১৬)
- **React:** [react.dev, Learn React](https://react.dev/learn): সব অধ্যায়, বিশেষ করে state আর effect।
- **Styling:** [Tailwind CSS documentation](https://tailwindcss.com/docs)
- **আমাদের ধরন:** AGENTS.md-এর module নিয়ম; একটা feature module শুরু থেকে শেষ পড়ুন।
- **গণিত:** CSS layout-এর হিসাব (শতাংশ, flex-এর বৃদ্ধি, grid-এর ভাগ), রঙের contrast ratio, নির্দিষ্ট bandwidth-এ একটা request কত সময় নেয়।

**শেষে দেখাবেন:** আমাদের কাঠামোয় (service, controller, model, view) একটা ছোট feature, তার model-এর test-সহ।

## ধাপ ৩: মান (সপ্তাহ ১৭–২৮)
- **সবার ব্যবহারযোগ্যতা:** [web.dev Learn Accessibility](https://web.dev/learn/accessibility)
- **গতি:** [web.dev Learn Performance](https://web.dev/learn/performance)
- **Browser-এ নিরাপত্তা:** [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/): XSS, CSP, cookie, same-origin।
- **আসল browser-এ পরীক্ষা:** [Playwright documentation](https://playwright.dev/docs/intro)

**শেষে দেখাবেন:** একটা Playwright test, যা sign in করে, ফোনের মাপে একটা পাতা ব্যবহার করে, আর দেখে কিছু পর্দার চেয়ে চওড়া নয়।

## ধাপ ৪: দক্ষ (মাস ৮–১২ ও পরে)
- Offline-first পাতা আর service worker: [MDN Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)
- বাংলা লেখা ভালোভাবে দেখানো: font, লাইন ভাঙা, সংখ্যা।
- দুর্বল ফোনে বড় তালিকা আর chat মসৃণ রাখা।

**শেষে দেখাবেন:** আমাদের একটা পাতা আপনার কাজের আগে আর পরে মাপা (লোডের সময়, আকার, accessibility check), লিখিত ফলসহ। Team Lead পর্যালোচনা করবেন।
