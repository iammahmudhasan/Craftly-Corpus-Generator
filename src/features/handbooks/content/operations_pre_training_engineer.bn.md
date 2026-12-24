---
title: Pre-training Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
Pre-training-এ ভাষা-মডেল ভাষাটাই শেখে: শত কোটি token, সপ্তাহের পর সপ্তাহ compute, আর একটা ভুলে সব নষ্ট হতে পারে। Craftly Alphabet-এর base মডেলের training আপনি পরিকল্পনা করবেন, চালাবেন আর নজরে রাখবেন, যাতে প্রতিটা GPU ঘণ্টা মডেলকে আরও ভালো করে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Model দলের Team Lead-কে, তার ওপরে COO (১)।
- **কাজ করবেন:** Data Engineer (training ডেটা দেন), Research Lab (বড় মাপে আপনি ব্যবহারের আগে তাঁরা ছোট মাপে ধারণা প্রমাণ করেন), AI Evaluation Engineer (প্রতিটা checkpoint মাপেন), Platform (run যে কম্পিউটার আর storage-এর ওপর চলে), Supervised Fine-Tuning Engineer (আপনার base মডেল নিয়ে পরের ধাপে কাজ করেন)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. চলমান run-এর training নোট পড়ুন: মডেলের আকার, ডেটার মিশ্রণ, learning-rate schedule, শেষ loss curve আর এ পর্যন্ত প্রতিটা ঘটনা।
3. রিপোজিটরি থেকে একটা ছোট run (কয়েক মিলিয়ন parameter-এর মডেল) নিজে চালান, আর noise-এর মধ্যে একই loss curve পান।
4. শেষ তিনটা checkpoint-এর evaluation রিপোর্ট পড়ুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। অন্য কিছুর আগে চলমান job-এর dashboard খুলুন।
2. loss, gradient norm, learning rate, প্রতি সেকেন্ডে token আর GPU memory দেখুন। গতকালের সঙ্গে মেলান।
3. loss spike, NaN, আটকে থাকা node, ধীর data loading খুঁজুন। অস্বাভাবিক কিছু থাকলে নতুন কাজের আগে সেটা সামলান।
4. পরের বদলটা আগে ছোট run-এ পরীক্ষা করুন: একবারে একটা বদল, লেখা hypothesis আর ফলসহ।
5. run log-এ লিখুন: কী বদলালেন, কেন, কী হলো। log-এ লাইন না থাকলে বদলটা হয়নি ধরে নেওয়া হবে।
6. দিন শেষ করার আগে নিশ্চিত হোন checkpoint সেভ হয়েছে, পড়া যায়, আর কপি আছে।

## প্রতি সপ্তাহে জমা
- কত token train হলো, সপ্তাহ শেষে loss আর throughput।
- ঘটনা (spike, restart, নষ্ট ঘণ্টা) আর তার কারণ।
- ছোট মাপের পরীক্ষা আর ফল, আর মূল run-এর জন্য প্রস্তাবিত একটা বদল।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| loss হঠাৎ বেড়ে গেল | step-টা লিখে রাখুন। কয়েকশো step-এ না সারলে শেষ ভালো checkpoint-এ ফিরে যান, আর ডেটার batch বাদ দিন বা খুলে দেখুন। |
| loss NaN হয়ে গেল | run থামান। precision setting, learning rate আর শেষ ডেটা batch দেখুন। কখনো চলতে দেবেন না। |
| throughput কমে গেল | মডেলে হাত দেওয়ার আগে ধীর node, data loading-এ আটকে যাওয়া বা ভরা disk খুঁজুন। |
| loss ভালো হচ্ছে কিন্তু evaluation স্কোর কমছে | সেদিনই AI Evaluation Engineer-কে জানান; ডেটার মিশ্রণ আর leak দেখুন। |
| কেউ মূল run তাড়াতাড়ি বদলাতে বলছে | আগে ছোট run-এ পরীক্ষা করুন। বড় run-এ শুধু পরীক্ষিত বদল যায়। |

## কখনো না
- মূল run-এ একসঙ্গে দুটো জিনিস বদলানো।
- কপি আর লিখিত অনুমোদন ছাড়া checkpoint মুছে ফেলা।
- Data দল যে ডেটা ছাড়েনি, বা sealed পরীক্ষার প্রশ্ন দিয়ে train করা।
- নির্দিষ্ট কাউকে দায়িত্ব না দিয়ে একদিন run-কে নজরের বাইরে রাখা।

