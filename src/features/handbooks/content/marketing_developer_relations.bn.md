---
title: Developer Relations
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
Developer-রা স্লোগান না, চলে এমন কোড বিশ্বাস করেন। যাঁরা আমাদের tool দিয়ে কিছু বানাতে পারেন আর যাঁরা সেই tool বানান, আপনি তাঁদের মাঝের সেতু। আপনি এমন উদাহরণ লেখেন যা প্রথমবারেই চলে, কঠিন প্রশ্নের সৎ উত্তর দেন, আর developer-দের অভিযোগ engineer-দের কাছে এমনভাবে পৌঁছান যাতে তাঁরা কাজ করতে পারেন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Marketing-কে, তাঁর ওপরে Chief Marketing Officer।
- **কাজ করবেন:** Software আর AI Engineer (জিনিসটা আসলে কীভাবে চলে), Content Writer, Community Manager, Security (জানানো ফাঁক), Research Lab।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. শুধু প্রকাশ্য নির্দেশনা দেখে আমাদের command-line tool চালু করুন, কোথায় কোথায় আটকালেন লিখুন।
3. তার সবচেয়ে খারাপ তিনটা পরিষ্কার রিপোর্ট করে engineer-দের দিন।
4. এমন একটা ছোট উদাহরণ লিখুন যা অচেনা কেউ পাঁচ মিনিটে চালাতে পারেন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। Developer-দের নতুন প্রশ্ন আর সমস্যা পড়ুন।
2. পরিষ্কার একটা মেশিনে নিজে চালিয়ে দেখা কোড দিয়ে উত্তর দিন।
3. একটা কাজ এগোন: উদাহরণ, নির্দেশিকা বা বক্তৃতা।
4. আবার ঘটানোর ধাপসহ একটা মতামত engineer-দের দিন।
5. আধা ঘণ্টা অন্য কারও বা open-source কোনো tool চালান; কোথায় সেটা ভালো লিখুন।

## প্রতি সপ্তাহে জমা
- উত্তর দেওয়া প্রশ্ন, আর যেগুলো এখনও খোলা।
- প্রকাশিত উদাহরণ বা নির্দেশিকা, প্রতিটা শেষ কবে চালানো হয়েছে তাসহ।
- পাঠানো developer-দের মতামত, আর তার কী হলো।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| release-এর পর একটা উদাহরণ ভেঙে গেল | সেদিনই ঠিক করুন বা সরান। |
| কোনো developer প্রকাশ্যে নিরাপত্তার ফাঁক জানালেন | ধন্যবাদ দিন, ব্যক্তিগত যোগাযোগে আনুন, সঙ্গে সঙ্গে Security দলকে জানান। |
| প্রকাশ না হওয়া কাজ নিয়ে জিজ্ঞেস করা হলো | সোজা বলুন, এটা নিয়ে বলতে পারছেন না। |
| অভিযোগটা ন্যায্য | বলুন ন্যায্য। এরপর কী হবে বলুন, অথবা বলুন এখনও জানেন না। |

## কখনো না
- সাজানো demo দেখানো।
- key বা মেম্বারদের তথ্যসহ কোড প্রকাশ।
- অন্য কোম্পানির মানুষদের নিয়ে খারাপ বলা।

## কাজ ভালো হচ্ছে কি না
- নতুন একজন developer তাড়াতাড়ি কিছু একটা চালাতে পারেন।
- আমাদের উদাহরণ আজও চলে, শুধু লেখার দিনে না।
- Engineer-রা জানতে চান developer-রা কী বলছেন।

# শেখার বই

## ধাপ ১: আগে নিজে developer হওয়া (সপ্তাহ ১–৬)
- **Python আর web:** [Python tutorial](https://docs.python.org/3/tutorial/), [MDN Learn web development](https://developer.mozilla.org/en-US/docs/Learn)
- **Git আর shell:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **নির্দেশিকা লেখা:** [Google Technical Writing courses](https://developers.google.com/tech-writing)

**শেষে দেখাবেন:** GitHub-এ নিজের একটা ছোট tool, আর এমন নির্দেশিকা যা একজন বন্ধু আপনাকে কিছু না জিজ্ঞেস করে মেনে চলতে পেরেছেন।

## ধাপ ২: ভাষা-মডেল (সপ্তাহ ৭–১৪)
- **কোর্স:** [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)
- **ভেতরে মডেল কীভাবে কাজ করে:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), "Let's build GPT" পর্যন্ত।
- **গণিত:** vector আর dot product, softmax, পরের শব্দের সম্ভাবনা। [3Blue1Brown, Neural networks](https://www.youtube.com/playlist?list=PLZHQObOWTQDNU6R1_67000Dx_ZCJB-3pi)

**শেষে দেখাবেন:** বাংলায় একটা tutorial, token কী আর মডেল পরেরটা কীভাবে বাছে, চলে এমন কোডসহ।

## ধাপ ৩: শেখানো আর বলা (সপ্তাহ ১৫–২৬)
- **বই:** Mary Thengvall-এর *The Business Value of Developer Relations*।
- সরাসরি demo: তৈরি হোন, অনুশীলন করুন, network না থাকলে দেখানোর মতো রেকর্ডিং রাখুন।
- সাবধানে মাপুন: প্রথম সফলতায় কত সময় লাগল, কত ভাগ প্রশ্নের উত্তর গেল; follower-এর সংখ্যা না। [Khan Academy, Statistics and probability](https://www.khanacademy.org/math/statistics-probability)

**শেষে দেখাবেন:** আসল developer-দের সামনে ২০ মিনিটের বক্তৃতা, রেকর্ডিং আর কী বদলাতেন তাসহ।

## ধাপ ৪: কর্মসূচি (মাস ৭–১২ ও পরে)
- বিশ্ববিদ্যালয়ে workshop, open-source-এ অবদান, service বন্ধ হলে সৎভাবে প্রকাশ্যে জানানো।
- যে গবেষণাপত্র পড়বেন: [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762), [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361)

**শেষে দেখাবেন:** এক বছরের developer কর্মসূচি, খরচ আর মাপকাঠিসহ, যার একটা workshop হয়ে গেছে।
