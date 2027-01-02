---
title: Machine Learning Engineer
updated: ২ জানুয়ারি ২০২৭
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
Craftly Alphabet এখানেই ট্রেনিং পায়, এখানেই তার আচরণ শেখে, আর এখান থেকেই মানুষের কাছে যায়। একটা ট্রেনিং চালাতে কয়েক দিন যন্ত্র লাগে, আর একটা অসাবধান বদল সবটা নষ্ট করতে পারে। আপনি দেখেন প্রতিটা ঘণ্টার কম্পিউটিং যেন আরও ভালো মডেলে বদলায়, আর মাপা হয়নি এমন কিছু যেন মানুষের কাছে না যায়।

## এই পদের কাজের ভাগ
এই পদের প্রত্যেকে এর একটা ভাগের দায়িত্বে থাকেন। কোনটা আপনার, আপনার chief বা head বলে দেবেন; এই হ্যান্ডবুকের ওপরের বাক্সে সেটা দেখা যায়।

### Main model training · মূল মডেল ট্রেনিং
Craftly Alphabet-এর মূল ট্রেনিং চালাবেন। কোন ডেটা কতটা যাবে ঠিক করবেন, গ্রাফ দেখবেন, খারাপ হলে আগের ভালো জায়গায় ফিরবেন।

**প্রতি সপ্তাহে:** কত টোকেন শেখানো হলো, loss কত, কী সমস্যা হলো।

### Fine-tuning
আমাদের কেস দিয়ে মডেলকে ৬টা আচরণ শেখাবেন: খুঁজে পড়া, থামা, প্রশ্ন করা, ঠিক করে বলা, পরে ফিরে আসা, হিসাব বোঝানো।

**প্রতি সপ্তাহে:** নতুন সংস্করণ আর কোন আচরণ কত ভালো হলো।

### Learning from rewards (RL) · পুরস্কার দিয়ে শেখানো (RL)
ঠিক উত্তরে নম্বর দিয়ে মডেলকে শেখাবেন। গ্রহণ করা ২২৮টা coding task এখানে লাগবে। মডেল ফাঁকি দিয়ে নম্বর নিচ্ছে কি না ধরবেন।

**প্রতি সপ্তাহে:** নম্বর কত বাড়ল, কয়টা ফাঁকি ধরা পড়ল।

### Small and fast models · মডেল ছোট ও দ্রুত করা
মডেল ছোট করবেন, যাতে ২৪ GB-র Mac mini-তে চলে। মান কতটা কমল মাপবেন।

**প্রতি সপ্তাহে:** সাইজ, গতি আর মানের তুলনা।

### Serving the model · মডেল চালু রাখা
মডেল সার্ভারে চালাবেন, যাতে সবাই ব্যবহার করতে পারে। একসঙ্গে অনেকে এলে লাইন সামলাবেন।

**প্রতি সপ্তাহে:** উত্তর দিতে কত সেকেন্ড, কতবার বন্ধ ছিল, খরচ কত।

## AI কী করে, আপনি কী ঠিক করেন
AI ট্রেনিংয়ের কোড আর গ্রাফ বানাবে। ট্রেনিং থামানো বা চালিয়ে যাওয়া মানুষ ঠিক করবে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Head of Engineering & Research-কে, তাঁর ওপরে Chief Technology Officer।
- **কাজ করবেন:** AI Evaluation Engineer (প্রতিটা সংস্করণ তাঁরা মাপেন), Applied AI Researcher (ধারণা আগে ছোট করে প্রমাণ হয়, তারপর আপনি বড় করে চালান), Operations-এর Data Engineer (ট্রেনিং সেট), Platform Engineer (যন্ত্র আর জায়গা), Peer-to-Peer Network Engineer (অন্যের কম্পিউটারে ট্রেনিং), Security Team-এর AI Model Security Engineer।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. শেষ ট্রেনিংয়ের নোট পড়ুন: ডেটা, setting, গ্রাফ আর প্রতিটা ঘটনা।
3. repository থেকে একটা ছোট ট্রেনিং নিজে আবার চালান, আর গ্রাফ যেন আগেরটার মতোই আসে।
4. corpus-এর ১০০টা কেস পড়ুন, যাতে জানেন মডেলকে কী শেখানো হয়।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। সবার আগে চলতে থাকা কাজটা দেখুন: loss, গতি, memory, ভুল।
2. একবারে একটা জিনিস বদলান, আগে ছোট ট্রেনিংয়ে, কী আশা করছেন লিখে রেখে।
3. প্রতিটা বদল log-এ লিখুন: কী, কেন, কী হলো। log-এ লাইন নেই মানে বদলটা হয়নি।
4. নতুন প্রতিটা সংস্করণ কেউ ব্যবহারের আগে AI Evaluation Engineer-দের হাতে দিন।
5. কাজ থামানোর আগে দেখুন checkpoint রাখা হয়েছে, পড়া যায়, আর কপি হয়েছে।

