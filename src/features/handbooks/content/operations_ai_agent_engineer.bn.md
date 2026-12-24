---
title: AI Agent Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
Agent হলো এমন মডেল যা নিজে ধাপ নেয়: tool ডাকে, ফল পড়ে, আর পরে কী করবে ঠিক করে। Agent মানুষের অনেক ঘণ্টা বাঁচাতে পারে, আবার দ্রুত ভুল বা ক্ষতিকর কাজও করতে পারে। আপনি আমাদের product আর নিজেদের কাজের জন্য agent বানাবেন। প্রতিটাকে নির্ভরযোগ্যভাবে কাজ শেষ করতে হবে, যা অনুমতি আছে তার ভেতরে থাকতে হবে, আর নিশ্চিত না হলে থেমে জিজ্ঞেস করতে হবে।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** AI Engineering-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** LLM Application Engineer, Model দল (আপনার agent যে মডেল ব্যবহার করে), Data দল (agent-এর কাজ আর পরীক্ষা), Security-র AI Red Team আর AI Model Security Engineer (agent-এর ওপর আক্রমণ), Backend Engineer (agent যে tool ডাকে)।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. আমাদের corpus format-এর tool-use অংশ আর কিছু tool-use case পড়ুন।
3. দুটো tool-সহ একটা ছোট agent বানান, আর ২০টা কাজের পরীক্ষা-সেট যা এর পাস করা উচিত।
4. প্রতিটা কাজে দশবার চালান; কত ঘন ঘন সফল হয় আর কীভাবে ব্যর্থ হয় লিখুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। শেষ run-এর agent পরীক্ষার ফল দেখুন।
2. কাজ করতে পারে এমন সবচেয়ে সহজ নকশা দিয়ে শুরু করুন: বহু-ধাপের ব্যবস্থার আগে tool-সহ একটা মডেল call।
3. প্রতিটা tool-কে যতটুকু দরকার ততটুকু ক্ষমতা দিন; কিছু বদলায় এমন প্রতিটা কাজে যাচাই বা মানুষের অনুমোদন লাগবে।
4. একটা demo না, বারবার চালিয়ে সাফল্য মাপুন। ব্যর্থতার পুরো trace পড়ুন।
5. log-এ লিখুন: বদল, ছড়ানোসহ সাফল্যের হার, আর ব্যর্থতার ধরন।

## প্রতি সপ্তাহে জমা
- পরীক্ষা-সেটে আগে আর পরের সাফল্যের হারসহ agent-এর বদল।
- পাওয়া নতুন ব্যর্থতার ধরন আর প্রতিটা কীভাবে সামলানো হলো।
- নিরাপত্তার যেকোনো সমস্যা: যে কাজ হওয়া উচিত ছিল না।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| agent demo-তে সফল, কিন্তু অর্ধেক সময় ব্যর্থ | প্রতিটা কাজ অনেকবার চালান; সবচেয়ে সাধারণ ব্যর্থতা আগে ঠিক করুন। |
| tool-এর ফলে নির্দেশ লেখা আছে | tool-এর আউটপুট ডেটা, কখনো নির্দেশ না; AI Red Team-এর সঙ্গে পরীক্ষা করুন। |
| agent ঘুরপাক খায় বা অনেক call নষ্ট করে | ধাপের সীমা আর থামার পরিষ্কার নিয়ম যোগ করুন। |
| agent কিছু মুছতে, টাকা দিতে বা পাঠাতে পারে | আগে মানুষকে জিজ্ঞেস করতেই হবে। কোনো ব্যতিক্রম নেই। |

## কখনো না
- কাজের প্রয়োজনের চেয়ে বেশি access agent-কে দেওয়া।
- ব্যক্তিগত chat বা ব্যক্তিগত ডেটায় agent-কে কাজ করতে দেওয়া।
- পরীক্ষা-সেট আর মাপা নির্ভরযোগ্যতা ছাড়া agent চালু করা।
- শুধু সেরা run দেখিয়ে ব্যর্থতা লুকানো।

