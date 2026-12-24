---
title: LLM Application Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
শুধু মডেল একটা product না। মানুষের দরকার এমন app, যা ঠিক document খুঁজে পায়, উৎসের সঙ্গে মিলিয়ে দেখা যায় এমন উত্তর দেয়, বাংলা ভালো সামলায়, আর না জানলে স্বীকার করে। আপনি এই app বানাবেন: retrieval, prompt, গোছানো output, evaluation, আর যে অংশগুলো মডেলকে আমাদের ব্যবহারকারীদের সঙ্গে জোড়ে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** AI Engineering-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** AI Agent Engineer, Inference & Serving Engineer (মডেল কীভাবে চালানো হয়), Frontend আর Backend Engineer, AI Evaluation Engineer (পরীক্ষা), Security (app কোন ডেটা দেখতে পারবে)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. আমাদের corpus prompt-এ উত্তরের মানের নিয়ম পড়ুন: উৎস উদ্ধৃত করা, উৎসে উত্তর না থাকলে না বলা।
3. ৫০টা বাংলা document-এর ওপর একটা ছোট প্রশ্নোত্তর app বানান।
4. উত্তরসহ ৩০টা পরীক্ষার প্রশ্ন লিখে আপনার app মাপুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। পরীক্ষার ফল আর ব্যবহারকারীদের রিপোর্ট দেখুন।
2. উত্তর ভুল হলে কিছু বদলানোর আগে খুঁজুন retrieval ব্যর্থ হয়েছে নাকি উত্তর বানানো।
3. একবারে একটা জিনিস বদলান: chunking, embedding মডেল, prompt, বা মডেল।
4. নির্দিষ্ট পরীক্ষা-সেটে মাপুন আর ব্যর্থতা পড়ুন; বাংলা আর ইংরেজির ফল আলাদা রাখুন।
5. log-এ লিখুন বদল, স্কোর আর উদাহরণ।

## প্রতি সপ্তাহে জমা
- পরীক্ষা-সেটে আগে আর পরের স্কোরসহ বদল।
- সবচেয়ে সাধারণ ব্যর্থতার ধরন আর সেগুলো নিয়ে কী করলেন।
- ব্যবহারকারীদের যে রিপোর্ট বন্ধ করলেন।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| app উৎস ছাড়াই আত্মবিশ্বাসের সঙ্গে উত্তর দেয় | উৎস উদ্ধৃত করতে হবে বা জানি না বলতে হবে; সেটা করে কি না পরীক্ষা করুন। |
| বাংলা খোঁজা ইংরেজির চেয়ে খারাপ | বাংলায় tokenisation আর embedding মডেল দেখুন; বাংলা আলাদা করে পরীক্ষা করুন। |
| ঠিক document পাওয়া গেছে কিন্তু উত্তর ভুল | context কীভাবে সাজানো আর কত লম্বা, দেখুন। |
| prompt-এর বদল একটা ক্ষেত্রে সাহায্য করে, অন্যগুলো ভাঙে | বদল রাখার আগে সবসময় পুরো পরীক্ষা-সেট চালান। |

## কখনো না
- ব্যক্তিগত chat বা ব্যক্তিগত ডেটা বাইরের মডেলে পাঠানো।
- পরীক্ষা-সেট না চালিয়ে বদল চালু করা।
- কোনো উত্তরে উৎস বা উদ্ধৃতি বানিয়ে লেখা।

## কাজ ভালো হচ্ছে কি না
- উত্তর উৎসের সঙ্গে মিলিয়ে দেখা যায়, আর যখন দরকার app "জানি না" বলে।
- বাংলার মান মাপা হয় আর বাড়ছে।
- উত্তর কাজের বলে ব্যবহারকারীরা ফিরে আসেন।

# শেখার বই

## ধাপ ১: প্রোগ্রামিং আর API (সপ্তাহ ১–৬)
- **Python আর TypeScript:** [Python tutorial](https://docs.python.org/3/tutorial/), [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- **API আর JSON:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Shell আর Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**শেষে দেখাবেন:** একটা script, যা মডেলের API ডেকে schema check পাস করে এমন JSON ফেরত দেয়, ব্যর্থ হলে আবার চেষ্টাসহ।

## ধাপ ২: মডেল, লেখা আর retrieval (সপ্তাহ ৭–১৬)
- **ভাষা-মডেল:** [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1), [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html)
- **Natural language processing:** [Stanford CS224N](https://web.stanford.edu/class/cs224n/)
- **গণিত:** vector আর dot product, cosine similarity, nearest-neighbour খোঁজা, precision আর recall, আর আনুমানিক খোঁজা কেন গতির জন্য নির্ভুলতা ছাড়ে। [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)

**শেষে দেখাবেন:** বাংলা document-এর ওপর একটা retrieval ব্যবস্থা, ৫০টা প্রশ্নে মাপা recall@5, একটা উন্নতির আগে আর পরে।

## ধাপ ৩: মান আর evaluation (সপ্তাহ ১৭–২৬)
- **পরীক্ষা:** নির্দিষ্ট পরীক্ষা-সেট, judge মডেল আর তার পক্ষপাত, নমুনায় মানুষের যাচাই।
- **পরিসংখ্যান:** [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/): confidence interval দিয়ে দুই version তুলনা।
- **নিরাপত্তা:** [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/)

**শেষে দেখাবেন:** আপনার app-এর পরীক্ষার সারি, retrieval আর উত্তরের স্কোর, মানুষের সঙ্গে মিলিয়ে দেখা judge মডেল, আর পরে কী ঠিক করতে হবে তার রিপোর্টসহ।

## ধাপ ৪: দক্ষ (মাস ৭–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Sentence-BERT (2019)](https://arxiv.org/abs/1908.10084): বাক্যের embedding।
2. [Dense Passage Retrieval (2020)](https://arxiv.org/abs/2004.04906)
3. [Retrieval-Augmented Generation (2020)](https://arxiv.org/abs/2005.11401)
4. [Lost in the Middle (2023)](https://arxiv.org/abs/2307.03172): মডেল লম্বা context কীভাবে ব্যবহার করে।
5. [RAGAS (2023)](https://arxiv.org/abs/2309.15217): retrieval-নির্ভর উত্তরের evaluation।
6. [Judging LLM-as-a-Judge (2023)](https://arxiv.org/abs/2306.05685)

**শেষে দেখাবেন:** আমাদের কাজের একটা আসল ব্যবহারের জন্য বাংলা প্রশ্নোত্তর app, প্রতিটা উত্তরে উৎসের উদ্ধৃতি, পরীক্ষার সারি আর মাপা মানসহ। Team Lead আর একজন AI Evaluation Engineer পর্যালোচনা করবেন।
