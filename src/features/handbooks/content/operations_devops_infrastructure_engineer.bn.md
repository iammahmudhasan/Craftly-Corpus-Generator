---
title: DevOps & Infrastructure Engineer
updated: ২৪ ডিসেম্বর ২০২৬
---
# হ্যান্ডবুক

## এই পজিশন কেন আছে
আমাদের service এখন hosted platform-এ চলে, আর আমরা ঠিক করেছি সেগুলো নিজেদের মেশিনে সরানোর মতো হতে হবে। কাউকে এখন যা চলছে তা সুস্থ, backup করা আর নজরে রাখতে হবে, আর নিজেরা চালানোর পথ বানাতে হবে। build, deployment, backup, monitoring আর মেশিন আপনার দায়িত্ব।

## কার সঙ্গে কাজ
- **রিপোর্ট করবেন:** Software Engineering-এর Team Lead-কে, আর তার ওপরে Operations-এর নেতৃত্বকে।
- **কাজ করবেন:** Backend আর Frontend Engineer (কী deploy হয়), Security দল (access, secret, network), Distributed Systems Engineer, hosting-এর খরচ যাঁরা অনুমোদন করেন সেই নেতৃত্ব।

## প্রথম সপ্তাহ
1. Code of Conduct সই করুন, authenticator অ্যাপ চালু করুন।
2. CI workflow, backup runbook, self-hosting runbook আর health check পড়ুন।
3. গত রাতের backup একটা ফেলে দেওয়া database-এ restore করে যাচাই করুন।
4. একটা workflow বা runbook-এর একটা ছোট, আসল সমস্যা ঠিক করুন।

## কাজের দিনে, ধাপে ধাপে
1. Home-এ হাজিরা দিন। health alert, শেষ backup, CI আর disk-এর ব্যবহার দেখুন।
2. infrastructure-এর প্রতিটা বদল কোড হিসেবে লেখা আর review করা হবে; production-এ হাতে কোনো বদল না।
3. আগে staging-এ পরীক্ষা; প্রতিটা বদলের জন্য ফেরার লিখিত পথ রাখুন।
4. alert এলে শুধু লক্ষণ না, কারণ ঠিক করুন, আর কী ঘটল লিখে রাখুন।
5. runbook হালনাগাদ রাখুন; পুরোনো runbook একটা bug।

## প্রতি সপ্তাহে জমা
- service-এর অবস্থা: চালু থাকার সময়, alert, backup আর restore-এর ফল।
- যে বদল করলেন আর তার ফেরার পরিকল্পনা।
- নিজেদের মেশিনে service সরানোর অগ্রগতি।

## এমন হলে কী করবেন
| ঘটনা | কী করবেন |
| --- | --- |
| backup চলেনি বা restore হচ্ছে না | জরুরি অবস্থা ধরুন; সেদিনই ঠিক করে restore প্রমাণ করুন। |
| কোনো service বন্ধ | নেতৃত্বকে জানান, runbook মেনে service ফেরান, তারপর কাউকে দোষ না দিয়ে কী ঘটল লিখুন। |
| কোনো secret ফাঁস হতে পারে | সঙ্গে সঙ্গে বাতিল করে নতুন দিন, তারপর Security দলকে জানান। |
| hosting-এর খরচ হঠাৎ বাড়ে | বেশি টাকা দেওয়ার আগে কারণ খুঁজুন। |

## কখনো না
- রেকর্ড ছাড়া হাতে production বদলানো।
- কোড, chat বা document-এ secret রাখা।
- CEO-র লিখিত অনুমতি ছাড়া ডেটা, bucket বা backup মোছা।
- কিছু চালু করতে নিরাপত্তার কোনো ব্যবস্থা বন্ধ করা।

## কাজ ভালো হচ্ছে কি না
- backup restore হয়, আর সম্প্রতি আমরা তা প্রমাণ করেছি।
- service বন্ধ হওয়া বিরল, ছোট আর ব্যাখ্যা করা।
- যেকোনো service repository আর runbook থেকে আবার বানানো যায়।

# শেখার বই

## ধাপ ১: Linux আর shell (সপ্তাহ ১–৬)
- [The Missing Semester (MIT)](https://missing.csail.mit.edu/): shell, scripting, Git, debugging।
- **Linux পরিচালনা:** user, permission, process, service, disk, log।
- **Networking-এর মূল বিষয়:** IP address, DNS, TCP, TLS, HTTP। [MDN, An overview of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)

**শেষে দেখাবেন:** শূন্য থেকে সাজানো একটা Linux মেশিন, HTTPS-এ web server, firewall, আর প্রতি রাতে একটা folder backup করে এমন script-সহ।

## ধাপ ২: container আর automation (সপ্তাহ ৭–১৬)
- [Docker: Get started](https://docs.docker.com/get-started/)
- [GitHub Actions documentation](https://docs.github.com/en/actions)
- [Kubernetes basics](https://kubernetes.io/docs/tutorials/kubernetes-basics/): আমরা ছোট ব্যবস্থা চালালেও জানা দরকার।
- **চালু অবস্থায় database:** [PostgreSQL documentation](https://www.postgresql.org/docs/current/): backup আর restore, replication।

**শেষে দেখাবেন:** একটা command-এ container-এ চালু হওয়া আমাদের local staging, আর একটা CI job যা এটা চালায়।

## ধাপ ৩: নির্ভরযোগ্যতা (সপ্তাহ ১৭–২৮)
- **বই (ফ্রি):** [Google SRE বই](https://sre.google/sre-book/table-of-contents/): monitoring, alerting, incident, postmortem।
- **Monitoring:** [Prometheus documentation](https://prometheus.io/docs/introduction/overview/)
- **গণিত:** শতাংশে availability আর তা কতটা বন্ধ থাকার সুযোগ দেয়, error budget, latency-র percentile, queue-এর মূল কথা (Little's law), বৃদ্ধির হার থেকে capacity পরিকল্পনা।

**শেষে দেখাবেন:** আমাদের একটা service-এর error budget আর alert-এর পরিকল্পনা, dashboard আর অনুশীলন করা একটা incident drill-সহ।

## ধাপ ৪: দক্ষ (মাস ৮–১২ ও পরে)
- নিজেদের মেশিন চালানো: বিদ্যুৎ, ঠান্ডা রাখা, networking, ভৌত নিরাপত্তা, অতিরিক্ত যন্ত্রাংশ।
- বন্ধ না রেখে hosted service থেকে নিজেদের ব্যবস্থায় সরানো।
- Distributed systems: [MIT 6.5840](https://pdos.csail.mit.edu/6.824/)
- `docs/runbooks/`-এ Mac mini-তে self-hosting-এর আমাদের runbook।

**শেষে দেখাবেন:** আমাদের একটা service staging-এ নিজেদের চালানো মেশিনে সরানো, backup, monitoring, restore পরীক্ষা আর ফেরার লিখিত পথসহ। Team Lead আর Security দল পর্যালোচনা করবেন।
