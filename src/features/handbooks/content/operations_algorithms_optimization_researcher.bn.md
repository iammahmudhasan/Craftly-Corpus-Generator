---
title: Algorithms & Optimization Researcher
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
বড় lab-গুলোর চেয়ে আমাদের compute কম, তাই দক্ষতার প্রতিটা লাভ দ্বিগুণ দামি। আপনি খুঁজবেন কম compute আর memory-তে একই মানের মডেল পাওয়ার উপায়: আরও ভালো optimiser আর learning-rate schedule, ছোট মডেল থেকে বড় মডেলে বয়ে নেওয়া যায় এমন setting, কম খরচের attention আর architecture, দ্রুত kernel। প্রতিটা ছোট মডেলে প্রমাণ করে Model দলকে দেবেন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Research Lab-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Pre-training Engineer (আপনার ফল নেন), Model Optimization আর Inference & Serving Engineer (training-এর পরের দক্ষতা), Distributed Computing Researcher (যোগাযোগের খরচ), Research Scientist।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. Model দলের এখনকার training রেসিপি পড়ুন: optimiser, schedule, architecture আর throughput।
3. সেই রেসিপিতে একটা ছোট মডেল train করে খরচ করা compute-এর বিপরীতে loss মাপুন।
4. এক পাতা লিখুন: কোথায় compute নষ্ট হচ্ছে বলে মনে হয়, আর কীভাবে যাচাই করবেন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। পরীক্ষাগুলো দেখুন।
2. সমান step-এ না, সমান compute-এ তুলনা করুন। FLOPs বা GPU-ঘণ্টার বিপরীতে loss আঁকুন।
3. তুলনা করা প্রতিটা পদ্ধতির জন্য learning rate sweep করুন; শুধু একটা learning rate-এ জেতা পদ্ধতি আসলে জেতেনি।
4. মডেল বড় হলে লাভ টেকে কি না দেখতে দুই-তিনটা আকারে পরীক্ষা করুন।
5. log-এ লিখুন: বদল, compute, loss curve, পরের কাজের স্কোর, আর memory বা কোডে খরচ।

## প্রতি সপ্তাহে জমা
- compute-এর বিপরীতে loss-এর plot-সহ পরীক্ষা।
- একটা নোট: কী compute বাঁচায়, কতটা, কোন আকারে, আর আপনি কতটা নিশ্চিত।
- প্রমাণিত প্রতিটা বদলের জন্য সঠিক setting-সহ হস্তান্তরের নোট।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| নতুন optimiser শুরুতে জেতে, শেষে হারে | schedule-এর শেষ পর্যন্ত চালান; শুরুর curve বিভ্রান্ত করে। |
| বড় আকারে লাভ হারিয়ে যায় | জানান; width-এর সঙ্গে learning rate বদলাতে হয় কি না দেখুন। |
| দ্রুত kernel সামান্য আলাদা সংখ্যা দেয় | নেওয়ার আগে পার্থক্য আর loss-এ তার প্রভাব মাপুন। |
| বদলে compute বাঁচে কিন্তু কোড জটিল হয় | লাভের পাশে রক্ষণাবেক্ষণের খরচও লিখুন। |

## কখনো না
- প্রতি step-এর খরচ আলাদা হলে সমান step-এ পদ্ধতির তুলনা।
- একটা learning rate বা একটা seed থেকে লাভ জানানো।
- আবার বানানোর সঠিক setting ছাড়া বদল হস্তান্তর।

## কাজ ভালো হচ্ছে কি না
- আপনার বদলের কারণে Model দলের run কম compute-এ একই loss-এ পৌঁছায়।
- আমরা আসলে যে আকারে train করি, সেখানে আপনার লাভ টেকে।
- প্রতিটা দাবির সঙ্গে তার পক্ষের plot থাকে।

# শেখার বই

Research Lab-এ এই পজিশনে সবচেয়ে গভীর গণিত লাগে: numerical রৈখিক বীজগণিত, optimisation তত্ত্ব, আর সময় কোথায় যায় বুঝতে যথেষ্ট hardware জ্ঞান।

