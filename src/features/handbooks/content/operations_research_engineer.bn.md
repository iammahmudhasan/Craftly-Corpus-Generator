---
title: Research Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
গবেষকদের ধারণা বেশি, সেগুলোর কোড বানানোর সময় কম। Research engineer ধারণাকে এমন পরীক্ষায় বদলান যা ঠিকভাবে, দ্রুত আর বারবার একইভাবে চলে: training script, evaluation pipeline, data loader, আর এমন tool যা দিয়ে একজন গবেষক আগে একটা ধারণা যাচাইয়ের সময়ে পাঁচটা যাচাই করতে পারেন। একটা lab আদৌ কিছু খুঁজে পায় কি না, প্রায়ই সেটা ঠিক করে ভালো research engineering।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Research Lab-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Research Lab-এর প্রত্যেক গবেষক, Model দল (যাঁরা প্রমাণিত পদ্ধতি পান), Benchmark & Evaluation Researcher (evaluation-এর কোড), DevOps (compute আর storage)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. lab-এর কোড পড়ুন: training script, evaluation script, পরীক্ষা কীভাবে log হয়।
3. একটা পূর্ণ ছোট পরীক্ষা শুরু থেকে শেষ চালান আর প্রতিটা অংশের সময় মাপুন।
4. যা আপনাকে ধীর করেছে তার একটা ঠিক করে review করান।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। চলমান পরীক্ষা আর ব্যর্থ job দেখুন।
2. কোড লেখার আগে গবেষকের সঙ্গে একমত হোন পরীক্ষাটা কী দেখাবে।
3. আগে খুব ছোট ক্ষেত্রে পরীক্ষা করা কোড লিখুন; দেখুন loss কমছে আর সংখ্যার মানে হয়।
4. প্রতিটা run বারবার করা যায় এমন রাখুন: নির্দিষ্ট seed, রেকর্ড করা setting, code commit, data version।
5. log-এ লিখুন কী বানালেন, কী চালায়, আর কত সময় নেয়।

## প্রতি সপ্তাহে জমা
- গবেষকদের দেওয়া tool আর পরীক্ষা।
- lab-এর কোডে গতি বাড়ানো আর ঠিক করা bug।
- যে ফল bug-এর কারণে হয়েছে বলে সন্দেহ করেন।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| ফল অবিশ্বাস্য রকম ভালো | আগে bug খুঁজুন: ডেটা ফাঁস, ভুল label, training-এ পরীক্ষার ডেটা। |
| একটা run আবার করা যাচ্ছে না | কী রেকর্ড হয়নি খুঁজুন, আর এখন থেকে রেকর্ড করুন। |
| গবেষকেরা compute-এর অপেক্ষায় | কোড profile করুন; ২ গুণ দ্রুত script একটা নতুন ধারণার চেয়ে বেশি মূল্যবান। |
| দুই পরীক্ষা আলাদা evaluation কোড ব্যবহার করে | একটা ভাগ করা evaluation বানিয়ে দুটোই আবার চালান। |

## কখনো না
- পরীক্ষা না করা কোড থেকে গবেষককে সংখ্যা দেওয়া।
- ব্যবহারকারী সবাইকে না জানিয়ে evaluation কোড বদলানো।
- অন্যদের দরকার হতে পারে এমন পরীক্ষার log বা checkpoint মোছা।

## কাজ ভালো হচ্ছে কি না
- আপনার tool-এর কারণে গবেষকেরা সপ্তাহে বেশি ধারণা যাচাই করেন।
- log থেকে যে কেউ ফল আবার পেতে পারেন।
- ফল শেয়ার করার আগেই bug ধরা পড়ে।

# শেখার বই

## ধাপ ১: প্রোগ্রামিং (সপ্তাহ ১–৬)
- **Python আর PyTorch:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/)
- **Shell, Git, Linux:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **Training-এর চর্চা:** [Andrej Karpathy, A Recipe for Training Neural Networks](http://karpathy.github.io/2019/04/25/recipe/)

**শেষে দেখাবেন:** test, নির্দিষ্ট seed আর log করা setting-সহ একটা ছোট মডেলের training script, যা দুবার একই loss দেয়।

## ধাপ ২: গণিত (সপ্তাহ ৭–১৬)
- **রৈখিক বীজগণিত:** [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **ক্যালকুলাস আর optimisation:** gradient, backpropagation, Adam। [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **সম্ভাবনা আর পরিসংখ্যান:** seed আর variance, confidence interval। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Floating point:** precision, overflow, mixed precision-এ কেন সাবধান হতে হয়।

**শেষে দেখাবেন:** একটা ছোট network-এর backpropagation হাতে লেখা, PyTorch-এর gradient-এর সঙ্গে মেলানো।

## ধাপ ৩: deep learning engineering (সপ্তাহ ১৭–৩০)
- **ভিডিও কোর্স:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), পুরোটা।
- **কোর্স:** [Stanford CS336](https://stanford-cs336.github.io/): সব assignment।
- **বড় মাপ:** [The Ultra-Scale Playbook](https://huggingface.co/spaces/nanotron/ultrascale-playbook)
- **GPU-র মূল বিষয়:** [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), [Triton](https://github.com/triton-lang/triton)

**শেষে দেখাবেন:** দুটো GPU জুড়ে বাংলায় train করা একটা ছোট GPT, profiling, mixed precision, আবার শুরু করা যায় এমন checkpoint আর evaluation script-সহ।

## ধাপ ৪: দক্ষ (মাস ৮–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762)
2. [Mixed Precision Training (2017)](https://arxiv.org/abs/1710.03740)
3. [ZeRO (2019)](https://arxiv.org/abs/1910.02054)
4. [FlashAttention (2022)](https://arxiv.org/abs/2205.14135)
5. [Pythia (2023)](https://arxiv.org/abs/2304.01373) আর [OLMo (2024)](https://arxiv.org/abs/2402.00838): open, আবার করা যায় এমন training।

**শেষে দেখাবেন:** এমন একটা tool বা pipeline যা lab-এর পরীক্ষাকে মাপা যায় এমনভাবে দ্রুত বা বেশি নির্ভরযোগ্য করেছে, আগে-পরের সংখ্যা আর documentation-সহ। Team Lead আর দুজন গবেষক পর্যালোচনা করবেন।