## প্রতি সপ্তাহে জমা
- কী ট্রেনিং হলো, তাতে কী বদলাল।
- নতুন সংস্করণে AI Evaluation Engineer-দের নম্বর, error-সহ।
- সমস্যা: loss লাফানো, বন্ধ হওয়া, নষ্ট হওয়া ঘণ্টা, আর আপনি কী করলেন।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| loss হঠাৎ লাফায় বা NaN হয় | থামুন, শেষ ভালো checkpoint-এ ফিরুন, কোন batch বা বদলে এমন হলো খুঁজুন। |
| নম্বর আশার চেয়ে অনেক ভালো | সন্দেহ করুন পরীক্ষার প্রশ্ন ট্রেনিং ডেটায় ঢুকেছে। AI Evaluation Engineer-দের জিজ্ঞেস করুন। |
| মডেল কাজ না করেই নম্বর পাচ্ছে | এটা ফাঁকি: reward ঠিক করুন, AI Evaluation Engineer-দের জানান। |
| যন্ত্রগুলো অন্য কাজে লাগবে | আগে checkpoint রাখুন, তারপর ছেড়ে দিন। |

## কখনো না
- sealed কেস বা পরীক্ষার প্রশ্ন দিয়ে ট্রেনিং।
- না মেপে কোনো মডেল মানুষের সামনে দেওয়া।
- লিখিত অনুমতি ছাড়া checkpoint বা ট্রেনিং ডেটা মোছা।

## কাজ ভালো হচ্ছে কি না
- প্রতিটা ট্রেনিং তার log থেকে আবার চালানো যায়।
- প্রতিটা সংস্করণ ঠিক করা মাপে আগেরটার চেয়ে ভালো, নয়তো কেন নয় আমরা জানি।
- কম্পিউটিংয়ের সময় খুব কম নষ্ট হয়।

# শেখার বই

এই পজিশনে সত্যিকারের গণিত, গোড়া থেকে deep learning আর যন্ত্রের কিছু জ্ঞান লাগে। ধাপগুলো ক্রমে শেষ করুন। ধাপ ৪ আপনার নিজের কাজের ভাগের অংশ।

