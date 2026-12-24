---
title: Supervised Fine-Tuning Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
Base মডেল লেখা চালিয়ে যেতে পারে, কিন্তু এখনো নির্দেশ মানতে, tool ব্যবহার করতে বা "জানি না" বলতে পারে না। Supervised fine-tuning সেটা শেখায়, Data দলের লেখা কেস দিয়ে। আপনি আমাদের corpus থেকে এমন মডেল বানাবেন যা কেসগুলোর মতো উত্তর দেয়।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Model দলের Team Lead-কে, তার ওপরে COO (১)।
- **কাজ করবেন:** Data Engineer (policy আর hash-সহ training set), Bangla Language Data Specialist আর Data Quality Reviewer (কেসগুলো নিজে), AI Evaluation Engineer (প্রতিটা fine-tuned মডেল মাপেন), Pre-training Engineer (base মডেল), RL Engineer (আপনার মডেল থেকে শুরু করেন)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. ছয়টা behaviour জুড়ে corpus থেকে ২০০টা কেস পড়ুন। মডেলকে কী শেখানো হচ্ছে, তা জানতেই হবে।
3. শেষ fine-tuning রিপোর্ট পড়ুন: base checkpoint, training set-এর সংস্করণ, setting, স্কোর।
4. শেষ fine-tuning run একটা ছোট base মডেলে আবার চালান, আর লেখা error-এর মধ্যে একই স্কোর পান।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। চলমান job আর evaluation log দেখুন।
2. পরের প্রশ্ন বাছুন, যেমন "না বলার কেস যোগ করলে কি ভুল উত্তর কমে, অথচ মডেল অকারণে না বলা বাড়ায় না?"
3. নিয়ন্ত্রিত পরীক্ষা হিসেবে চালান: একটা বদল, একই base, একই পরীক্ষা-সেট।
4. কোনো স্কোরে ভরসা করার আগে নিজে ৩০টা আউটপুট পড়ুন।
5. run log-এ লিখুন: training set-এর hash, setting, স্কোর ± error, আউটপুটে কী দেখলেন।
6. Data দলকে নির্দিষ্ট অনুরোধ পাঠান: কোন ধরনের কেস নেই বা ক্ষতি করছে।

## প্রতি সপ্তাহে জমা
- কোন কোন পরীক্ষা চালালেন, প্রতিটার প্রশ্ন, ফল আর সিদ্ধান্ত।
- এখন পর্যন্ত সেরা মডেল, তার হুবহু রেসিপিসহ।
- ডেটার অনুরোধ আর পাওয়া ডেটার সমস্যা।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| একটা বদলের পর স্কোর অনেক বাড়ল | আগে পরীক্ষার ডেটা leak হয়েছে কি না দেখুন, তারপর আউটপুট পড়ুন। |
| fine-tuning-এর পর সাধারণ কাজে মডেল খারাপ হলো | learning rate বা epoch কমান, সাধারণ ডেটা মেশান, আবার পরীক্ষা করুন। |
| অনেক কেস থেকে মডেল একটা ছাঁচ নকল করছে (একই শুরু, একই দৈর্ঘ্য) | Data দলকে জানান; ছাঁচটা corpus-এ আছে। |
| training loss প্রায় শূন্যে নেমে গেল | মডেল মুখস্থ করছে। আগে থামান, পরীক্ষার স্কোর দেখুন। |

## কখনো না
- review-এ ফেইল করা বা gate flag থাকা কেস দিয়ে train করা।
- sealed পরীক্ষা-সেট দিয়ে train করা।
- Team Lead-এর অনুমোদন ছাড়া Model আর evaluation-এর বাইরে কাউকে মডেল দেওয়া।
- training set-এর সংস্করণ আর base checkpoint ছাড়া স্কোর জানানো।

## কাজ ভালো হচ্ছে কি না
- প্রতিটা নতুন মডেল ঠিক করা পরীক্ষায় আগেরটাকে error-এর চেয়ে বেশি ব্যবধানে হারায়।
- প্রতিটা মডেল তার রেসিপি থেকে আবার বানানো যায়।
- আপনার ডেটার অনুরোধ থেকে এমন কেস আসে যা মাপা যায় এমন উন্নতি আনে।

# শেখার বই

Fine-tuning-এ pre-training-এর মতোই deep learning-এর ভিত লাগে, distributed systems কম লাগে, কিন্তু ডেটা, evaluation আর chat মডেলের আচরণ নিয়ে অনেক বেশি যত্ন লাগে।

