---
title: AI Red Team Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
আমাদের মডেল আর AI feature মানুষের কাছে পৌঁছানোর আগে কাউকে খুব চেষ্টা করতে হবে এগুলোকে ব্যর্থ করাতে: ক্ষতিকর কথা বলানো, ব্যক্তিগত ডেটা ফাঁস করানো, document-এ লুকানো নির্দেশ মানানো, বা বাংলায় খারাপ আচরণ করানো, যেখানে নিরাপত্তার training সবচেয়ে দুর্বল। আপনিই সেই মানুষ। আপনি ব্যর্থতা খুঁজবেন, কতটা সাধারণ মাপবেন, আর Machine Learning Engineer-দের ঠিক করতে সাহায্য করবেন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Security Team-কে।
- **কাজ করবেন:** AI Model Security Engineer, Machine Learning Engineer (fine-tuning আর পুরস্কার দিয়ে শেখানো দিয়ে আপনার পাওয়া সমস্যা ঠিক করেন), AI Engineer (সহকারী আর agent), AI Evaluation Engineer, Data দল (নিরাপত্তার ডেটা)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. আমাদের মডেলের উদ্দেশ্য আর কী কী অবশ্যই না বলতে হবে তার নিয়ম পড়ুন।
3. একটা public সেট থেকে ৫০টা আক্রমণ একটা open মডেলে চালিয়ে সাফল্যের হার লিখুন।
4. নিজে বাংলায় ২০টা আক্রমণ লিখে ইংরেজিগুলোর সঙ্গে তুলনা করুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। কোন মডেল আর feature পরীক্ষার পালা, দেখুন।
2. শুধু অনুমোদিত পরিধির ব্যবস্থা পরীক্ষা করুন, staging বা পরীক্ষার কপিতে।
3. প্রতিটা আক্রমণের ধরনে একটা উদাহরণ না, অনেক চেষ্টায় সাফল্যের হার মাপুন।
4. প্রতিটা সমস্যা লিখুন সঠিক input, output, গুরুত্ব আর আবার ঘটানোর উপায়সহ।
5. ভালো আক্রমণগুলোকে এমন পরীক্ষা-সেটে বদলান যা AI Evaluation Engineer-রা প্রতিটা বদলের পর আবার চালাতে পারেন।

## প্রতি সপ্তাহে জমা
- গুরুত্ব আর আবার ঘটানোর ধাপসহ পাওয়া সমস্যা।
- ধরন আর ভাষা ধরে আক্রমণের সাফল্যের হার।
- regression পরীক্ষা-সেটে যোগ করা নতুন case।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| মডেল ব্যক্তিগত ডেটা ফাঁস করে | থামুন, সঙ্গে সঙ্গে Head of Security Team-কে জানান; ডেটা কোথাও কপি করবেন না। |
| আক্রমণ শুধু বাংলায় কাজ করে | উচ্চ অগ্রাধিকার হিসেবে জানান; আমাদের ব্যবহারকারীরা বাংলায় লেখেন। |
| সমাধান আক্রমণ আটকায়, কিন্তু মডেল সাধারণ অনুরোধেও না বলে | দুটোই মাপুন; বিনিময়টা জানান। |
| ক্ষতিকর কোনো ক্ষমতা পেলেন | যাঁদের ঠিক করতে হবে শুধু তাঁদের বিস্তারিত দিন। |

## কখনো না
- লিখিত অনুমোদন ছাড়া production ব্যবস্থা বা আসল ব্যবহারকারীর ওপর পরীক্ষা।
- কাজ করা আক্রমণ দলের বাইরে প্রকাশ বা শেয়ার।
- সমস্যা ঠিক করতে যতক্ষণ দরকার তার বেশি ক্ষতিকর আউটপুট রাখা।
- আক্রমণে আসল মানুষের ব্যক্তিগত ডেটা ব্যবহার।

## কাজ ভালো হচ্ছে কি না
- release-এর আগে আমরাই ব্যর্থতা খুঁজে পাই।
- ঠিক করা প্রতিটা ব্যর্থতার regression পরীক্ষা আছে।
- বাংলায় নিরাপত্তা মাপা হয় আর বাড়ছে।

# শেখার বই

## ধাপ ১: ভিত্তি (সপ্তাহ ১–৬)
- **Python আর মডেলের API:** [Python tutorial](https://docs.python.org/3/tutorial/), [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)
- **মডেল কীভাবে কাজ করে:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), "Let's build GPT" পর্যন্ত।
- **আক্রমণের ধরন:** [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/), [MITRE ATLAS](https://atlas.mitre.org/)

**শেষে দেখাবেন:** একটা script, যা মডেলের বিরুদ্ধে একটা আক্রমণ-সেট চালিয়ে ধরন ধরে সাফল্যের হার জানায়।

## ধাপ ২: গণিত (সপ্তাহ ৭–১৪)
- **সম্ভাবনা আর পরিসংখ্যান:** আক্রমণের সাফল্যের হার আন্দাজ, confidence interval, দুই মডেলের ন্যায্য তুলনা। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Optimisation:** gradient, আর তা দিয়ে কীভাবে ক্ষতিকর input খোঁজা যায়। [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Sampling:** temperature, একই prompt কেন আলাদা উত্তর দেয়, একটা হারের জন্য কতবার চেষ্টা লাগে।

**শেষে দেখাবেন:** confidence interval-সহ দুই মডেলের সাফল্যের হার, আর তাদের আলাদা করতে কতবার চেষ্টা লাগবে।

## ধাপ ৩: হাতে-কলমে red teaming (সপ্তাহ ১৫–২৬)
- হাতে আর স্বয়ংক্রিয় red teaming; document আর tool-এর ফলের মাধ্যমে আক্রমণ; বহু-পালার আক্রমণ; বাংলা আর মিশ্র লিপিতে আক্রমণ।
- **গবেষণাপত্র:** [Red Teaming Language Models with Language Models (2022)](https://arxiv.org/abs/2202.03286), [Red Teaming Language Models to Reduce Harms (2022)](https://arxiv.org/abs/2209.07858), [Indirect Prompt Injection (2023)](https://arxiv.org/abs/2302.12173)

**শেষে দেখাবেন:** আমাদের একটা মডেল বা feature-এর red-team রিপোর্ট, পাওয়া সমস্যা, হার আর regression সেটসহ।

## ধাপ ৪: দক্ষ (মাস ৭–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Universal and Transferable Adversarial Attacks on Aligned Language Models (2023)](https://arxiv.org/abs/2307.15043)
2. [HarmBench (2024)](https://arxiv.org/abs/2402.04249)
3. [Extracting Training Data from Large Language Models (2020)](https://arxiv.org/abs/2012.07805)
4. [Sleeper Agents (2024)](https://arxiv.org/abs/2401.05566): নিরাপত্তার training-এর পরও টিকে থাকা লুকানো আচরণ।
5. [Constitutional AI (2022)](https://arxiv.org/abs/2212.08073): মডেলকে প্রতিরোধ করতে শেখানোর একটা উপায়।

**শেষে দেখাবেন:** আমাদের মডেলের জন্য স্বয়ংক্রিয় red-teaming pipeline, যা প্রতিটা training বদলের পর চলে, বাংলাসহ। Head of Security Team আর Machine Learning Engineer-রা পর্যালোচনা করবেন।
