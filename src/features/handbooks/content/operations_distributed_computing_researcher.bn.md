---
title: Distributed Computing Researcher
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
বড় lab-গুলো এক ভবনে হাজার হাজার GPU-তে train করে, যেগুলো খুব দ্রুত সংযোগে জোড়া। আমাদের compute প্রায়ই এমন মেশিনে ছড়ানো, যাদের সঙ্গে যোগাযোগ ধীর, যারা আসে আর যায়, আর সব একরকম না। আপনি গবেষণা করবেন এই অবস্থায় কীভাবে ভালোভাবে মডেল train করা আর চালানো যায়: মেশিনের মধ্যে কম ডেটা পাঠানো, কোনো মেশিন চলে গেলেও কাজ চালিয়ে যাওয়া, ধীর আর দ্রুত মেশিনের ভারসাম্য রাখা, আর কোনো মেশিন ভুল ফল পাঠালেও ঠিক থাকা।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Research Lab-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Pre-training Engineer আর Inference & Serving Engineer (আপনার প্রমাণ করা জিনিস ব্যবহার করেন), Algorithms & Optimization Researcher, Security (যে মেশিনকে বিশ্বাস করা যায় না), আমাদের compute চালানো ছোট দল।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. distributed training নিয়ে lab-এর নোট আর খোলা প্রশ্ন পড়ুন।
3. দুটো মেশিনে (বা দুটো process-এ) একটা ছোট data-parallel training চালান, আর হিসাবে কত সময় আর যোগাযোগে কত সময় গেল মাপুন।
4. এক পাতা লিখুন: ধীর সংযোগে training-এর একটা খরচ আর এমন একটা পরীক্ষা যা সেটা কমাবে।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। পরীক্ষাগুলো দেখুন।
2. আগে simulation: আসল মেশিনে যাওয়ার আগে নিয়ন্ত্রিত পরীক্ষায় দেরি যোগ করুন, bandwidth সীমিত করুন, মেশিন ফেলে দিন।
3. তিনটা জিনিস মাপুন: মডেলের শেষ মান, সেখানে পৌঁছাতে সময়, আর কত byte পাঠানো হলো।
4. প্রতিটা পদ্ধতিকে সমান compute-এ সাধারণ data-parallel training-এর সঙ্গে তুলনা করুন।
5. log-এ লিখুন: setup, network-এর অবস্থা, তিনটা সংখ্যা, আর কোনো ব্যর্থতা দেখলে সেটা।

## প্রতি সপ্তাহে জমা
- পরীক্ষা, প্রতিটার মান, সময় আর byte-সহ।
- একটা নোট: কোন network অবস্থায় কী কাজ করে, আর আপনি কতটা নিশ্চিত।
- প্রমাণিত প্রতিটা পদ্ধতির জন্য setting আর কোন অবস্থায় পরীক্ষা হয়েছে তাসহ হস্তান্তরের নোট।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| পদ্ধতিতে bandwidth বাঁচে কিন্তু মডেল খারাপ হয় | দুটো সংখ্যাই জানান; কোথায় এই বিনিময় মেনে নেওয়া যায় খুঁজুন। |
| step-এর মাঝখানে একটা মেশিন চলে যায় | নিশ্চিত করুন training চলতে থাকে আর বড়জোর ওই মেশিনের কাজটুকু হারায়; ইচ্ছা করে ঘটিয়ে পরীক্ষা করুন। |
| কোনো মেশিন ভুল ফল পাঠাতে পারে | ধরে নিন পাঠাবে। কোনো ফল বিশ্বাস করার আগে robust aggregation আর যাচাই পরীক্ষা করুন। |
| simulation-এ কাজ করে, আসল মেশিনে না | আসল network মাপুন; simulation কিছু বাদ দিয়েছে। সেটা ঠিক করুন। |

## কখনো না
- শেষ মান না জানিয়ে গতি জানানো।
- ধরে নেওয়া যে প্রতিটা মেশিন সৎ বা সবসময় চালু।
- আসলে ত্রুটি না ঘটিয়ে ত্রুটি-সহনশীলতার দাবি পরীক্ষা।
- সদস্যদের সম্মতি ছাড়া তাঁদের মেশিনে পরীক্ষা চালানো।

## কাজ ভালো হচ্ছে কি না
- ধীর সংযোগে training দ্রুত সংযোগের মানের কাছাকাছি পৌঁছায়, আর ব্যবধান মাপা থাকে।
- মেশিন যাওয়া-আসার মধ্যেও আমাদের training টিকে থাকে।
- প্রতিটা পদ্ধতি যে অবস্থা সামলানোর দাবি করে, সেই অবস্থায় পরীক্ষিত।

# শেখার বই

