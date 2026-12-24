---
title: RL Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
Supervised fine-tuning মডেলকে ভালো উত্তর নকল করতে শেখায়। Reinforcement learning শেখায় ভালো উত্তরকে আরও বেশি পছন্দ করতে, আর যাচাই করা যায় এমন জিনিস ঠিক করতে: অঙ্ক, টেস্ট পাস করা কোড, উৎসের সঙ্গে মেলা উত্তর। Fine-tuned মডেলের ওপর আপনি এই training চালাবেন, আর খেয়াল রাখবেন মডেল যেন reward-কে ফাঁকি দিতে না শেখে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Model দলের Team Lead-কে, তার ওপরে COO (১)।
- **কাজ করবেন:** Supervised Fine-Tuning Engineer (আপনার শুরুর মডেল), Research Lab-এর RL Researcher (নতুন পদ্ধতি, আগে ছোট মাপে প্রমাণিত), AI Evaluation Engineer (এমন স্বাধীন পরীক্ষা যা reward কখনো দেখে না), Data দল (preference জোড়া আর যাচাইযোগ্য কাজ), Security-র AI Red Team (train করা মডেল ভাঙার চেষ্টা করেন)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. শেষ RL run-এর রিপোর্ট পড়ুন: শুরুর মডেল, reward, algorithm, curve আর কী ভুল হয়েছিল।
3. একটা ছোট মডেলে ছোট preference set দিয়ে preference training (DPO) চালান, আর রিপোর্টের সংখ্যা আবার পান।
4. এখনকার সেরা মডেলের ৫০টা আউটপুট পড়ুন, যে fine-tuned মডেল থেকে শুরু হয়েছিল তার পাশে রেখে।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। চলমান job দেখুন: reward, শুরুর মডেল থেকে KL, উত্তরের দৈর্ঘ্য, পরীক্ষার স্কোর।
2. প্রতিদিন সর্বশেষ checkpoint-এর নমুনা পড়ুন। reward বাড়তে পারে অথচ উত্তর খারাপ হতে পারে।
3. একবারে একটা বদল: reward, ডেটা, algorithm বা কোনো setting। আগে hypothesis লিখুন।
4. প্রতিটা সম্ভাব্য মডেল এমন পরীক্ষায় দেখুন যা reward কখনো ব্যবহার করেনি।
5. run log-এ লিখুন: বদল, curve, পরীক্ষার স্কোর ± error, পড়া উদাহরণ, আর reward-এ ফাঁকির কোনো লক্ষণ।

## প্রতি সপ্তাহে জমা
- কোন কোন run আর তার ফল, curve-সহ।
- সেরা মডেল, তার রেসিপি, আর শুরুর fine-tuned মডেলের সঙ্গে তুলনা।
- reward-এ ফাঁকির যে ঘটনা পাওয়া গেল আর reward কীভাবে ঠিক করা হলো।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| reward বাড়ছে, পরীক্ষার স্কোর কমছে | থামুন। আউটপুট পড়ুন; মডেল reward-কে ফাঁকি দিচ্ছে। এগোনোর আগে reward ঠিক করুন। |
| উত্তর ক্রমেই লম্বা হচ্ছে | reward দৈর্ঘ্যকে পছন্দ করছে কি না দেখুন; দৈর্ঘ্যের নিয়ন্ত্রণ বা শাস্তি যোগ করুন। |
| শুরুর মডেল থেকে KL দ্রুত বাড়ছে | learning rate কমান বা KL-এর ওজন বাড়ান; মডেল দূরে সরে যাচ্ছে। |
| training-এর পর মডেল অনেক বেশি না বলছে | preference ডেটায় না বলার উদাহরণ বেশি কি না দেখুন; ভারসাম্য আনুন। |
| reward হিসেবে ব্যবহৃত checker-এ bug | ঠিক করুন, তারপর আবার চালান; ভুল reward-এর ফল গোনা হবে না। |