## কাজ ভালো হচ্ছে কি না
- GPU ঘণ্টা কম নষ্ট হয়: restart আর rollback কম আর ছোট।
- run log দেখে যে কেউ কী হয়েছিল তা আবার বুঝতে পারেন।
- প্রতিটা checkpoint নিয়মিত পরীক্ষায় আগেরটার চেয়ে ভালো স্কোর করে।

# শেখার বই

এটা সবচেয়ে কঠিন পজিশনগুলোর একটা। লাগবে শক্ত গণিত, একদম গোড়া থেকে deep learning, GPU আর distributed training-এর systems জ্ঞান, আর সেই গবেষণাপত্রগুলো যা আজকের কাজের ধরন ঠিক করেছে। ক্রমে করুন। প্রতিটা ধাপের শেষে Team Lead-কে কিছু করে দেখাবেন।

## ধাপ ১: প্রোগ্রামিং আর টুল (সপ্তাহ ১–৪)
- **Python** উঁচু মাপে: class, generator, typing, profiling, টেস্ট। [Python tutorial](https://docs.python.org/3/tutorial/)
- **Shell, Git, দূরের মেশিন, tmux:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git বই](https://git-scm.com/book/en/v2)
- **NumPy আর PyTorch:** tensor, broadcasting, autograd, module, data loader। [PyTorch tutorials](https://pytorch.org/tutorials/)

**শেষে দেখাবেন:** PyTorch-এ একটা ছোট ডেটাসেটে train করা ছোট multilayer network, প্রতিটা লাইনের লিখিত ব্যাখ্যাসহ।

## ধাপ ২: গণিত (সপ্তাহ ৫–১৪)

### ২ক. রৈখিক বীজগণিত
- Vector, matrix, basis বদল হিসেবে matrix গুণ, rank, eigenvalue, singular value decomposition।
- কেন attention আসলে matrix গুণ, কেন low-rank জরুরি (LoRA, compression)।
- **ভিডিও:** [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **কোর্স:** [MIT 18.06 Linear Algebra (Gilbert Strang)](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)

### ২খ. ক্যালকুলাস আর optimisation
- Derivative, partial derivative, chain rule, Jacobian; একটা graph জুড়ে chain rule-ই হলো backpropagation।
- Gradient descent, momentum, Adam; learning-rate warm-up আর decay; বড় batch-এ কেন সাবধান হতে হয়।
- Convexity, আর তবু deep network কেন train হয়।
- **ভিডিও:** [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **বই (ফ্রি):** [Convex Optimization (Boyd ও Vandenberghe)](https://web.stanford.edu/~boyd/cvxbook/), অধ্যায় ১–৩ আর ৯।

### ২গ. সম্ভাবনা আর information theory
- Random variable, প্রত্যাশিত মান, variance, normal বিন্যাস; maximum likelihood।
- Entropy, cross-entropy, KL divergence; training loss কেন cross-entropy, আর perplexity মানে কী।
- **কোর্স:** [MIT 18.05 Introduction to Probability and Statistics](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **বই (ফ্রি):** [Mathematics for Machine Learning (Deisenroth, Faisal, Ong)](https://mml-book.github.io/): অধ্যায় ২–৭।

### ২ঘ. কম্পিউটারে সংখ্যা
- Floating point: fp32, bf16, fp16, fp8; overflow, underflow, loss scaling কেন লাগে।
- **পেপার:** [Mixed Precision Training (2017)](https://arxiv.org/abs/1710.03740)

**শেষে দেখাবেন:** softmax cross-entropy loss আর একটা attention layer-এর gradient হাতে বের করা, তারপর দুটোই PyTorch-এর autograd দিয়ে মিলিয়ে দেখা।

## ধাপ ৩: deep learning আর transformer (সপ্তাহ ১৫–২৪)
- **ভিডিও কোর্স:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html): পুরোটা, micrograd থেকে "Let's build GPT" আর tokenizer-এর লেকচার পর্যন্ত।
- **বই (ফ্রি):** [Dive into Deep Learning](https://d2l.ai/): optimisation, attention আর transformer-এর অধ্যায়।
- **বই (ফ্রি):** [Deep Learning (Goodfellow, Bengio, Courville)](https://www.deeplearningbook.org/): প্রথম খণ্ড আর অধ্যায় ৮।
- **কোড:** [nanochat (Karpathy)](https://github.com/karpathy/nanochat): tokenizer থেকে chat মডেল পর্যন্ত ছোট কিন্তু সম্পূর্ণ pipeline।
- বাংলার tokenizer: byte-level BPE, vocabulary-র আকার, একটা বাংলা বাক্যে কত token খরচ হয়।

**শেষে দেখাবেন:** বাংলা লেখায় একদম শুরু থেকে train করা ১–৫ কোটি parameter-এর GPT ধাঁচের মডেল, loss curve, নমুনা আউটপুট আর আপনি কী বদলাতেন তার ছোট নোটসহ।

## ধাপ ৪: বড় মাপে training (সপ্তাহ ২৫–৩৬)
- **কোর্স:** [Stanford CS336: Language Modeling from Scratch](https://stanford-cs336.github.io/): পুরো কোর্স, assignment-সহ।
- **নির্দেশিকা (ফ্রি):** [The Ultra-Scale Playbook: Training LLMs on GPU Clusters (Hugging Face)](https://huggingface.co/spaces/nanotron/ultrascale-playbook): data, tensor, pipeline আর context parallelism, ZeRO।
- **বই (ফ্রি):** [Machine Learning Engineering Open Book (Stas Bekman)](https://github.com/stas00/ml-engineering): hardware, debugging, অস্থিরতা, checkpoint।
- GPU: memory-র স্তর, attention কেন memory-bound, kernel কী। [CUDA C++ Programming Guide](https://docs.nvidia.com/cuda/cuda-c-programming-guide/), অধ্যায় ১–৫।
- একটা run মাপা: প্রতি সেকেন্ডে token, model FLOPs utilisation, সময় কোথায় যায় (profiling)।

**শেষে দেখাবেন:** একই ছোট মডেল দুই বা তার বেশি GPU-তে data parallelism দিয়ে, তারপর ZeRO দিয়ে train করা; প্রতিটার memory আর throughput-এর টেবিল, আর profiler trace-এর ব্যাখ্যা।

## ধাপ ৫: দক্ষ (মাস ৯–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762): transformer।
2. [Language Models are Few-Shot Learners (GPT-3, 2020)](https://arxiv.org/abs/2005.14165): বড় মাপ কী দেয়।
3. [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361) আর [Chinchilla (2022)](https://arxiv.org/abs/2203.15556): compute কীভাবে মডেলের আকার আর ডেটার মধ্যে ভাগ করতে হয়।
4. [Decoupled Weight Decay Regularization (AdamW, 2017)](https://arxiv.org/abs/1711.05101)।
5. [RoFormer: rotary position embedding (2021)](https://arxiv.org/abs/2104.09864) আর [GQA (2023)](https://arxiv.org/abs/2305.13245): এখনকার বেশির ভাগ মডেলের দুটো সিদ্ধান্ত।
6. [FlashAttention (2022)](https://arxiv.org/abs/2205.14135) আর [FlashAttention-2 (2023)](https://arxiv.org/abs/2307.08691): memory-র স্তর মেনে attention।
7. [Megatron-LM (2019)](https://arxiv.org/abs/1909.08053) আর [ZeRO (2019)](https://arxiv.org/abs/1910.02054): মডেলকে অনেক GPU-তে ভাগ করা।
8. [Tensor Programs V: μTransfer (2022)](https://arxiv.org/abs/2203.03466): ছোট মডেলে setting ঠিক করে বড় মডেলে নিয়ে যাওয়া।
9. [LLaMA (2023)](https://arxiv.org/abs/2302.13971) আর [The Llama 3 Herd of Models (2024)](https://arxiv.org/abs/2407.21783): open মডেলের পুরো রেসিপি, কোথায় কী ভুল হয়েছিল তাসহ।
10. [Pythia (2023)](https://arxiv.org/abs/2304.01373) আর [OLMo (2024)](https://arxiv.org/abs/2402.00838): প্রতিটা checkpoint আর ডেটাসহ open training run।
11. [Scaling Data-Constrained Language Models (2023)](https://arxiv.org/abs/2305.16264): যথেষ্ট লেখা না থাকলে কী করতে হয়, যা বাংলার সাধারণ অবস্থা।
12. [DiLoCo (2023)](https://arxiv.org/abs/2311.08105) আর [SWARM Parallelism (2023)](https://arxiv.org/abs/2301.11913): ধীর সংযোগে জোড়া কম্পিউটার জুড়ে training।

**শেষে দেখাবেন:** Team Lead যে আকারের মডেল বলবেন তার লিখিত training পরিকল্পনা: compute বাজেট, মডেলের গঠন, ডেটার মিশ্রণ, schedule, parallelism, নিজের ছোট run থেকে scaling-law fit করে প্রত্যাশিত loss, আর ঝুঁকি। Team Lead আর একজন Research Scientist এটা পর্যালোচনা করবেন।
