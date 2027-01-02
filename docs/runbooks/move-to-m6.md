# M6 Mac mini আসার পর: পুরো ওয়ার্কস্পেস কীভাবে সেখানে চলবে

ছোট গাইড, ২ জানুয়ারি ২০২৭-এর অবস্থা ধরে লেখা। বিস্তারিত কমান্ড [বড় runbook](self-host-mac-mini.md)-এ;
দুটোয় অমিল থাকলে **এই ফাইলটা ঠিক**। সিদ্ধান্তের কারণ: [ADR 0046](../decisions/0046-our-own-machines.md)।

**নিয়ম:** আগের দুটো Mac mini-তে হাত দেওয়া হবে না, ওগুলো নিজের কাজ করবে। প্রতিটা ধাপের আগে Mahmud-এর অনুমতি লাগবে।
আসল সরানোর আগে পর্যন্ত লাইভ ওয়ার্কস্পেসে কিছুই বদলাবে না।

## ১. কী কিনতে হবে

- Mac mini **M6, 24 GB মেমরি, 1 TB স্টোরেজ**। মেমরি পরে বাড়ানো যায় না।
- UPS (ম্যাক আর রাউটার দুটোর জন্য), LAN cable। সম্ভব হলে দ্বিতীয় ইন্টারনেট লাইন।
- ম্যাক আসা পর্যন্ত **Supabase Pro**: ডাটাবেস এখন 402 MB, ফ্রি সীমা 500 MB।

## ২. কোথায় কী চলবে

| এখন | M6-এ |
|---|---|
| Supabase Cloud: ডাটাবেস, লগইন, ছবি, live সংকেত | একই Supabase, Docker-এ |
| ১০টা edge function | একই Supabase-এর `functions` অংশে |
| Cloudflare R2: আপলোডের ফাইল (1.8 GB) ও ব্যাকআপ | R2-তেই থাকবে |
| Vercel: ওয়েবসাইট | শুরুতে Vercel-এই, পরে ম্যাকে (Caddy) |
| কল, মিটিং, Turnstile | Cloudflare-এ, এখনকার মতো |
| ইন্টারনেট থেকে ঢোকা | Cloudflare Tunnel → `api.craftlyrobot.com`; রাউটারে কোনো port খোলা হয় না |

সদস্যরা আগের ঠিকানাই দেখবে: `workspace.craftlyrobot.com`।

## ৩. ম্যাক প্রস্তুত করা (প্রথম দিন)

1. সার্ভারের জন্য আলাদা user। Sleep বন্ধ, বিদ্যুৎ এলে নিজে চালু, macOS-এর নিজে নিজে আপডেট বন্ধ।
2. FileVault ঠিক করা: চালু থাকলে রিস্টার্টের পর কেউ পাসওয়ার্ড না দিলে কিছুই চলে না; বন্ধ থাকলে ম্যাক তালাবদ্ধ ঘরে রাখতে হবে।
3. Tailscale, Homebrew, git, Node 26, PostgreSQL 17-এর টুল, cloudflared, Docker। OrbStack নিলে ব্যবসায় ব্যবহারের লাইসেন্স দেখে নিতে হবে।
4. Supabase-এর অফিসিয়াল Docker setup: **PostgreSQL 17**, সব default পাসওয়ার্ড ও key বদলানো, `.env`-এর কপি password manager-এ।

## ৪. পরীক্ষামূলক কপি (২–৪ সপ্তাহ)

> **সবচেয়ে বড় বিপদ এখানে।** কপির cron job-গুলো লাইভের ঠিকানায় ডাকে, আর R2-এর job পুরোনো ফাইল মোছে। তাই ডাটা আনার আগেই নিচের চারটা নিয়ম:
>
> 1. `schema.sql` চালানোর **সাথে সাথে**, আর data আনার পর আবার, সব job বন্ধ (ফাইলটা নিজেই কিছু job চালু করে): `select cron.alter_job(jobid, active => false) from cron.job;`
> 2. কপির জন্য **আলাদা R2 bucket** আর শুধু ওই bucket-এর key। লাইভ R2-এর key কখনো না।
> 3. VAPID key আর SMTP খালি, যাতে আসল মানুষের কাছে notification বা ইমেইল না যায়।
> 4. কপি খোলা ইন্টারনেটে নয়, শুধু Tailscale দিয়ে। এতে সদস্যদের আসল তথ্য আছে।

1. খালি ডাটাবেসে আমাদের `supabase/schema.sql`-এর একটা কপি চালানো, যেখানে লাইভের ঠিকানা আগেই নতুন ঠিকানা দিয়ে বদলানো। শুধু `supabase db dump`-এর schema যথেষ্ট নয়: `auth` ও `storage`-এ বসানো আমাদের trigger আর policy তাতে আসে না।
2. লাইভ থেকে শুধু **data** আনা: `public`, `private`, `auth`, `storage`।
3. Role-এর সেটিং বসানো, এগুলো dump-এ আসে না। দ্বিতীয় ধাপের পাহারাটা না থাকলে শুধু পাসওয়ার্ডেই সব খুলে যায়:
   `ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.check_session';`
4. ছোট ফাইলগুলো কপি (এখন সব মিলিয়ে প্রায় 10 MB): `profile-avatars`, `member-identity`, `work-attachments`, `corpus-audit-references`।
5. ১০টা function আর `_shared` বসানো: `account-signup`, `account-verify`, `chat-calls`, `chat-files`, `corpus-api`, `corpus-cli`, `corpus-upload`, `mcp`, `meetings`, `prompt-push`।
6. মিলিয়ে দেখা:
   - `scripts/local-staging/fingerprint.sql` দুই ডাটাবেসে একই ফল দেয়; প্রতিটা বড় টেবিলে সারির সংখ্যা সমান।
   - লগইন, authenticator, passkey, আপলোড, ডাউনলোড, চ্যাট, কল, হাজিরা, CLI, Connected Apps কাজ করে।
   - ১৭০+ সদস্যের চাপ: `scripts/local-staging/workspace-load.sh` আর `load-test.py`।
   - প্লাগ খুলে আবার লাগালে সব নিজে নিজে উঠে আসে।
   - ব্যাকআপ থেকে খালি ডাটাবেসে ফেরানো যায়।