## ধাপ ১: প্রোগ্রামিং আর টুল (সপ্তাহ ১–৬)
- **Python, PyTorch, Git:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **Profiling:** একটা training step-এ সময় কোথায় যায়; PyTorch profiler।
- **Paper পড়া:** [S. Keshav, How to Read a Paper](https://www.cs.princeton.edu/courses/archive/fall10/cos597B/papers/howtoread-keshav.pdf)

**শেষে দেখাবেন:** একটা ছোট transformer-এর এক training step-এর profile, attention, matrix গুণ আর ডেটা লোডে সময়ের ভাগসহ।

## ধাপ ২: গণিত (সপ্তাহ ৭–২০)
- **রৈখিক বীজগণিত:** [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), তারপর [MIT 18.065, Matrix Methods in Data Analysis, Signal Processing, and Machine Learning](https://ocw.mit.edu/courses/18-065-matrix-methods-in-data-analysis-signal-processing-and-machine-learning-spring-2018/): SVD, low rank, randomised পদ্ধতি।
- **Optimisation:** convexity, gradient descent আর তার অভিসৃতি, momentum, adaptive পদ্ধতি, learning-rate schedule। [Convex Optimization (Boyd ও Vandenberghe), ফ্রি বই](https://web.stanford.edu/~boyd/cvxbook/)
- **ক্যালকুলাস:** Jacobian আর Hessian, loss-এর বক্রতা। [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **সম্ভাবনা:** gradient-এর noise, batch size আর learning rate কেন একে অপরকে প্রভাবিত করে। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **Compute গোনা:** transformer-এর forward আর backward pass-এর FLOPs; weight, optimiser state আর activation-এর memory।

**শেষে দেখাবেন:** মসৃণ convex function-এ gradient descent-এর অভিসৃতির হার প্রমাণ, আর আপনার ছোট মডেলের এক training step-এর FLOPs আর memory হাতে গুনে profiler-এর সঙ্গে মেলানো।

## ধাপ ৩: deep learning আর দক্ষ মডেল (সপ্তাহ ২১–৩২)
- **ভিডিও কোর্স:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html)
- **কোর্স:** [Stanford CS336](https://stanford-cs336.github.io/): architecture, kernel, parallelism আর scaling-এর লেকচার।
- **কোর্স:** [MIT 6.5940 Efficient AI Computing](https://hanlab.mit.edu/courses/2024-fall-65940)
- **GPU প্রোগ্রামিং:** [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), আর Python-এ kernel লেখার জন্য [Triton](https://github.com/triton-lang/triton)।

**শেষে দেখাবেন:** তিনটা মডেল-আকারে AdamW-এর learning-rate sweep, compute-এর বিপরীতে loss-সহ, আর একটা operation-এর জন্য PyTorch-এর চেয়ে দ্রুত একটা fused kernel।

## ধাপ ৪: গবেষণা (মাস ৮–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Adam (2014)](https://arxiv.org/abs/1412.6980) আর [AdamW (2017)](https://arxiv.org/abs/1711.05101)
2. [An Empirical Model of Large-Batch Training (2018)](https://arxiv.org/abs/1812.06162): gradient noise scale।
3. [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361)
4. [Tensor Programs V, μP (2022)](https://arxiv.org/abs/2203.03466): ছোট থেকে বড় মডেলে বয়ে নেওয়া যায় এমন setting।
5. [GLU Variants Improve Transformer (2020)](https://arxiv.org/abs/2002.05202)
6. [Mixture of experts (2017)](https://arxiv.org/abs/1701.06538) আর [Switch Transformers (2021)](https://arxiv.org/abs/2101.03961)
7. [FlashAttention (2022)](https://arxiv.org/abs/2205.14135): memory-র চলাচল ঘিরে সাজানো attention।
8. [Mamba (2023)](https://arxiv.org/abs/2312.00752): attention ছাড়া sequence মডেল।

**শেষে দেখাবেন:** একটা নির্দিষ্ট loss-এ পৌঁছানোর compute কমায় এমন একটা বদলের লেখা, তিনটা আকারে learning-rate sweep আর seed দিয়ে প্রমাণিত, হস্তান্তরের নোট আর অন্য দুজন গবেষকের পর্যালোচনাসহ।