## ধাপ ১: প্রোগ্রামিং আর হাতিয়ার (সপ্তাহ ১–৪)
- **Python**, ভালোভাবে: [Python tutorial](https://docs.python.org/3/tutorial/)
- **Shell, Git, দূরের যন্ত্র:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/), [Pro Git book](https://git-scm.com/book/en/v2)
- **PyTorch:** tensor, autograd, module, data loader। [PyTorch tutorials](https://pytorch.org/tutorials/)

**শেষে দেখাবেন:** PyTorch-এ ছোট একটা ডেটাসেটে প্রশিক্ষিত একটা ছোট network, প্রতিটা লাইনের ব্যাখ্যাসহ।

## ধাপ ২: গণিত (সপ্তাহ ৫–১৪)
- **Linear algebra:** [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab), [MIT 18.06 Linear Algebra](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- **Calculus আর optimisation:** chain rule, gradient, Adam, learning rate-এর সূচি। [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **সম্ভাবনা আর তথ্য:** likelihood, cross-entropy, KL divergence। [MIT 18.05 Introduction to Probability and Statistics](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/), [Mathematics for Machine Learning](https://mml-book.github.io/)
- **কম্পিউটারে সংখ্যা:** fp32, bf16, fp8, আর loss scaling কেন লাগে। [Mixed Precision Training (2017)](https://arxiv.org/abs/1710.03740)

**শেষে দেখাবেন:** softmax cross-entropy loss-এর gradient হাতে বের করা, তারপর PyTorch-এর autograd দিয়ে মেলানো।

## ধাপ ৩: transformer (সপ্তাহ ১৫–২৪)
- **ভিডিও কোর্স:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), পুরোটা।
- **বই (ফ্রি):** [Dive into Deep Learning](https://d2l.ai/): optimisation, attention আর transformer।
- **কোড:** [nanochat (Karpathy)](https://github.com/karpathy/nanochat): tokenizer থেকে chat model পর্যন্ত ছোট একটা pipeline।
- **কোর্স:** [Stanford CS336: Language Modeling from Scratch](https://stanford-cs336.github.io/)

**শেষে দেখাবেন:** বাংলা লেখায় গোড়া থেকে প্রশিক্ষিত ১ থেকে ৫ কোটি parameter-এর একটা GPT ধরনের মডেল, loss-এর গ্রাফ আর নমুনা উত্তরসহ।

## ধাপ ৪: আপনার কাজের ভাগ (সপ্তাহ ২৫–৩৬)
- **মূল মডেল ট্রেনিং:** [The Ultra-Scale Playbook (Hugging Face)](https://huggingface.co/spaces/nanotron/ultrascale-playbook), [Machine Learning Engineering Open Book](https://github.com/stas00/ml-engineering), [Training Compute-Optimal Large Language Models (2022)](https://arxiv.org/abs/2203.15556)
- **Fine-tuning:** [Hugging Face TRL](https://github.com/huggingface/trl), [LoRA (2021)](https://arxiv.org/abs/2106.09685), [QLoRA (2023)](https://arxiv.org/abs/2305.14314), [Tülu 3 (2024)](https://arxiv.org/abs/2411.15124)
- **পুরস্কার দিয়ে শেখানো (RL):** [Reinforcement Learning: An Introduction (Sutton and Barto)](http://incompleteideas.net/book/the-book-2nd.html), [OpenAI Spinning Up](https://spinningup.openai.com/), [Direct Preference Optimization (2023)](https://arxiv.org/abs/2305.18290), [DeepSeekMath (2024)](https://arxiv.org/abs/2402.03300)
- **মডেল ছোট ও দ্রুত করা:** [MIT 6.5940 Efficient AI Computing](https://hanlab.mit.edu/courses/2024-fall-65940), [llama.cpp](https://github.com/ggml-org/llama.cpp), [GPTQ (2022)](https://arxiv.org/abs/2210.17323), [AWQ (2023)](https://arxiv.org/abs/2306.00978)
- **মডেল চালু রাখা:** [vLLM](https://github.com/vllm-project/vllm), [PagedAttention (2023)](https://arxiv.org/abs/2309.06180), [Speculative Decoding (2022)](https://arxiv.org/abs/2211.17192)

**শেষে দেখাবেন:** আপনার ভাগে একটা বদল, আগের সংস্করণের সঙ্গে মাপা, একজন AI Evaluation Engineer-এর সংখ্যা আর পড়া বিশটা উদাহরণসহ।

## ধাপ ৫: বিশেষজ্ঞ (মাস ৯–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Attention Is All You Need (2017)](https://arxiv.org/abs/1706.03762)
2. [Scaling Laws for Neural Language Models (2020)](https://arxiv.org/abs/2001.08361)
3. [Training language models to follow instructions with human feedback (2022)](https://arxiv.org/abs/2203.02155)
4. [The Llama 3 Herd of Models (2024)](https://arxiv.org/abs/2407.21783) আর [OLMo (2024)](https://arxiv.org/abs/2402.00838): খোলা পুরো রেসিপি।
5. [Scaling Data-Constrained Language Models (2023)](https://arxiv.org/abs/2305.16264): যথেষ্ট লেখা না থাকলে কী করা যায়, বাংলার সাধারণ অবস্থা।
6. [DiLoCo (2023)](https://arxiv.org/abs/2311.08105): ধীর সংযোগের কম্পিউটারে ট্রেনিং।
7. [Concrete Problems in AI Safety (2016)](https://arxiv.org/abs/1606.06565): ট্রেনিং কীভাবে ভুল পথে যায়।

**শেষে দেখাবেন:** মডেলের পরের সংস্করণের লিখিত পরিকল্পনা: ডেটা, কম্পিউটিং, setting, কী ফল আশা করছেন আর ঝুঁকি। Head of Engineering & Research আর একজন AI Evaluation Engineer পর্যালোচনা করবেন।