**পরের ধাপে যাওয়া যাবে** যখন উপরের সব ঠিক, আর কপিটা টানা দুই সপ্তাহ নিজে নিজে চলেছে।

## ৫. সরানোর আগে যা বদলাতে হবে

Supabase-এর এখনকার ঠিকানা লেখা আছে:

- `vercel.json`: `/mcp`, `/oauth/*`, `/.well-known/*` আর Content-Security-Policy
- Vercel-এর `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
- ডাটাবেস: ১৩টা cron job, `private.push_call`, `private.push_meeting`
- `.github/workflows/task-validate.yml`, `scripts/uptime-check.sh`, `scripts/pq-check.mjs`, `scripts/auth-emails.mjs`

সব খুঁজতে: `git grep -n "supabase\.co"`।

**Secret:** Supabase পুরোনো মান আর দেখায় না।

| Secret | নতুন দিলে কী হয় |
|---|---|
| `JWT_SECRET`, anon ও service key | সবাইকে একবার আবার লগইন করতে হবে |
| `CLI_KEY_ENCRYPTION_SECRET` | পুরোনো CLI key কাজ করবে, শুধু "Copy" করা যাবে না |
| `VAPID_*` | সবাইকে notification আবার চালু করতে হবে |
| `R2_*`, `CF_SFU_*`, `CF_TURN_*` | Cloudflare-এ নতুন বানালেই হয় |
| `TURNSTILE_SECRET_KEY` | Cloudflare dashboard থেকে নেওয়া যায় |
| Vault-এর `prompt_push_dispatch_secret`, `staged_recovery_secret` | নতুন সার্ভারে নতুন বানাতে হবে |

**Auth-এর সেটিং** Docker-এর `.env`-এ হাতে বসাতে হয়: authenticator চালু, Turnstile, পাসওয়ার্ডের নিয়ম, session, SMTP, ইমেইলের লেখা, অনুমোদিত ঠিকানা শুধু `workspace.craftlyrobot.com`।

## ৬. আসল সরানো (এক রাতে)

1. কয়েক দিন আগে সবাইকে জানানো। সেদিন একটা স্থায়ী ব্যাকআপ (`archive_label`)।
2. পুরোনো ডাটাবেসের cron বন্ধ, তারপর সেটাকে **শুধু-পড়া** করা। নইলে পুরোনো CLI দিয়ে কেউ আপলোড করলে সেটা পুরোনো জায়গায় পড়ে হারিয়ে যাবে।
3. নতুন করে data আনা, সারির সংখ্যা আর fingerprint মেলানো।
4. Cron ও function-এ নতুন ঠিকানা, আসল R2 bucket ও secret বসানো, cron চালু।
5. ওয়েবসাইট নতুন ঠিকানা দিয়ে প্রকাশ।
6. ধাপ ৪.৬-এর তালিকা ধরে আবার পরীক্ষা, তারপর সবাইকে জানানো: **একবার লগইন, CLI নতুন করে নামানো।**

**ফিরে যাওয়া:** নতুন সার্ভারে কেউ কাজ শুরু করার আগে হলে ওয়েবসাইট পুরোনো ঠিকানায় ফেরানো আর পুরোনোটার লেখা চালু করাই যথেষ্ট।
তার পরে ফিরতে হলে নতুন data-ও ফেরত নিতে হবে, তাই সকালের আগেই সিদ্ধান্ত। পুরোনো Supabase অন্তত এক মাস রাখা হবে।

## ৭. সরানোর পর

- **ব্যাকআপ:** প্রতি রাতে এনক্রিপ্ট করে R2-তে। GitHub আর ডাটাবেসে পৌঁছাতে পারবে না, তাই `scripts/db-backup.sh` ম্যাকেই চলবে। মাসে একবার ফিরিয়ে দেখা।
- **নজরদারি:** `uptime.yml` বাইরে থেকে দেখে, তাই ম্যাক বন্ধ হলেও খবর আসে।
- **প্রকাশ:** `main`-এ push করলে আর ডাটাবেস ও function নিজে বদলাবে না। তার জন্য আলাদা ধাপ বানাতে হবে।
- **আপডেট:** macOS ও Supabase মাসে একবার, আগে ব্যাকআপ।
- কয়েক সপ্তাহ ঠিক চললে ওয়েবসাইটও Vercel থেকে ম্যাকে।

## যা জানা আছে, যা নেই

**দেখা হয়েছে (২ জানুয়ারি ২০২৭, শুধু পড়ে):** পাসওয়ার্ড bcrypt-এ, authenticator-এর গোপন মান সাধারণ রূপে আছে। তাই পাসওয়ার্ড ও authenticator সাথে চলে যাওয়ার কথা।
ঠিকানা একই থাকায় passkey-ও। Function-গুলো Docker-এ অঞ্চল (`SB_REGION`) না পেলে নিজেই কাজ করে।

**এখনো পরীক্ষা হয়নি:** Supabase-এর পুরো Docker setup আমাদের data দিয়ে, M6-এ গতি, অফিসের ইন্টারনেট, বিদ্যুৎ গেলে ফেরা,
আর `craftlyrobot.com`-এর DNS Cloudflare-এ আছে কি না (Tunnel-এর জন্য লাগবে)।
