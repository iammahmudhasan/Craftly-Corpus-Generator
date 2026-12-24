---
title: Inference & Serving Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
যে মডেলের কাছে কেউ পৌঁছাতে পারে না, তার দাম নেই; আর যে মডেল দশ সেকেন্ডে উত্তর দেয় বা প্রতি উত্তরে বেশি খরচ করে, তা কেউ ব্যবহার করবে না। আমাদের মডেল যেন দ্রুত, নির্ভরযোগ্যভাবে আর কম খরচে উত্তর দেয়, সেটা আপনি দেখবেন: আমাদের নিজের server-এ, আর contributor-রা Craftly Cloud-এ যে কম্পিউটার দেন সেখানে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Model দলের Team Lead-কে, তার ওপরে COO (১)।
- **কাজ করবেন:** Distributed Systems Engineer (contributor কম্পিউটারের Craftly Cloud নেটওয়ার্ক), DevOps & Infrastructure Engineer (server আর deploy), Model Optimization Engineer (ছোট, quantised মডেল), LLM Application আর AI Agent Engineer (তাঁরা API ডাকেন), Security (কে কী ডাকতে পারে)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. API পাইলট এখন কীভাবে অনুরোধের উত্তর দেয় তা পড়ুন: অনুরোধ থেকে উত্তর পর্যন্ত প্রতিটা ধাপ।
3. একটা inference engine দিয়ে এক মেশিনে একটা ছোট open মডেল চালিয়ে মাপুন: প্রথম token-এর সময়, প্রতি সেকেন্ডে token, memory।
4. API-এর গত মাসের ঘটনাগুলো পড়ুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। serving dashboard দেখুন: error-এর হার, latency (মধ্যমা আর সবচেয়ে ধীর ১%), load, খরচ।
2. কিছু লাল থাকলে নতুন কাজের আগে সেটা সামলান।
3. একবারে একটা উন্নতি: batching, caching, engine-এর নতুন সংস্করণ, quantised মডেল। একই load-এ আগে আর পরে মাপুন।
4. উত্তরের মান যেন না বদলায়: প্রতিটা বদলে ঠিক করা মানের পরীক্ষা চালান।
5. serving log-এ লিখুন: বদল, আগে আর পরের সংখ্যা, কীভাবে আগের অবস্থায় ফেরানো যাবে।

## প্রতি সপ্তাহে জমা
- কত অনুরোধ, error-এর হার, latency আর প্রতি হাজার token-এ খরচ।
- ঘটনা আর তার কারণ।
- কী উন্নতি হলো, আগে আর পরের সংখ্যাসহ।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| error-এর হার হঠাৎ বাড়ল | আগে শেষ বদলটা ফিরিয়ে নিন, পরে খুঁজুন। |
| load বাড়লে latency বাড়ছে | মেশিন বাড়ানোর আগে batching, সারির দৈর্ঘ্য আর memory দেখুন। |
| কোনো contributor কম্পিউটার ভুল বা ধীর উত্তর দিচ্ছে | ঘূর্ণন থেকে সরান, কারণ লিখুন, Distributed Systems Engineer-দের জানান। |
| দ্রুততর setting-এ উত্তর বদলে যাচ্ছে | মানের পরীক্ষা পাস না করা পর্যন্ত চালু হবে না। |
| কেউ "debugging-এর জন্য" prompt log করতে বলছে | prompt-এ ব্যক্তিগত তথ্য থাকতে পারে। লিখিত ডেটা-নিয়ম মানুন; Security-কে জিজ্ঞেস করুন। |

## কখনো না
- আগের অবস্থায় ফেরার উপায় না রেখে deploy।
- লিখিত নিয়মের বাইরে ব্যবহারকারীর prompt বা উত্তর জমা রাখা।
- Team Lead-এর লিখিত অনুমোদন ছাড়া এমন গতি-বৃদ্ধি চালু করা যা উত্তরের মান কমায়।
- authentication ছাড়া কোনো মডেল বা endpoint খুলে দেওয়া।

## কাজ ভালো হচ্ছে কি না
- API তার ঠিক করা latency আর error-এর লক্ষ্য মানে।
- সময়ের সঙ্গে প্রতি হাজার token-এ খরচ কমে।
- ঘটনা কম, ছোট, আর আবার হয় না।

# শেখার বই

Serving হলো machine learning আর systems engineering-এর মাঝখানে। জানতে হবে transformer প্রতিটা ধাপে কী হিসাব করে, GPU আর memory কীভাবে তা সীমিত করে, আর কীভাবে নির্ভরযোগ্য network service বানাতে হয়।

