---
title: Model Optimization Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
বাংলাদেশের বেশির ভাগ মানুষ সাধারণ ফোন বা ল্যাপটপ ব্যবহার করেন, আর বেশির ভাগ contributor কম্পিউটারে GPU memory কম। সেখানে চালাতে হলে মডেলকে ছোট আর দ্রুত হতে হবে। আপনি আমাদের মডেল ছোট আর সস্তা করবেন (কম bit, কম parameter, বড় শিক্ষক মডেলের কাছে শেখা ছোট ছাত্র মডেল), আর উত্তর যতটা সম্ভব ভালো রাখবেন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Model দলের Team Lead-কে, তার ওপরে COO (১)।
- **কাজ করবেন:** Inference & Serving Engineer (আপনার বানানো মডেল চালান), Pre-training আর Fine-Tuning Engineer (যে পূর্ণ মডেল থেকে শুরু করেন), AI Evaluation Engineer (প্রতিটা ধাপে মানের কত ক্ষতি হলো মাপেন), Research Lab-এর Algorithms & Optimization Researcher (নতুন পদ্ধতি), Desktop আর Mobile App Engineer (ডিভাইস)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. শেষ optimisation রিপোর্ট পড়ুন: কোন মডেল, কোন পদ্ধতি, আগে আর পরের আকার আর গতি, আগে আর পরের মান।
3. একটা ছোট open মডেল দুটো পদ্ধতিতে ৮ আর ৪ bit-এ quantise করুন, আর প্রতিটার আকার, গতি আর পরীক্ষার স্কোর মাপুন।
4. আমরা কোন ডিভাইস লক্ষ্য করছি জেনে নিন: memory, processor, operating system।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। সর্বশেষ পূর্ণ মডেলের evaluation log দেখুন।
2. একটা নির্দিষ্ট মডেলে একবারে একটা পদ্ধতি: quantisation, pruning বা distillation।
3. প্রতিবার তিনটা জিনিস মাপুন: আকার, লক্ষ্য ডিভাইসে গতি, আর ঠিক করা পরীক্ষায় মান, পূর্ণ মডেলের তুলনায়।
4. যেখানে ছোট মডেল আর পূর্ণ মডেল আলাদা উত্তর দেয়, এমন ২০টা আউটপুট পড়ুন। প্রায়ই বাংলা আগে ক্ষতিগ্রস্ত হয়; সেটা দেখুন।
5. log-এ লিখুন: পদ্ধতি, setting, তিনটা সংখ্যা, আর কী খারাপ হলো।

## প্রতি সপ্তাহে জমা
- কোন কোন পদ্ধতি চেষ্টা করলেন, প্রতিটার আকার, গতি আর মান পূর্ণ মডেলের তুলনায়।
- প্রতিটা লক্ষ্য ডিভাইসের জন্য সেরা ছোট মডেল।
- মান সবচেয়ে বেশি কোথায় পড়ে (বিষয়, লিপি, লম্বা উত্তর)।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| ছোট মডেলের ইংরেজি ঠিক আছে কিন্তু বাংলা পড়ে গেছে | calibration-এ বাংলা লেখা ব্যবহার করুন, আর বাংলা আলাদা করে পরীক্ষা করুন। |
| ৪ bit-এ মান অনেক কমে গেল | অন্য পদ্ধতি চেষ্টা করুন, স্পর্শকাতর layer বেশি precision-এ রাখুন, অথবা distillation করুন। |
| আপনার মেশিনে দ্রুত, ডিভাইসে ধীর | আসল ডিভাইসে মাপুন; আপনার মেশিন লক্ষ্য না। |
| quantised মডেল প্রতিবার আলাদা উত্তর দেয় | পদ্ধতিকে দোষ দেওয়ার আগে kernel আর setting-এ অনিশ্চয়তা আছে কি না দেখুন। |

## কখনো না
- একই পরীক্ষায় মান না জানিয়ে গতি-বৃদ্ধির খবর দেওয়া।
- বাংলা আলাদা করে পরীক্ষা না করে ছোট মডেল চালু করা।
- যে মডেলের licence নিষেধ করে, তা থেকে distillation।
- sealed পরীক্ষা-সেট calibration-এ ব্যবহার।

## কাজ ভালো হচ্ছে কি না
- আমাদের মডেল লক্ষ্য ডিভাইসে ঠিক করা গতিতে চলে।
- পূর্ণ মডেলের তুলনায় মানের ক্ষতি জানা, ছোট, আর লিখে রাখা।
- প্রতিটা ছোট মডেল তার রেসিপি থেকে আবার বানানো যায়।

# শেখার বই

Optimisation-এ লাগে রৈখিক বীজগণিত আর numerical computing-এ শক্ত দখল, মডেল কীভাবে ভুল করে তার ভালো বোধ, আর GPU থেকে ফোনের processor পর্যন্ত hardware-এর ব্যবহারিক জ্ঞান।