## ধাপ ১: প্রোগ্রামিং আর টুল (সপ্তাহ ১–৪)
- **Python, Git আর shell:** [Python tutorial](https://docs.python.org/3/tutorial/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **PyTorch:** tensor, autograd, training loop, সেভ আর লোড। [PyTorch tutorials](https://pytorch.org/tutorials/)
- **Hugging Face-এর library:** Transformers, Datasets, tokenizers। [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)

**শেষে দেখাবেন:** একটা open ছোট মডেল লোড করে ২০টা বাংলা prompt-এ চালানো আর আউটপুট সেভ করা, সব এক script-এ।

## ধাপ ২: গণিত (সপ্তাহ ৫–১২)
- **রৈখিক বীজগণিত:** vector, matrix, rank, singular value decomposition; low-rank update (LoRA) কেন কম খরচে বড় matrix বদলাতে পারে। [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab), [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/)
- **ক্যালকুলাস আর optimisation:** chain rule, gradient, Adam, learning-rate schedule। [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **সম্ভাবনা আর information:** likelihood, cross-entropy, KL divergence; কেন SFT হলো শুধু উত্তরের token-এর ওপর maximum likelihood। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/), [Mathematics for Machine Learning](https://mml-book.github.io/)
- **মডেল তুলনার পরিসংখ্যান:** standard error, paired তুলনা, bootstrap। পড়ুন [Adding Error Bars to Evals (2024)](https://arxiv.org/abs/2411.00640)।

**শেষে দেখাবেন:** prompt-এর token বাদ দিয়ে (masking) SFT loss হাতে লিখে implement করা, আর একটা ছোট উদাহরণে দেখানো যে prompt-এর token-এ কোনো gradient যায় না।

## ধাপ ৩: transformer আর fine-tuning (সপ্তাহ ১৩–২২)
- **ভিডিও কোর্স:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html): "Let's build GPT" পর্যন্ত।
- **কোর্স:** [Stanford CS336: Language Modeling from Scratch](https://stanford-cs336.github.io/): alignment আর ডেটার লেকচারগুলো।
- **কোড:** [Hugging Face TRL](https://github.com/huggingface/trl): `SFTTrainer`, chat template, packing।
- **কোড:** [nanochat (Karpathy)](https://github.com/karpathy/nanochat): এর fine-tuning ধাপ শুরু থেকে শেষ পড়ুন।
- Chat template, special token, একাধিক পালার ডেটা, tool call-এর ফরম্যাট; আমাদের corpus-এর ফরম্যাট এগুলোর সঙ্গে কীভাবে মেলে।
- পুরো fine-tuning বনাম LoRA আর QLoRA: memory, গতি, মান।

**শেষে দেখাবেন:** আমাদের corpus-এর একটা training set দিয়ে LoRA-তে একটা ছোট open মডেল fine-tune করা, আর আমাদের বাংলা পরীক্ষা-সেটে base মডেলের সঙ্গে তুলনা, error আর ২০টা পড়া উদাহরণসহ।

## ধাপ ৪: দক্ষ (মাস ৬–৯ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [FLAN (2021)](https://arxiv.org/abs/2109.01652): অনেক কাজ জুড়ে instruction tuning।
2. [InstructGPT (2022)](https://arxiv.org/abs/2203.02155): SFT ধাপ আর তার পরে কী আসে।
3. [LIMA (2023)](https://arxiv.org/abs/2305.11206): যত্নে বানানো এক হাজার উদাহরণ।
4. [Self-Instruct (2022)](https://arxiv.org/abs/2212.10560): মডেল নিজেই নিজের training উদাহরণ লেখে, আর তার ঝুঁকি।
5. [LoRA (2021)](https://arxiv.org/abs/2106.09685) আর [QLoRA (2023)](https://arxiv.org/abs/2305.14314): কম memory-তে fine-tuning।
6. [Toolformer (2023)](https://arxiv.org/abs/2302.04761): মডেলকে tool ব্যবহার শেখানো।
7. [Textbooks Are All You Need (2023)](https://arxiv.org/abs/2306.11644): পরিমাণের চেয়ে ডেটার মান।
8. [Aya Dataset (2024)](https://arxiv.org/abs/2402.06619): বাংলাসহ বহুভাষিক instruction ডেটা।
9. [Tülu 3 (2024)](https://arxiv.org/abs/2411.15124): SFT থেকে preference training পর্যন্ত পুরো open রেসিপি।
10. [Direct Preference Optimization (2023)](https://arxiv.org/abs/2305.18290): SFT-এর পরের সাধারণ ধাপ, যা আপনি RL Engineer-দের হাতে দেন।

**শেষে দেখাবেন:** একটা পূর্ণ ablation রিপোর্ট: একই base মডেল একটা training set-এর তিনটা সংস্করণে fine-tune করা (যেমন না বলার কেসসহ আর ছাড়া), প্রতিটার স্কোর, error আর পড়া উদাহরণ, আর এমন সুপারিশ যা Data দল কাজে লাগাতে পারে।