## ধাপ ১: প্রোগ্রামিং, systems আর network (সপ্তাহ ১–৬)
- **Python আর একটা compiled ভাষা** (C++, Rust বা Go)। [Python tutorial](https://docs.python.org/3/tutorial/)
- **Shell, Git, Linux, process, container:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git বই](https://git-scm.com/book/en/v2)
- **Network আর HTTP:** অনুরোধ, streaming উত্তর, timeout, retry। [MDN: An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Distributed systems-এর মূল বিষয়:** ব্যর্থতা, replication, consistency। [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/) (লেকচারের ভিডিও আছে)।

**শেষে দেখাবেন:** মডেল থেকে token stream করে এমন একটা ছোট HTTP service, timeout-সহ, আর একটা load test যা মধ্যমা আর ৯৯তম percentile latency জানায়।

## ধাপ ২: গণিত (সপ্তাহ ৭–১২)
- **রৈখিক বীজগণিত:** matrix গুণে কত operation লাগে; মডেলের weight আর KV cache কেন memory ঠিক করে। [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **Arithmetic intensity:** প্রতি byte সরাতে কত operation; prefill কেন compute-bound আর decoding কেন memory-bound। Roofline মডেল।
- **Sampling-এর সম্ভাবনা:** softmax, temperature, top-k আর top-p, আর এগুলো আউটপুট কীভাবে বদলায়। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Queueing-এর মূল বিষয়:** আসার হার, সেবার সময়, utilisation, পুরো load-এর কাছে গেলে latency কেন হঠাৎ বেড়ে যায় (Little's law)।

**শেষে দেখাবেন:** Team Lead যে আকারের মডেল আর যে GPU বলবেন, তার memory আর প্রতি সেকেন্ডে token-এর হাতে করা এক পাতার হিসাব, পাশে মাপা সংখ্যা।

## ধাপ ৩: transformer আর inference engine (সপ্তাহ ১৩–২২)
- **ভিডিও কোর্স:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html): "Let's build GPT" পর্যন্ত, যাতে decoding-এর প্রতিটা ধাপ জানেন।
- **GPU প্রোগ্রামিং:** [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), অধ্যায় ১–৫।
- **Engine:** [vLLM](https://github.com/vllm-project/vllm) আর [llama.cpp](https://github.com/ggml-org/llama.cpp)। প্রতিটা কীভাবে অনুরোধ batch করে আর KV cache রাখে, পড়ুন।
- **বই (ফ্রি):** [Machine Learning Engineering Open Book (Stas Bekman)](https://github.com/stas00/ml-engineering): inference আর hardware-এর অধ্যায়।
- **কোর্স:** [MIT 6.5940 Efficient AI Computing (Song Han)](https://hanlab.mit.edu/courses/2024-fall-65940): দক্ষ inference আর quantisation-এর লেকচার।

**শেষে দেখাবেন:** একই load-এ দুটো engine দিয়ে একই মডেল চালানো, throughput, latency আর memory-র টেবিল আর একটা সুপারিশসহ।

## ধাপ ৪: দক্ষ (মাস ৬–৯ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762): প্রতিটা ধাপে কী হিসাব হয়।
2. [MQA (2019)](https://arxiv.org/abs/1911.02150) আর [GQA (2023)](https://arxiv.org/abs/2305.13245): ছোট KV cache।
3. [Efficiently Scaling Transformer Inference (2022)](https://arxiv.org/abs/2211.05102): inference অনেক chip-এ ভাগ করা, আর খরচের মডেল।
4. [FlashAttention (2022)](https://arxiv.org/abs/2205.14135): memory-র স্তর মেনে attention।
5. [PagedAttention (vLLM, 2023)](https://arxiv.org/abs/2309.06180): page হিসেবে KV cache, আর continuous batching।
6. [Speculative Decoding (2022)](https://arxiv.org/abs/2211.17192): ছোট মডেল খসড়া লেখে, বড় মডেল যাচাই করে।
7. [SGLang (2023)](https://arxiv.org/abs/2312.07104): অনুরোধগুলোর মধ্যে prompt-এর শুরুর অংশ আবার ব্যবহার।
8. [LLM.int8() (2022)](https://arxiv.org/abs/2208.07339) আর [AWQ (2023)](https://arxiv.org/abs/2306.00978): কম bit-এ মডেল চালানো।
9. [Petals (2022)](https://arxiv.org/abs/2209.01188): স্বেচ্ছাসেবকদের কম্পিউটার জুড়ে বড় মডেল চালানো, Craftly Cloud যা করে তার কাছাকাছি।

**শেষে দেখাবেন:** Team Lead যে আকারের মডেল বলবেন, তা contributor কম্পিউটার জুড়ে চালানোর লিখিত নকশা: অনুরোধ কীভাবে ভাগ হবে, উত্তরের মাঝখানে কোনো কম্পিউটার চলে গেলে কী হবে, প্রত্যাশিত latency আর খরচ, আর মান কীভাবে যাচাই হবে। Team Lead আর একজন Distributed Systems Engineer পর্যালোচনা করবেন।
