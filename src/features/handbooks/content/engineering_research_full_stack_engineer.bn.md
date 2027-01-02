---
title: Full-Stack Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
Craftly-র সবাই রোজ ওয়ার্কস্পেসে কাজ করেন। আপনি একটা প্রয়োজনকে প্রথম প্রশ্ন থেকে শেষ হওয়া feature পর্যন্ত নেন: পাতা, server, database, test, এমনকি বোতামের লেখা। পুরো পথটা একজন বুঝলে মাঝখানে ফাঁক কম থাকে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Engineering & Research-কে।
- **কাজ করবেন:** Platform Engineer (প্রকাশ আর database), Operations-এর Frontend আর Backend Engineer, Security দল, যাঁরা আপনার বানানো জিনিস ব্যবহার করেন।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. `AGENTS.md` পড়ুন, repository-র সব যাচাই চালান।
3. একদিন নতুন সদস্যের মতো ফোনে ওয়ার্কস্পেস ব্যবহার করুন।
4. একটা ছোট ভুল ঠিক করুন, সঙ্গে এমন test যা আগেই ভুলটা ধরত।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। নতুন সমস্যার রিপোর্ট পড়ুন, একটার উত্তর দিন।
2. বদলানোর আগে দেখুন এখন কীভাবে চলে।
3. কাজে লাগে এমন সবচেয়ে ছোট রূপটা বানান, test-সহ।
4. ফোনে, ধীর ইন্টারনেটে আর dark theme-এ চালিয়ে দেখুন।

## প্রতি সপ্তাহে জমা
- সদস্যরা এখন কী পারেন যা আগে পারতেন না।
- ভুল: নতুন, ঠিক হওয়া, আর পেছনের কারণ।
- কী বাদ দিলেন বা সহজ করলেন।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| একজন সদস্য বললেন "কাজ করছে না" | ধাপগুলো জানুন, নিজে করুন, কিছু বদলানোর আগে log দেখুন। |
| বদলটা database ছোঁয় | দুবার চালানো যায় এমন migration লিখুন, local staging-এ চালান। |
| পাতা এমন তথ্য চাইছে যা তার দেখার কথা না | শুধু পাতায় না, database-এ আটকান। |
| নতুন package যোগ করতে চান | আগে ভাবুন নিজেদের বিশ লাইনে হয় কি না। |

## কখনো না
- চালু system বা তার ডেটায় পরীক্ষা করা।
- কোডে key রাখা। Repository সবার জন্য খোলা।
- বদল পার করাতে কোনো যাচাই বন্ধ করা।

## কাজ ভালো হচ্ছে কি না
- সদস্যদের বোঝাতে হয় না।
- ঠিক করা ভুল আর ফেরে না।
- আপনার পরে কোড ছোট হয়, না হলে তার কারণ থাকে।

# শেখার বই

## ধাপ ১: Web (সপ্তাহ ১–৮)
- [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- [Pro Git book](https://git-scm.com/book/en/v2)

**শেষে দেখাবেন:** একটা form-সহ পাতা, যা keyboard-এ আর ফোনে চলে, আর ইন্টারনেট না থাকলে কী হয়েছে বলে।

## ধাপ ২: পাতা, server, database (সপ্তাহ ৯–১৮)
- [react.dev, Learn React](https://react.dev/learn)
- [PostgreSQL documentation](https://www.postgresql.org/docs/current/)
- [Supabase documentation](https://supabase.com/docs)
- কে কোন সারি দেখবেন, আর database নিজে তা কীভাবে মানায়।

**শেষে দেখাবেন:** local staging-এ টেবিল থেকে বোতাম পর্যন্ত একটা ছোট feature, ভুল মানুষকে আটকানোর test-সহ।

## ধাপ ৩: নিরাপদ, দ্রুত, সহজ (সপ্তাহ ১৯–২৮)
- [Stanford CS 253 Web Security](https://web.stanford.edu/class/cs253/)
- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [web.dev Learn Accessibility](https://web.dev/learn/accessibility)
- [web.dev Learn Performance](https://web.dev/learn/performance)
- [Playwright documentation](https://playwright.dev/docs/intro)

**শেষে দেখাবেন:** ওয়ার্কস্পেসের একটা পাতা যা মাপা যায় এমন দ্রুত হয়েছে, আগে-পরের সংখ্যাসহ।

## ধাপ ৪: পুরো system (মাস ৮–১২ ও পরে)
- [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/)
- হাজার হাজার সদস্যের জন্য নকশা, ব্যবহারে থাকা টেবিল বদলানো, পুরোনো অংশ সরানো।

**শেষে দেখাবেন:** এক মাস ধরে ব্যবহারে থাকা একটা feature, database-এ তার খরচ, আর আবার করলে কী অন্যভাবে করতেন।