Distributed computing হলো systems engineering আর optimisation-এর মিলন। Network আর মেশিন কীভাবে ব্যর্থ হয়, আর update দেরিতে, সংকুচিত বা ভুল এলে gradient পদ্ধতি কেমন আচরণ করে, দুটোই বুঝতে হবে।

## ধাপ ১: প্রোগ্রামিং আর systems (সপ্তাহ ১–৮)
- **Python, PyTorch, Git, Linux:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **Networking-এর মূল বিষয়:** latency বনাম bandwidth, TCP, একবার আসা-যাওয়ার খরচ।
- **PyTorch distributed:** process, all-reduce, data parallelism।

**শেষে দেখাবেন:** কয়েকটা process জুড়ে একটা ছোট মডেলের data-parallel training, process-সংখ্যার বিপরীতে প্রতি step-এর সময়ের plot-সহ।

## ধাপ ২: গণিত (সপ্তাহ ৯–১৮)
- **রৈখিক বীজগণিত আর ক্যালকুলাস:** [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Optimisation:** পুরোনো বা সংকুচিত gradient-সহ SGD, local SGD, মডেলের গড় নেওয়া কেন কাজ করে। [Convex Optimization (Boyd ও Vandenberghe)](https://web.stanford.edu/~boyd/cvxbook/)
- **সম্ভাবনা:** ব্যর্থতার হার, মেশিন চলে গেলে প্রত্যাশিত সময়, যাচাইয়ের জন্য sampling। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **খরচের মডেল:** latency, bandwidth আর মেশিন-সংখ্যা থেকে all-reduce-এর সময়; হিসাব বনাম যোগাযোগ।

**শেষে দেখাবেন:** latency, bandwidth আর মেশিন-সংখ্যা থেকে ধাপ ১-এর training-এর প্রতি step-এর সময় অনুমান করে এমন খরচের মডেল, মাপা সংখ্যার সঙ্গে মেলানো।

## ধাপ ৩: distributed systems আর parallel training (সপ্তাহ ১৯–৩২)
- **কোর্স:** [MIT 6.5840 Distributed Systems](https://pdos.csail.mit.edu/6.824/): Raft-সহ লেকচার আর lab। লেকচারের ভিডিও কোর্সের পাতায় দেওয়া।
- **বই:** [The Ultra-Scale Playbook (Hugging Face)](https://huggingface.co/spaces/nanotron/ultrascale-playbook): data, tensor, pipeline আর expert parallelism।
- **কোর্স:** [Stanford CS336](https://stanford-cs336.github.io/): parallelism-এর লেকচার।

**শেষে দেখাবেন:** একটা ছোট মডেলের training, যেখানে run চলার সময় ইচ্ছা করে মেশিন যায় আর আসে, আর কিছু ব্যর্থ না হওয়া run-এর সঙ্গে শেষ মানের তুলনা।

## ধাপ ৪: গবেষণা (মাস ৮–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [GPipe (2018)](https://arxiv.org/abs/1811.06965) আর [Megatron-LM (2019)](https://arxiv.org/abs/1909.08053)
2. [Efficient Large-Scale Language Model Training on GPU Clusters (2021)](https://arxiv.org/abs/2104.04473)
3. [ZeRO (2019)](https://arxiv.org/abs/1910.02054)
4. [Deep Gradient Compression (2017)](https://arxiv.org/abs/1712.01887)
5. [Byzantine-Tolerant Machine Learning, Krum (2017)](https://arxiv.org/abs/1703.02757): কিছু মেশিন মিথ্যা বললেও training।
6. [Distributed Deep Learning in Open Collaborations (2021)](https://arxiv.org/abs/2106.10207): স্বেচ্ছাসেবকেরা মিলে একটা বাংলা মডেল train করেছিলেন।
7. [SWARM Parallelism (2023)](https://arxiv.org/abs/2301.11913): অনির্ভরযোগ্য, মিশ্র মেশিনে training।
8. [DiLoCo (2023)](https://arxiv.org/abs/2311.08105): কম যোগাযোগে training।
9. [INTELLECT-1 Technical Report (2024)](https://arxiv.org/abs/2412.01152): কয়েকটা মহাদেশ জুড়ে train করা 10B মডেল।
10. [Petals (2022)](https://arxiv.org/abs/2209.01188): অনেক মানুষের মেশিন জুড়ে বড় মডেল চালানো।

**শেষে দেখাবেন:** ধীর, অনির্ভরযোগ্য মেশিনে training ভালো করে এমন একটা পদ্ধতির লেখা, simulation আর আসল মেশিনে পরীক্ষিত, সাধারণ data parallelism-এর তুলনায় মান, সময় আর byte-সহ, হস্তান্তরের নোট আর অন্য দুজন গবেষকের পর্যালোচনাসহ।
