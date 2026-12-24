---
title: RL Researcher
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
RL Engineer আজকে যা কাজ করে, সেই training চালান। আপনি খুঁজবেন পরে কী কাজ করা উচিত: আরও ভালো reward, কম খরচের algorithm, reward-এ ফাঁকি আরও আগে ধরার উপায়, আর এমন বাংলা কাজের reward যেখানে তৈরি কোনো checker নেই। Model দল compute খরচ করার আগে প্রতিটা ধারণা আপনি ছোট মডেলে প্রমাণ করবেন।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Research Lab-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Model দলের RL Engineer (আপনার প্রমাণ করা জিনিস তাঁরা নেন), Research Scientist, Benchmark & Evaluation Researcher (স্বাধীন পরীক্ষা), Data দল (যাচাইযোগ্য কাজ আর preference ডেটা), Security-র AI Red Team।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. Model দলের শেষ RL run রিপোর্ট আর lab-এর খোলা RL প্রশ্ন পড়ুন।
3. একটা ছোট GRPO বা DPO run আর তার সংখ্যা আবার পান।
4. এক পাতা লিখুন: আমাদের RL run-এ দেখা একটা দুর্বলতা, আর এমন একটা পরীক্ষা যা একটা সমাধান যাচাই করবে।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। পরীক্ষাগুলো দেখুন: reward, KL, দৈর্ঘ্য, আলাদা রাখা পরীক্ষার স্কোর।
2. প্রতিটা run-এর আগে hypothesis লিখুন। একটা নির্দিষ্ট, ভালোভাবে tune করা baseline-এর সঙ্গে তুলনা করুন।
3. কয়েকটা seed ব্যবহার করুন; RL-এর ফল বেশির ভাগের চেয়ে বেশি দোলে।
4. শুধু curve না, মডেলের আউটপুট পড়ুন। reward-এ বেশির ভাগ ফাঁকি লেখাতেই দেখা যায়।
5. log-এ লিখুন: প্রশ্ন, setup, curve, error-সহ আলাদা পরীক্ষার স্কোর, পড়া উদাহরণ আর সিদ্ধান্ত।

## প্রতি সপ্তাহে জমা
- পরীক্ষা আর তার ফল, log-সহ।
- একটা নোট: কী কাজ করল, কী করল না, আর আপনি কতটা নিশ্চিত।
- কোনো ধারণা ছোট মাপে প্রমাণ হলে RL Engineer-দের জন্য হস্তান্তরের নোট।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| নতুন পদ্ধতি একটা seed-এ baseline-কে হারায় | এখনো ফল না। আরও seed চালান, আর baseline-কেও নতুন পদ্ধতির মতোই tune করুন। |
| reward মডেলকে ঠকানো যায় | কীভাবে, লিখুন; red-team তালিকায় যোগ করুন; সমাধান পরীক্ষা করুন। |
| কোনো কাজের automatic checker নেই | নমুনায় মানুষের যাচাইসহ শেখা reward চেষ্টা করুন; সেটা কত ঘন ঘন ভুল করে মাপুন। |
| ছোট মাপে ফল টেকে, বড় মাপে না | সোজাসুজি জানান; এটা জানাও কাজের। |

## কখনো না
- tune করা নতুন পদ্ধতিকে tune না করা baseline-এর সঙ্গে তুলনা।
- আলাদা রাখা পরীক্ষাকে reward বা tuning-এ ব্যবহার।
- ছোট, পুনরাবৃত্তিযোগ্য প্রমাণ ছাড়া Model দলকে পদ্ধতি দেওয়া।
- ব্যর্থ পরীক্ষা লুকানো।

## কাজ ভালো হচ্ছে কি না
- আপনার দেওয়া ধারণা Model দলের বড় run-এও কাজ করে।
- reward-এ ফাঁকি তাঁদের run-এ পৌঁছানোর আগে আপনার পরীক্ষাতেই ধরা পড়ে।
- আপনার লেখায় অনিশ্চয়তা সৎভাবে বলা থাকে।

# শেখার বই

RL গবেষণায় শুধু রেসিপি না, RL-এর গণিত গভীরভাবে জানতে হয়, কারণ নতুন পদ্ধতি আসে পুরোনোগুলো কেন কাজ করে তা বোঝা থেকে।