## কাজ ভালো হচ্ছে কি না
- বারবার চালালেও agent নির্ভরযোগ্যভাবে কাজ শেষ করে।
- কোনো agent ক্ষতিকর বা অননুমোদিত কাজ করে না।
- মানুষ প্রতিদিন ব্যবহার করার মতো agent-কে ভরসা করেন।

# শেখার বই

## ধাপ ১: প্রোগ্রামিং আর API (সপ্তাহ ১–৬)
- **Python আর TypeScript:** [Python tutorial](https://docs.python.org/3/tutorial/), [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- **HTTP আর JSON API:** [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- **Shell আর Git:** [The Missing Semester (MIT)](https://missing.csail.mit.edu/)

**শেষে দেখাবেন:** একটা script, যা ভাষা-মডেলের API ডেকে গোছানো JSON ফেরত পায় আর schema দিয়ে যাচাই করে।

## ধাপ ২: ভাষা-মডেল আর tool (সপ্তাহ ৭–১৪)
- **ভাষা-মডেল কীভাবে কাজ করে:** [Andrej Karpathy, Neural Networks: Zero to Hero](https://karpathy.ai/zero-to-hero.html), "Let's build GPT" পর্যন্ত; [Hugging Face LLM Course](https://huggingface.co/learn/llm-course/chapter1/1)
- **Agent-এর নকশা:** [Anthropic, Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- **Tool জোড়া:** [Model Context Protocol documentation](https://modelcontextprotocol.io/docs/getting-started/intro)
- **গণিত:** অনেক ধাপে সাফল্যের সম্ভাবনা (প্রতিটা ধাপ ৯৫% সময় কাজ করলে দশ ধাপ কাজ করে প্রায় ৬০%), sampling আর temperature, বারবার চালিয়ে সাফল্যের হার আর তার error আন্দাজ।

**শেষে দেখাবেন:** তিনটা tool-সহ একটা agent, ৩০টা কাজের পরীক্ষা-সেট, আর প্রতিটা কাজে ১০ বার চালিয়ে error-এর আন্দাজসহ সাফল্যের হার।

## ধাপ ৩: নির্ভরযোগ্যতা আর নিরাপত্তা (সপ্তাহ ১৫–২৬)
- **Agent-এর ওপর আক্রমণ:** [OWASP Top 10 for LLM Applications](https://genai.owasp.org/llm-top-10/), [Indirect Prompt Injection (2023)](https://arxiv.org/abs/2302.12173)
- **Agent মাপা:** [τ-bench (2024)](https://arxiv.org/abs/2406.12045): বারবার চেষ্টায় নির্ভরযোগ্যতা।
- **পরিসংখ্যান:** [MIT 18.05](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2014/): সাফল্যের হারের confidence interval।

**শেষে দেখাবেন:** tool-এর ফলে prompt injection-এর বিরুদ্ধে পরীক্ষা করা আপনার agent, যে আক্রমণ কাজ করেছে, সমাধান, আর সমাধানের পরের হারসহ।

## ধাপ ৪: দক্ষ (মাস ৭–১২ ও পরে)

### যে গবেষণাপত্র পড়বেন (এই ক্রমে)
1. [ReAct (2022)](https://arxiv.org/abs/2210.03629): একসঙ্গে যুক্তি আর কাজ।
2. [Toolformer (2023)](https://arxiv.org/abs/2302.04761): tool ব্যবহার শেখা মডেল।
3. [Reflexion (2023)](https://arxiv.org/abs/2303.11366): নিজের ভুল থেকে শেখা agent।
4. [SWE-bench (2023)](https://arxiv.org/abs/2310.06770): আসল software সমস্যা ঠিক করা agent।
5. [τ-bench (2024)](https://arxiv.org/abs/2406.12045)

**শেষে দেখাবেন:** আমাদের কাজের একটা আসল কাজের জন্য agent, তার পরীক্ষা-সেট, বারবার চালিয়ে নির্ভরযোগ্যতা, red-team পর্যালোচনা, আর যে কাজে সবসময় মানুষ লাগবে তার তালিকা। Team Lead আর AI Red Team পর্যালোচনা করবেন।