## কখনো না
- পরীক্ষা-সেটকে reward হিসেবে ব্যবহার।
- যে মডেলের আউটপুট পড়েননি, তা চালু করা।
- একই run-এ reward আর algorithm দুটোই বদলানো।
- যাঁদের জানানো হয়নি ডেটা কীভাবে ব্যবহার হবে, তাঁদের preference ডেটা দিয়ে train করা।

## কাজ ভালো হচ্ছে কি না
- train করা মডেল স্বাধীন পরীক্ষায় শুরুর মডেলকে error-এর চেয়ে বেশি ব্যবধানে হারায়।
- reward-এ ফাঁকি run চলার সময়েই ধরা পড়ে, release-এর পরে না।
- প্রতিটা run তার log থেকে আবার বানানো যায়।

# শেখার বই

ভাষা-মডেলের RL হলো ধ্রুপদী reinforcement learning আর বড় মডেলের training-এর মিলন। Fine-tuning-এর চেয়ে এখানে সম্ভাবনা আর optimisation-এর গণিত বেশি লাগে।

## ধাপ ১: প্রোগ্রামিং আর টুল (সপ্তাহ ১–৪)
- **Python, Git আর shell:** [Python tutorial](https://docs.python.org/3/tutorial/), [The Missing Semester (MIT)](https://missing.csail.mit.edu/)
- **PyTorch:** tensor, autograd, training loop। [PyTorch tutorials](https://pytorch.org/tutorials/)
- **Hugging Face Transformers আর TRL:** [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1), [TRL](https://github.com/huggingface/trl)

**শেষে দেখাবেন:** একটা script, যা একটা ছোট মডেল থেকে প্রতি prompt-এ কয়েকটা উত্তর নেয় আর প্রতিটাকে সহজ checker দিয়ে নম্বর দেয় (যেমন শেষ সংখ্যাটা ঠিক কি না)।

## ধাপ ২: গণিত (সপ্তাহ ৫–১৪)
- **সম্ভাবনা:** random variable, প্রত্যাশিত মান, variance, শর্তসাপেক্ষ সম্ভাবনা, sampling। [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/), [Seeing Theory](https://seeing-theory.brown.edu/)
- **ক্যালকুলাস আর optimisation:** gradient, chain rule, stochastic gradient descent, Adam। [3Blue1Brown, Essence of Calculus](https://www.youtube.com/playlist?list=PLZHQObOWTQDMsr9K-rj53DwVRMYO3t5Yr)
- **রৈখিক বীজগণিত:** neural network-এর জন্য যতটুকু লাগে। [3Blue1Brown, Essence of Linear Algebra](https://www.youtube.com/playlist?list=PLZHQObOWTQDPD3MizzM2xVFitgF8hE_ab)
- **Information theory:** entropy, KL divergence; KL দিয়ে training কেন শুরুর মডেলের কাছে রাখা হয়।
- **Policy gradient:** REINFORCE estimator বের করা (log-derivative কৌশল), আর baseline কেন bias না এনে variance কমায়।
- **Bradley–Terry মডেল:** দুই উত্তরের মধ্যে পছন্দ কীভাবে সম্ভাবনায় বদলায়, আর DPO-এর loss কীভাবে তা থেকে আসে।
- **বই (ফ্রি):** [Mathematics for Machine Learning](https://mml-book.github.io/): অধ্যায় ৫–৭।

**শেষে দেখাবেন:** কাগজে হাতে policy gradient আর DPO loss বের করা, তারপর একটা ছোট সমস্যায় baseline-সহ REINFORCE implement করে variance কমা দেখানো।

## ধাপ ৩: reinforcement learning (সপ্তাহ ১৫–২৪)
- **বই (ফ্রি):** [Reinforcement Learning: An Introduction (Sutton ও Barto, দ্বিতীয় সংস্করণ)](http://incompleteideas.net/book/the-book-2nd.html): অধ্যায় ১–৬ আর ১৩।
- **ভিডিও কোর্স:** [David Silver-এর RL কোর্স (UCL ও DeepMind)](https://www.davidsilver.uk/teaching/): দশটা লেকচারই।
- **নির্দেশিকা:** [OpenAI Spinning Up in Deep RL](https://spinningup.openai.com/): মূল ধারণা, policy optimisation আর PPO-র পাতা।
- **কোর্স:** [Hugging Face Deep RL Course](https://huggingface.co/learn/deep-rl-course/unit0/introduction): হাতে-কলমে, কোডসহ।
- **Transformer:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), "Let's build GPT" পর্যন্ত।

**শেষে দেখাবেন:** একটা ছোট control সমস্যায় একদম শুরু থেকে implement করা PPO, learning curve আর যে hyperparameter ঠিক করতে হয়েছে তার প্রতিটার নোটসহ।

## ধাপ ৪: ভাষা-মডেলের RL (সপ্তাহ ২৫–৩৬)
- Preference training: TRL দিয়ে DPO আর তার রূপভেদ; আমাদের corpus থেকে preference জোড়া বানানো।
- যাচাইযোগ্য reward দিয়ে RL: শেষ উত্তর যাচাই করা অঙ্ক, টেস্ট চালানো কোড, উদ্ধৃত উৎসের সঙ্গে মিলতে হয় এমন উত্তর।
- Reward মডেল: train করা, তার নির্ভুলতা মাপা, আর কেন তাকে ঠকানো যায়।
- **কোর্স:** [Stanford CS336](https://stanford-cs336.github.io/): alignment আর RL-এর লেকচার ও assignment।

**শেষে দেখাবেন:** যাচাই করা শেষ উত্তরসহ বাংলা অঙ্কের কথার সমস্যায় GRPO দিয়ে train করা ছোট মডেল, আলাদা রাখা সেটে শুরুর fine-tuned মডেলের সঙ্গে তুলনা, error আর পড়া উদাহরণসহ।

## ধাপ ৫: দক্ষ (মাস ৯–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [Deep Reinforcement Learning from Human Preferences (2017)](https://arxiv.org/abs/1706.03741): তুলনা থেকে reward শেখা।
2. [Proximal Policy Optimization Algorithms (2017)](https://arxiv.org/abs/1707.06347) আর [Generalized Advantage Estimation (2015)](https://arxiv.org/abs/1506.02438)।
3. [InstructGPT (2022)](https://arxiv.org/abs/2203.02155): শুরু থেকে শেষ RLHF।
4. [Constitutional AI (2022)](https://arxiv.org/abs/2212.08073): শুধু মানুষ না, লেখা নীতি থেকেও feedback।
5. [Direct Preference Optimization (2023)](https://arxiv.org/abs/2305.18290): আলাদা reward মডেল ছাড়া preference।
6. [Let's Verify Step by Step (2023)](https://arxiv.org/abs/2305.20050): যুক্তির প্রতিটা ধাপে reward।
7. [DeepSeekMath (2024)](https://arxiv.org/abs/2402.03300): GRPO।
8. [DeepSeek-R1 (2025)](https://arxiv.org/abs/2501.12948): যাচাইযোগ্য reward থেকে শেখা যুক্তি।
9. [Tülu 3 (2024)](https://arxiv.org/abs/2411.15124): যাচাইযোগ্য reward-এ RL-সহ open post-training রেসিপি।
10. [Concrete Problems in AI Safety (2016)](https://arxiv.org/abs/1606.06565): reward-এ ফাঁকি আর training ভুল পথে যাওয়ার অন্য উপায়।

**শেষে দেখাবেন:** আমাদের মডেলের পরের RL ধাপের লিখিত পরিকল্পনা: reward কী কী, প্রতিটাকে কীভাবে ফাঁকি দেওয়া যায় আর আপনি কীভাবে ধরবেন, ডেটা, compute, আর স্বাধীন পরীক্ষা। Team Lead আর একজন RL Researcher পর্যালোচনা করবেন।