## ধাপ ১: প্রোগ্রামিং আর টুল (সপ্তাহ ১–৪)
- **Python, PyTorch, Git:** [Python tutorial](https://docs.python.org/3/tutorial/), [PyTorch tutorials](https://pytorch.org/tutorials/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **TRL:** [TRL](https://github.com/huggingface/trl)
- **Paper পড়া:** [S. Keshav, How to Read a Paper](https://www.cs.princeton.edu/courses/archive/fall10/cos597B/papers/howtoread-keshav.pdf)

**শেষে দেখাবেন:** একটা ছোট মডেলে DPO run, আলাদা পরীক্ষার স্কোর আর তিনটা seed-সহ।

## ধাপ ২: গণিত (সপ্তাহ ৫–১৬)
- **সম্ভাবনা আর পরিসংখ্যান:** প্রত্যাশিত মান, variance, importance sampling, confidence interval। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/)
- **রৈখিক বীজগণিত আর ক্যালকুলাস:** [MIT 18.06](https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/), [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **Markov decision process:** state, action, return, Bellman সমীকরণ, value আর policy iteration।
- **Policy gradient:** REINFORCE, baseline, advantage estimation, trust region আর PPO কেন clip করে।
- **Information theory:** KL divergence, entropy bonus, KL-নিয়ন্ত্রিত RL-এর লক্ষ্য আর তার বন্ধ-রূপ সমাধান, যার ওপর DPO দাঁড়ানো।
- **বই (ফ্রি):** [Mathematics for Machine Learning](https://mml-book.github.io/)

**শেষে দেখাবেন:** KL-নিয়ন্ত্রিত লক্ষ্যের বন্ধ-রূপ সর্বোত্তম সমাধান আর তা থেকে DPO loss বের করা, তারপর কোডে দেখানো যে λ=0 আর λ=1-এ GAE প্রত্যাশিত দুটো estimator দেয়।

## ধাপ ৩: গভীরভাবে reinforcement learning (সপ্তাহ ১৭–৩০)
- **বই (ফ্রি):** [Reinforcement Learning: An Introduction (Sutton ও Barto)](http://incompleteideas.net/book/the-book-2nd.html): পুরো বই।
- **ভিডিও কোর্স:** [David Silver-এর RL কোর্স](https://www.davidsilver.uk/teaching/)
- **কোর্স:** [Berkeley CS 285, Deep Reinforcement Learning (Sergey Levine)](https://rail.eecs.berkeley.edu/deeprlcourse/): লেকচারের ভিডিও আর homework।
- **নির্দেশিকা:** [OpenAI Spinning Up in Deep RL](https://spinningup.openai.com/)

**শেষে দেখাবেন:** শুরু থেকে লেখা PPO আর আরেকটা policy-gradient পদ্ধতি, দুটো কাজে প্রতিটায় পাঁচটা seed আর error band-সহ তুলনা।

## ধাপ ৪: গবেষণা (মাস ৮–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Trust Region Policy Optimization (2015)](https://arxiv.org/abs/1502.05477)
2. [Generalized Advantage Estimation (2015)](https://arxiv.org/abs/1506.02438) আর [PPO (2017)](https://arxiv.org/abs/1707.06347)
3. [Deep RL from Human Preferences (2017)](https://arxiv.org/abs/1706.03741)
4. [InstructGPT (2022)](https://arxiv.org/abs/2203.02155) আর [Constitutional AI (2022)](https://arxiv.org/abs/2212.08073)
5. [Scaling Laws for Reward Model Overoptimization (2022)](https://arxiv.org/abs/2210.10760): reward মডেল ভেঙে পড়ার আগে তাকে কতদূর ঠেলা যায়।
6. [Direct Preference Optimization (2023)](https://arxiv.org/abs/2305.18290)
7. [Let's Verify Step by Step (2023)](https://arxiv.org/abs/2305.20050)
8. [DeepSeekMath (2024)](https://arxiv.org/abs/2402.03300) আর [DeepSeek-R1 (2025)](https://arxiv.org/abs/2501.12948)
9. [Tülu 3 (2024)](https://arxiv.org/abs/2411.15124)
10. [Concrete Problems in AI Safety (2016)](https://arxiv.org/abs/1606.06565)

**শেষে দেখাবেন:** আমাদের মডেলের একটা খোলা RL প্রশ্নে গবেষণা-লেখা: ছোট মডেলে কয়েকটা seed-এ প্রমাণিত পদ্ধতি, RL Engineer-দের জন্য হস্তান্তরের নোট, আর অন্য দুজন গবেষকের পর্যালোচনা।