## ধাপ ১: প্রোগ্রামিং আর টুল (সপ্তাহ ১–৪)
- **Python আর C++** (বেশির ভাগ দ্রুত kernel C++-এ)। [Python tutorial](https://docs.python.org/3/tutorial/)
- **Shell, Git, C++ project build করা:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git বই](https://git-scm.com/book/en/v2)
- **PyTorch আর Hugging Face Transformers:** [PyTorch tutorials](https://pytorch.org/tutorials/), [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)

**শেষে দেখাবেন:** একটা script, যা একটা ছোট মডেল লোড করে তার আকার, গতি আর ১০০টা পরীক্ষার প্রশ্নে স্কোর মেপে এক টেবিলে দেখায়।

## ধাপ ২: গণিত (সপ্তাহ ৫–১৪)
- **রৈখিক বীজগণিত:** matrix গুণ, norm, singular value decomposition, low-rank approximation; কেন কিছু weight অন্যগুলোর চেয়ে বেশি জরুরি। [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab), [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- **সংখ্যার প্রকাশ:** integer আর floating point, rounding, scale আর zero-point; quantisation-এর ভুল কীভাবে layer জুড়ে জমে।
- **ক্যালকুলাস আর দ্বিতীয় ক্রমের তথ্য:** gradient, Hessian, কিছু quantisation পদ্ধতি কী round করবে তা ঠিক করতে কেন দ্বিতীয় ক্রমের অনুমান ব্যবহার করে। [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Information theory:** শিক্ষক আর ছাত্র মডেলের আউটপুটের মধ্যে KL divergence, distillation loss। [Mathematics for Machine Learning](https://mml-book.github.io/)
- **পরিসংখ্যান:** ছোট মডেলকে পূর্ণ মডেলের সঙ্গে তুলনা: paired পার্থক্য, standard error। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)

**শেষে দেখাবেন:** একটা weight matrix-এর round-to-nearest ৪ bit quantisation হাতে implement করা, প্রতি সারির ভুল মাপা, তারপর group ধরে scale দিলে তা কীভাবে কমে দেখানো।

## ধাপ ৩: দক্ষ deep learning (সপ্তাহ ১৫–২৪)
- **কোর্স:** [MIT 6.5940 Efficient AI Computing (Song Han)](https://hanlab.mit.edu/courses/2024-fall-65940): pruning, quantisation, distillation, দক্ষ inference। লেকচারের ভিডিও আছে।
- **ভিডিও কোর্স:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), "Let's build GPT" পর্যন্ত।
- **Engine আর format:** ল্যাপটপ আর ফোনের জন্য [llama.cpp](https://github.com/ggml-org/llama.cpp) আর তার GGUF format।
- **GPU-র মূল বিষয়:** [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), অধ্যায় ১–৫।

**শেষে দেখাবেন:** আমাদের দলের একটা fine-tuned মডেল তিন আকারে (পূর্ণ, ৮ bit, ৪ bit) GPU ছাড়া একটা ল্যাপটপে চলছে, memory, প্রতি সেকেন্ডে token আর বাংলা পরীক্ষার স্কোরের টেবিলসহ।

## ধাপ ৪: দক্ষ (মাস ৬–৯ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Distilling the Knowledge in a Neural Network (2015)](https://arxiv.org/abs/1503.02531): শিক্ষক আর ছাত্র।
2. [DistilBERT (2019)](https://arxiv.org/abs/1910.01108): ব্যবহারে ভাষা-মডেলের distillation।
3. [LLM.int8() (2022)](https://arxiv.org/abs/2208.07339): outlier feature কেন সাধারণ ৮ bit rounding ভেঙে দেয়।
4. [SmoothQuant (2022)](https://arxiv.org/abs/2211.10438): কঠিনতা activation থেকে weight-এ সরানো।
5. [GPTQ (2022)](https://arxiv.org/abs/2210.17323): দ্বিতীয় ক্রমের তথ্য দিয়ে এক ধাপে quantisation।
6. [AWQ (2023)](https://arxiv.org/abs/2306.00978): সবচেয়ে জরুরি weight রক্ষা করা।
7. [QLoRA (2023)](https://arxiv.org/abs/2305.14314): ৪ bit মডেলের ওপর fine-tuning।
8. [SparseGPT (2023)](https://arxiv.org/abs/2301.00774): এক ধাপে বড় মডেল prune করা।
9. [Minitron (2024)](https://arxiv.org/abs/2407.14679): prune করে তারপর distillation, ছোট মডেলের একটা পরিবার বানাতে।

**শেষে দেখাবেন:** একটা নির্দিষ্ট ডিভাইসে পূর্ণ মডেলের বাংলা মানের ঠিক করা একটা অংশ ধরে রাখে, আমাদের মডেলের এমন সবচেয়ে ছোট সংস্করণের লিখিত সুপারিশ: পদ্ধতি, প্রতিটা মাপা সংখ্যা, আর কী চেষ্টা করে বাদ দেওয়া হলো। Team Lead আর একজন AI Evaluation Engineer পর্যালোচনা করবেন।
