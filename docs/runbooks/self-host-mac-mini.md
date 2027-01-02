# Craftly Workspace — Mac mini-তে Self-Host Runbook

এই runbook ধাপে ধাপে বলে কীভাবে পুরো সিস্টেম (database, login, file storage,
edge functions, website) Supabase Cloud থেকে সরিয়ে নিজেদের Mac mini-তে
২৪/৭ চালানো যায়। Command-গুলো যেমন আছে তেমন কপি করে চালানো যাবে;
`<...>` লেখা জায়গায় নিজেদের মান বসাতে হবে।

> ⚠️ **আগে [move-to-m6.md](move-to-m6.md) পড়ুন।** ওয়ার্কস্পেস নতুন একটা M6 Mac mini-তে যাবে, আগের দুটোতে নয়।
> ধাপের ক্রম, কপির সময়কার বিপদ আর এখনকার তালিকাগুলো সেখানে; দুটোয় অমিল থাকলে সেটাই ঠিক।
> এই ফাইলে বিস্তারিত কমান্ড। নিচে "Mac mini #1" মানে নতুন M6; "#2" মানে দ্বিতীয় একটা যন্ত্র, যদি থাকে।

---

## সূচি

0. [পুরো ছবিটা](#0-পুরো-ছবিটা)
1. [কেনাকাটা ও প্রস্তুতি](#1-কেনাকাটা-ও-প্রস্তুতি)
2. [Mac mini #1 সেটআপ (২৪/৭ সার্ভার)](#2-mac-mini-1-সেটআপ-২৪৭-সার্ভার)
3. [Supabase নিজের মেশিনে চালানো](#3-supabase-নিজের-মেশিনে-চালানো)
4. [Login-এর ইমেইল (SMTP)](#4-login-এর-ইমেইল-smtp)
5. [Edge functions বসানো](#5-edge-functions-বসানো)
6. [Domain + Cloudflare Tunnel](#6-domain--cloudflare-tunnel)
7. [Website চালানো](#7-website-চালানো)
8. [পুরোনো Supabase থেকে data সরানো](#8-পুরোনো-supabase-থেকে-data-সরানো)
9. [Cron, push notification ও secret ঠিক করা](#9-cron-push-notification-ও-secret-ঠিক-করা)
10. [Cutover দিন (চূড়ান্ত সরানো)](#10-cutover-দিন-চূড়ান্ত-সরানো)
11. [Backup (সবচেয়ে জরুরি)](#11-backup-সবচেয়ে-জরুরি)
12. [Monitoring](#12-monitoring)
13. [নিয়মিত রক্ষণাবেক্ষণ](#13-নিয়মিত-রক্ষণাবেক্ষণ)
14. [সমস্যা হলে (Troubleshooting)](#14-সমস্যা-হলে-troubleshooting)
15. [চূড়ান্ত checklist](#15-চূড়ান্ত-checklist)

---

## 0. পুরো ছবিটা

```
ব্যবহারকারী ─► Cloudflare (domain, HTTPS, DDoS সুরক্ষা)
                    │  Cloudflare Tunnel (port খুলতে হয় না, বাসার IP লুকানো থাকে)
                    ▼
┌──────────────────────────── Mac mini #1 (মূল সার্ভার) ───────────────────────────┐
│ OrbStack (Docker)                                                               │
│   Supabase: Postgres + Auth + Storage + Edge Functions + Kong + Studio          │
│ Caddy: website (dist/)                                                          │
│ cloudflared: tunnel                                                              │
└───────────────┬─────────────────────────────────────────────────────────────────┘
                │ প্রতি ৬ ঘণ্টায় database dump + ফাইল কপি
                ▼
┌──────── Mac mini #2 (backup / standby) ────────┐ ──► রাতে বাইরের cloud-এ কপি
│ backup রাখা, মাসিক restore পরীক্ষা, দরকারে     │     (Cloudflare R2 / Backblaze B2)
│ মূল সার্ভার হিসেবে চালু করা                    │
└────────────────────────────────────────────────┘
Mac mini #3: training-এর কাজ, বা দ্বিতীয় standby
```

**Domain-এর নাম (উদাহরণ; নিজেদের domain বসাবেন):**

| ঠিকানা | কী চলবে |
|---|---|
| `app.<domain>` | Website |
| `api.<domain>` | Supabase API, login, storage আর edge functions |
| `studio.<domain>` | Supabase Studio (admin panel; শুধু আপনাদের জন্য) |

**আমাদের app Supabase-এর যা যা ব্যবহার করে (সবই self-host-এ পাওয়া যায়):**

- **Postgres:** RLS, `pg_cron`, `pg_net`, `pg_trgm`, vault।
- **Auth:** ইমেইল/password দিয়ে login।
- **Storage buckets:**
  - `corpus-archives` (200 MB সীমা)
  - `corpus-staging`
  - `corpus-audit-references`
  - `profile-avatars` (public)
  - `department-playbooks`
  - `work-attachments`
  - `member-identity`
- **Edge functions:** `corpus-upload`, `corpus-api`, `corpus-cli`, `prompt-push`, `account-verify`, `account-signup`, `chat-calls`, `chat-files`, `meetings`, `mcp`। দশটাতেই `verify_jwt = false`।
- **Cron job:** ২২টা, তার ১৩টা একটা edge function-কে ডাকে। তালিকা: `select jobname, schedule from cron.job;`

---

## 1. কেনাকাটা ও প্রস্তুতি

| জিনিস | কেন | আনুমানিক খরচ |
|---|---|---|
| Mac mini #1 (কমপক্ষে 16 GB RAM, 512 GB SSD) | মূল সার্ভার | — |
| Mac mini #2 | backup / standby | — |
| Online UPS (প্রতিটা Mac mini + router-এর জন্য) | বিদ্যুৎ গেলে চালু রাখা | — |
| দুটো ভিন্ন ISP (সম্ভব হলে) | একটা গেলে অন্যটা | মাসিক |
| External SSD (1–2 TB) | লোকাল backup | এককালীন |
| Domain | `app.` / `api.` ঠিকানা | বছরে ~$10–15 |
| Cloudflare account | DNS + Tunnel | Free |
| ইমেইল সার্ভিস (Amazon SES / Resend / Brevo) | login-এর ইমেইল | Free বা কয়েক সেন্ট |
| Cloudflare R2 বা Backblaze B2 | বাসার বাইরের backup | মাসে $1-এর কম |

**আগে থেকে জোগাড় করে রাখুন (Supabase dashboard থেকে):**

1. পুরোনো project-এর **database connection string**: Project → Connect → *Session pooler* URI।
2. পুরোনো project-এর **service_role key**: Project Settings → API Keys।
3. Edge function secret-গুলোর মান, যদি কোথাও লেখা থাকে।
   - Supabase secret-এর মান পরে আর দেখা যায় না, তাই না থাকলে নতুন বানাতে হবে (ধাপ ৯ দেখুন)।
   - Secret-গুলো: `CLI_KEY_ENCRYPTION_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PROMPT_SITE_URL`, `CRAFTLY_MAX_UPLOAD_BYTES` (থাকলে), `CRAFTLY_STATIC_WORKER_URL` (থাকলে)।

---

## 2. Mac mini #1 সেটআপ (২৪/৭ সার্ভার)

### 2.1 macOS সেটিংস

```bash
# কখনো sleep হবে না; বিদ্যুৎ গেলে আবার এলে নিজে চালু হবে; network-এ জাগবে
sudo pmset -a sleep 0 disksleep 0 displaysleep 10
sudo pmset -a autorestart 1
sudo pmset -a womp 1
pmset -g   # যাচাই: sleep 0, autorestart 1
```

- **System Settings → Energy** (বা Energy Saver): "Start up automatically after a power failure" চালু করুন। "Prevent automatic sleeping" চালু করুন।
- **System Settings → Users & Groups → Automatically log in as:** সার্ভারের user।
  - নোট: FileVault চালু থাকলে auto-login কাজ করে না।
  - নিরাপত্তা আর নিজে চালু হওয়ার মধ্যে একটা বেছে নিতে হবে। সার্ভারটা তালাবদ্ধ ঘরে থাকলে FileVault বন্ধ রাখাই বাস্তবসম্মত।
- **System Settings → General → Software Update:** automatic install **বন্ধ** রাখুন। update নিজেরা হাতে দেবেন (ধাপ ১৩)।
- **System Settings → General → Sharing:**
  - Remote Login (SSH) চালু করুন।
  - Screen Sharing দরকার হলে চালু করুন।
- Mac mini-কে router-এ একটা **নির্দিষ্ট local IP** দিন (DHCP reservation)।

### 2.2 দরকারি software

```bash
# Homebrew
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

brew install git node@26 postgresql@17 cloudflared caddy rclone jq
brew install --cask orbstack
```

- OrbStack একবার খুলে settings-এ **"Start at login"** চালু করুন।
- এরপর `docker version` চললে Docker তৈরি।

### 2.3 দূর থেকে নিরাপদে ঢোকা (ঐচ্ছিক, কিন্তু সুপারিশকৃত)

**Tailscale** install করুন (`brew install --cask tailscale`)। এতে বাসার বাইরে থেকে SSH দিয়ে Mac mini-তে ঢোকা যাবে, কোনো port খুলতে হবে না। Mac mini #2-তেও একই কাজ করুন।

---

## 3. Supabase নিজের মেশিনে চালানো

### 3.1 Official docker setup নামানো

```bash
sudo mkdir -p /opt/craftly && sudo chown "$USER" /opt/craftly
cd /opt/craftly
git clone --depth 1 https://github.com/supabase/supabase supabase-src
mkdir supabase
cp -rf supabase-src/docker/* supabase/
cp supabase-src/docker/.env.example supabase/.env
cd supabase
```

### 3.2 গোপন key বানানো

`.env` ফাইলের সব default গোপন মান **অবশ্যই** বদলাতে হবে। এগুলো চালু হওয়ার আগে বদলাতে হবে, পরে বদলানো কঠিন।

```bash
# এলোমেলো মান বানানোর জন্য
openssl rand -hex 32     # প্রতিবার নতুন একটা
```

| `.env`-এর মান | কী বসাবেন |
|---|---|
| `POSTGRES_PASSWORD` | `openssl rand -hex 32` |
| `JWT_SECRET` | `openssl rand -hex 32` (কমপক্ষে ৩২ অক্ষর) |
| `ANON_KEY`, `SERVICE_ROLE_KEY` | `JWT_SECRET` দিয়ে বানানো JWT (নিচে দেখুন) |
| `DASHBOARD_USERNAME` / `DASHBOARD_PASSWORD` | Studio-তে ঢোকার নাম/password |
| `SECRET_KEY_BASE` | `openssl rand -hex 32` |
| `VAULT_ENC_KEY` | `openssl rand -hex 16` (ঠিক ৩২ অক্ষর) |
| `PG_META_CRYPTO_KEY` (থাকলে) | `openssl rand -hex 16` |
| `LOGFLARE_*_TOKEN` (থাকলে) | `openssl rand -hex 32` |

**ANON_KEY আর SERVICE_ROLE_KEY:**
- Supabase repo-তে key বানানোর script থাকলে (`supabase-src/docker/utils/` ফোল্ডারে দেখুন) সেটা চালান।
- না থাকলে Supabase-এর self-hosting docs-এর "Generate API keys" অংশের tool দিয়ে নিজের `JWT_SECRET` বসিয়ে দুটো key বানান: একটা `role: anon`, একটা `role: service_role`।

> 🔐 পুরো `.env` ফাইলটা password manager-এ (Bitwarden / 1Password) কপি করে রাখুন।
> এটা হারালে database আর login খোলা যাবে না।

### 3.3 ঠিকানা ও সীমা বসানো (`.env`)

```dotenv
SITE_URL=https://app.<domain>
ADDITIONAL_REDIRECT_URLS=https://app.<domain>/**
API_EXTERNAL_URL=https://api.<domain>
SUPABASE_PUBLIC_URL=https://api.<domain>

# আমাদের সব function-ই নিজে auth যাচাই করে (verify_jwt = false)
FUNCTIONS_VERIFY_JWT=false

# নতুন কেউ নিজে sign up করতে পারবে কিনা: বর্তমান সিস্টেমের মতোই রাখুন
DISABLE_SIGNUP=false
ENABLE_EMAIL_SIGNUP=true
ENABLE_EMAIL_AUTOCONFIRM=false
```

- Storage-এর ফাইল সীমা: `docker-compose.yml`-এর `storage` service-এ `FILE_SIZE_LIMIT` খুঁজে `209715200` (200 MB) করুন। এটা `corpus-archives` bucket-এর সীমার সমান।

### 3.4 চালু করা

```bash
cd /opt/craftly/supabase
docker compose pull
docker compose up -d
docker compose ps        # সব container "healthy" হওয়া পর্যন্ত অপেক্ষা করুন
```

যাচাই:

```bash
curl -s http://localhost:8000/auth/v1/health -H "apikey: <ANON_KEY>"   # {"version":...} এলে ঠিক
```

- Studio দেখা যাবে `http://localhost:8000`-এ, `DASHBOARD_USERNAME`/`DASHBOARD_PASSWORD` দিয়ে।
- Container-গুলো `restart: unless-stopped`। তাই Mac চালু হলে OrbStack-এর সাথে নিজে থেকে উঠে আসবে।

---

## 4. Login-এর ইমেইল (SMTP)

নিজের মেশিন থেকে সরাসরি ইমেইল পাঠালে তা spam-এ যায়। তাই একটা ইমেইল সার্ভিস ব্যবহার করুন। উদাহরণ নিচে Amazon SES দিয়ে; Resend বা Brevo-ও একই রকম।

1. SES-এ নিজের domain verify করুন। DNS-এ DKIM record বসাতে হবে; Cloudflare DNS-এ দিন।
2. SES "sandbox" থেকে বের হওয়ার আবেদন করুন (production access)।
3. SMTP credential বানান।
4. `.env`-এ বসান:

```dotenv
SMTP_ADMIN_EMAIL=no-reply@<domain>
SMTP_HOST=email-smtp.<region>.amazonaws.com
SMTP_PORT=587
SMTP_USER=<smtp-user>
SMTP_PASS=<smtp-password>
SMTP_SENDER_NAME=Craftly Workspace
```

5. `docker compose up -d` আবার চালান।
6. Studio থেকে একটা test user-কে "Send password recovery" পাঠিয়ে দেখুন ইমেইল inbox-এ আসে কিনা।

Cloudflare DNS-এ **SPF** আর **DMARC** record-ও বসান, নাহলে ইমেইল spam-এ যেতে পারে।

---

## 5. Edge functions বসানো

Self-hosted Supabase-এ function থাকে `volumes/functions/<নাম>/` ফোল্ডারে।

```bash
cd /opt/craftly
git clone https://github.com/iammahmudhasan/Craftly-Corpus-Generator app-src

for fn in _shared corpus-upload corpus-api corpus-cli prompt-push account-verify account-signup chat-calls chat-files meetings mcp; do
  rm -rf supabase/volumes/functions/$fn
  cp -R app-src/supabase/functions/$fn supabase/volumes/functions/$fn
done
# deno-shim.d.ts আর tsconfig.json শুধু type-check-এর জন্য; কপি করার দরকার নেই
```

**Secret বসানো:** `supabase/docker-compose.yml`-এর `functions` service-এর `environment:` অংশে যোগ করুন।

```yaml
      CLI_KEY_ENCRYPTION_SECRET: ${CLI_KEY_ENCRYPTION_SECRET}
      VAPID_PUBLIC_KEY: ${VAPID_PUBLIC_KEY}
      VAPID_PRIVATE_KEY: ${VAPID_PRIVATE_KEY}
      VAPID_SUBJECT: ${VAPID_SUBJECT}
      PROMPT_SITE_URL: ${PROMPT_SITE_URL}
      CRAFTLY_MAX_UPLOAD_BYTES: ${CRAFTLY_MAX_UPLOAD_BYTES}
      CRAFTLY_STATIC_WORKER_URL: ${CRAFTLY_STATIC_WORKER_URL}
```

মানগুলো `.env`-এ দিন। কোনটা কোথা থেকে আসবে, তা ধাপ ৯-এ দেওয়া আছে।

- `SUPABASE_URL` আর `SUPABASE_SERVICE_ROLE_KEY` self-hosted setup নিজেই function-কে দেয়।
- `docker-compose.yml`-এ দেখে নিন এগুলো আছে কিনা।

```bash
cd /opt/craftly/supabase && docker compose up -d functions
curl -s "http://localhost:8000/functions/v1/prompt-push?action=config"   # VAPID public key ফেরত এলে ঠিক
```

> Function-গুলো `npm:` / `jsr:` dependency প্রথমবার চালানোর সময় ইন্টারনেট থেকে নামায়।
> তাই প্রথম request একটু ধীর হতে পারে।

**পরে code বদলালে:** `git -C app-src pull`, উপরের `for` loop আবার চালান, তারপর `docker compose restart functions`।

---

## 6. Domain + Cloudflare Tunnel

1. Domain-এর nameserver Cloudflare-এ দিন (Cloudflare → Add site)।
2. Tunnel বানান:

```bash
cloudflared tunnel login                     # browser খুলবে, domain বেছে নিন
cloudflared tunnel create craftly            # একটা tunnel ID আর credentials ফাইল দেবে
cloudflared tunnel route dns craftly app.<domain>
cloudflared tunnel route dns craftly api.<domain>
cloudflared tunnel route dns craftly studio.<domain>
```

3. `~/.cloudflared/config.yml` বানান:

```yaml
tunnel: <TUNNEL-ID>
credentials-file: /Users/<user>/.cloudflared/<TUNNEL-ID>.json
ingress:
  - hostname: app.<domain>
    service: http://localhost:8080        # Caddy (website)
  - hostname: api.<domain>
    service: http://localhost:8000        # Supabase Kong
  - hostname: studio.<domain>
    service: http://localhost:8000        # Studio (Cloudflare Access দিয়ে লক করুন!)
  - service: http_status:404
```

4. Service হিসেবে চালু করুন, যাতে restart-এর পর নিজে চলে:

```bash
sudo cloudflared service install
sudo launchctl list | grep cloudflared      # চলছে কিনা দেখা
```

5. **Studio লক করা (জরুরি):**
   - Cloudflare Zero Trust → Access → Applications → `studio.<domain>`-এ গিয়ে policy দিন: "Emails = আপনাদের admin ইমেইলগুলো"।
   - এটা না করলে পুরো database-এর admin panel ইন্টারনেটে খোলা থাকবে।
6. **SSL/TLS:** Cloudflare-এ mode "Full" রাখুন।

> Cloudflare free plan-এ একটা request-এর সর্বোচ্চ আকার 100 MB।
> আমাদের zip গড়ে ~১৪০ KB, তাই সমস্যা নেই। তবু 100 MB-এর বড় upload Cloudflare আটকে দেবে।

---

## 7. Website চালানো

### বিকল্প A (সবচেয়ে সহজ): Vercel-এই রাখা

- Vercel project → Settings → Environment Variables:
  - `VITE_SUPABASE_URL=https://api.<domain>`
  - `VITE_SUPABASE_ANON_KEY=<নতুন ANON_KEY>`
  - `VITE_PUBLIC_SITE_URL=https://app.<domain>` (অথবা Vercel-এর ঠিকানা)
- তারপর Redeploy করুন।
- Vercel-এ custom domain `app.<domain>` বসালে ধাপ ৬-এর `app.` ingress লাইনটা বাদ দিন।

### বিকল্প B: Mac mini-তেই চালানো

```bash
cd /opt/craftly/app-src
npm ci
VITE_SUPABASE_URL=https://api.<domain> \
VITE_SUPABASE_ANON_KEY=<নতুন ANON_KEY> \
VITE_PUBLIC_SITE_URL=https://app.<domain> \
npm run build
rm -rf /opt/craftly/site && cp -R dist /opt/craftly/site
```

`/opt/craftly/Caddyfile`:

```caddy
:8080 {
    root * /opt/craftly/site
    encode gzip zstd
    @sw path /prompt-sw.js /manifest.webmanifest /manifest-desktop.webmanifest /prompt-changelog.json
    header @sw Cache-Control "no-cache"
    try_files {path} /index.html
    file_server
}
```

```bash
caddy run --config /opt/craftly/Caddyfile      # প্রথমে হাতে চালিয়ে দেখুন
brew services start caddy                      # service হিসেবে (brew-এর Caddyfile path-এ config রাখুন)
```

**পরে website update:** `git pull`, তারপর উপরের build আর `cp` আবার চালান।

---

## 8. পুরোনো Supabase থেকে data সরানো

প্রথমে একবার **"মহড়া" (rehearsal)** করুন, পুরো প্রক্রিয়া পরীক্ষা করে দেখুন। আসল সরানো হবে cutover দিনে (ধাপ ১০), একই command দিয়ে।

### 8.1 Database dump (পুরোনো Supabase থেকে)

```bash
mkdir -p /opt/craftly/migration && cd /opt/craftly/migration
export OLD_DB_URL='postgresql://postgres.<ref>:<password>@<pooler-host>:5432/postgres'

npx supabase@latest db dump --db-url "$OLD_DB_URL" -f roles.sql --role-only
npx supabase@latest db dump --db-url "$OLD_DB_URL" -f schema.sql
npx supabase@latest db dump --db-url "$OLD_DB_URL" -f data.sql --use-copy --data-only
ls -lh *.sql
```

- এই dump-এ `auth.users` আছে, তাই **সবার password আগের মতোই কাজ করবে**। কাউকে নতুন account খুলতে হবে না।
- তবে `JWT_SECRET` নতুন, তাই সবাইকে একবার আবার login করতে হবে।

### 8.2 নতুন database-এ restore

```bash
cd /opt/craftly/migration
for f in roles.sql schema.sql; do
  docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 < "$f"
done
( echo "SET session_replication_role = replica;"; cat data.sql ) \
  | docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1
```

- "already exists" ধরনের error এলে বুঝবেন নতুন database-এ Supabase-এর নিজের object আগে থেকেই আছে।
- মহড়ার সময় সেগুলো দেখে নিন।
- পরিষ্কারভাবে আবার শুরু করতে চাইলে নিচের command দিয়ে database মুছে ধাপ 3.4 থেকে নতুন করে শুরু করুন। **এটা শুধু মহড়ায় করবেন; ভেতরের সব data মুছে যায়।**

```bash
docker compose down -v && rm -rf volumes/db/data
```

**যাচাই:** সংখ্যাগুলো পুরোনো Supabase-এর SQL editor-এ একই query চালিয়ে মিলিয়ে দেখুন।

```bash
docker exec -i supabase-db psql -U postgres -d postgres -c \
 "select (select count(*) from public.corpus_uploads) uploads,
         (select count(*) from auth.users) users,
         (select max(corpus_seq) from public.corpus_uploads) max_seq;"
```

**গঠন একই কিনা:** নিচের ফাইলটা শুধু পড়ে, কিছু বদলায় না। দুই database-এ চালিয়ে মিলান (`docs/decisions/0071`)। পার্থক্য থাকলে আগে সেটা ঠিক করুন; Supabase-এর নিজের `public.rls_auto_enable()` ছাড়া আর কিছু আলাদা থাকার কথা না।

```bash
psql "$OLD_DB_URL" -At -f scripts/local-staging/fingerprint.sql > old.txt
docker exec -i supabase-db psql -U postgres -d postgres -At < scripts/local-staging/fingerprint.sql > new.txt
diff old.txt new.txt
```

**সাইন-ইনের দ্বিতীয় ধাপের পাহারা:** এটা role-এর setting, তাই dump-এ আসে না। না বসালে শুধু password দিয়েই database উত্তর দেবে (`docs/decisions/0072`)। নতুন সার্ভারে একবার চালান:

```bash
docker exec -i supabase-db psql -U supabase_admin -d postgres -c "ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.check_session'; NOTIFY pgrst, 'reload config';"
```

### 8.3 Storage-এর ফাইল কপি

Database-এ ফাইলের তালিকা (`storage.objects`) এসেছে, কিন্তু আসল ফাইল আসেনি। নিচের ধাপগুলো তালিকা মুছে ফাইলসহ নতুন করে কপি করে।

**ক) পুরোনো তালিকা মোছা।** এটা শুধু নতুন সার্ভারে চালাবেন; bucket-গুলো থেকে যাবে।

```bash
docker exec -i supabase-db psql -U postgres -d postgres -c "delete from storage.objects;"
```

**খ) কপির script বানানো।** `/opt/craftly/migration/copy-storage.mjs`:

```js
// ব্যবহার: node copy-storage.mjs   (আবার চালালে আগে কপি হওয়া ফাইল বাদ দেয়)
import { createClient } from '@supabase/supabase-js';

const OLD = createClient(process.env.OLD_URL, process.env.OLD_SERVICE_KEY, { auth: { persistSession: false } });
const NEW = createClient(process.env.NEW_URL, process.env.NEW_SERVICE_KEY, { auth: { persistSession: false } });
const BUCKETS = ['corpus-archives', 'corpus-staging', 'corpus-audit-references',
                 'profile-avatars', 'department-playbooks', 'work-attachments', 'member-identity'];

async function listAll(client, bucket, prefix = '') {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw new Error(`${bucket}/${prefix}: ${error.message}`);
    for (const e of data) {
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.id === null) out.push(...await listAll(client, bucket, path)); // ফোল্ডার
      else out.push(path);
    }
    if (data.length < 1000) return out;
  }
}

for (const bucket of BUCKETS) {
  const src = await listAll(OLD, bucket);
  const have = new Set(await listAll(NEW, bucket).catch(() => []));
  let done = 0, failed = 0;
  for (const path of src) {
    if (have.has(path)) continue;
    const { data, error } = await OLD.storage.from(bucket).download(path);
    if (error) { failed++; console.error('download', bucket, path, error.message); continue; }
    const { error: upErr } = await NEW.storage.from(bucket)
      .upload(path, data, { upsert: true, contentType: data.type || 'application/octet-stream' });
    if (upErr) { failed++; console.error('upload', bucket, path, upErr.message); continue; }
    if (++done % 200 === 0) console.log(bucket, done, '/', src.length);
  }
  console.log(`${bucket}: source=${src.length} copied=${done} failed=${failed}`);
}
```

**গ) Script চালানো।**

```bash
cd /opt/craftly/migration
npm init -y >/dev/null && npm install @supabase/supabase-js
export OLD_URL=https://<old-ref>.supabase.co
export OLD_SERVICE_KEY=<পুরোনো service_role key>
export NEW_URL=http://localhost:8000
export NEW_SERVICE_KEY=<নতুন SERVICE_ROLE_KEY>
node copy-storage.mjs
```

- `failed=0` হওয়া পর্যন্ত script আবার চালান। আগে কপি হওয়া ফাইল বাদ যায়, তাই আবার চালালে সমস্যা নেই।

**ঘ) যাচাই।** ফাইলের সংখ্যা পুরোনো Supabase-এর সমান হতে হবে।

```bash
docker exec -i supabase-db psql -U postgres -d postgres -c \
 "select bucket_id, count(*) from storage.objects group by 1 order by 1;"
```

---

## 9. Cron, push notification ও secret ঠিক করা

### 9.1 Vault secret নতুন করে বানানো

পুরোনো vault secret নতুন সার্ভারে খোলা যাবে না, কারণ encryption key আলাদা। তাই মুছে নতুন বানান:

```sql
-- Studio → SQL editor-এ চালান
delete from vault.secrets where name = 'prompt_push_dispatch_secret';
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'prompt_push_dispatch_secret');
```

### 9.2 Cron job নতুন ঠিকানায়

```sql
select public.schedule_prompt_push_dispatch('https://api.<domain>/functions/v1/prompt-push');
select jobname, schedule from cron.job;          -- prompt-push-dispatch, */5 * * * *
```

১০ মিনিট পরে দেখুন cron চলছে কিনা:

```sql
select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
```

### 9.3 Function secret-গুলো কোথা থেকে আসবে

| Secret | মান |
|---|---|
| `CLI_KEY_ENCRYPTION_SECRET` | **পুরোনো মানটাই** দিন (থাকলে)। নতুন দিলে পুরোনো CLI key ব্যবহার করা যাবে, কিন্তু "Copy Key" কাজ করবে না। তখন admin-রা নতুন key বানিয়ে নেবেন। না থাকলে `openssl rand -hex 32` |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | পুরোনো জোড়া থাকলে সেটাই। না থাকলে নতুন বানান: `npx web-push generate-vapid-keys`। তখন সবাইকে website-এ bell চেপে notification আবার চালু করতে হবে |
| `VAPID_SUBJECT` | `https://app.<domain>` |
| `PROMPT_SITE_URL` | `https://app.<domain>` |
| `CRAFTLY_MAX_UPLOAD_BYTES` | পুরোনোটা, বা খালি রাখুন (default) |
| `CRAFTLY_STATIC_WORKER_URL` | পুরোনোতে থাকলে সেটাই; না থাকলে খালি |

বদলানোর পর: `docker compose up -d functions`।

---

## 10. Cutover দিন (চূড়ান্ত সরানো)

রাতে, কম ব্যস্ত সময়ে করুন। সময় লাগবে ১–২ ঘণ্টা।

1. **এক দিন আগে:** contributor-দের জানান কখন ৩০–৬০ মিনিট upload বন্ধ থাকবে।
2. **আগের দিন:** ধাপ 8.3-এর storage কপি একবার চালিয়ে রাখুন, যাতে কাজের দিন বেশিরভাগ ফাইল আগেই কপি হয়ে থাকে।
3. **Upload বন্ধ করুন** (সবাইকে থামতে বলুন), তারপর ৫ মিনিট অপেক্ষা করুন।
4. নতুন database পরিষ্কার করে ধাপ **8.1 → 8.2** আবার চালান। এবার সর্বশেষ data আসবে।
5. ধাপ **8.3**: `delete from storage.objects`, তারপর `node copy-storage.mjs` চালান। আগের দিনের কপি থাকায় এবার দ্রুত শেষ হবে। ফাইলের সংখ্যা মিলিয়ে দেখুন।
6. ধাপ **9.1, 9.2** চালান।
7. **Website-এর ঠিকানা বদলান:** ধাপ ৭, বিকল্প A বা B।
8. **পুরোনো Supabase-এর cron বন্ধ করুন**, যাতে দুই জায়গা থেকে push না যায়। পুরোনো project-এর SQL editor-এ:
   ```sql
   select cron.unschedule('prompt-push-dispatch');
   ```
9. **পরীক্ষা** (ধাপ ১৫-এর checklist)।
10. **CLI ব্যবহারকারী আর agent-দের জানান:** API-র নতুন ঠিকানা `https://api.<domain>/functions/v1/...`। CLI key একই থাকবে।
11. **পুরোনো Supabase project অন্তত ২ সপ্তাহ মুছবেন না।** এটাই rollback-এর পথ।
    - সমস্যা হলে website-এর env আবার পুরোনো ঠিকানায় ফিরিয়ে redeploy করুন।
    - তারপর পুরোনো cron আবার চালু করুন। পুরোনো project-এ `schedule_prompt_push_dispatch` পুরোনো ঠিকানা দিয়ে চালান।

---

## 11. Backup (সবচেয়ে জরুরি)

নিয়ম **3-2-1**: ৩টা কপি, ২টা আলাদা যন্ত্রে, ১টা বাসার বাইরে।

### 11.1 Mac mini #1-এ backup script

`/opt/craftly/backup.sh`:

```bash
#!/bin/bash
set -euo pipefail
TS=$(date +%Y%m%d-%H%M)
DEST=/opt/craftly/backups
mkdir -p "$DEST/db" "$DEST/storage"

# 1) Database (custom format, compressed)
docker exec supabase-db pg_dump -U postgres -d postgres -Fc > "$DEST/db/craftly-$TS.dump"

# 2) Storage ফাইল (শুধু নতুন/বদলানো ফাইল কপি হয়)
rsync -a --delete /opt/craftly/supabase/volumes/storage/ "$DEST/storage/"

# 3) .env আর config-এর কপি
cp /opt/craftly/supabase/.env "$DEST/env-$TS.bak"; chmod 600 "$DEST/env-$TS.bak"

# 4) Mac mini #2-তে কপি (Tailscale নাম বা local IP)
rsync -a "$DEST/" backup@macmini2:/opt/craftly-backups/

# 5) পুরোনো লোকাল dump মোছা (১৪ দিনের বেশি পুরোনো)
find "$DEST/db" -name '*.dump' -mtime +14 -delete
find "$DEST" -maxdepth 1 -name 'env-*.bak' -mtime +14 -delete
echo "backup ok $TS"
```

```bash
chmod +x /opt/craftly/backup.sh
/opt/craftly/backup.sh      # একবার হাতে চালিয়ে দেখুন
```

Mac mini #2-তে SSH key দিয়ে password ছাড়া ঢোকার ব্যবস্থা করুন:

```bash
ssh-keygen -t ed25519
ssh-copy-id backup@macmini2
```

### 11.2 প্রতি ৬ ঘণ্টায় নিজে চালানো (launchd)

`~/Library/LaunchAgents/com.craftly.backup.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.craftly.backup</string>
  <key>ProgramArguments</key><array><string>/opt/craftly/backup.sh</string></array>
  <key>StartInterval</key><integer>21600</integer>
  <key>StandardOutPath</key><string>/opt/craftly/backups/backup.log</string>
  <key>StandardErrorPath</key><string>/opt/craftly/backups/backup.log</string>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
</dict></plist>
```

```bash
launchctl load ~/Library/LaunchAgents/com.craftly.backup.plist
```

### 11.3 বাসার বাইরের কপি (রাতে একবার, Mac mini #2 থেকে)

```bash
rclone config        # "r2" নামে Cloudflare R2 (S3 compatible) remote বানান
rclone sync /opt/craftly-backups r2:craftly-backups --transfers 8
```

- এটা #2-এর launchd বা cron-এ দিনে একবার চালান।
- R2 bucket-এ lifecycle rule দিন: ৩০ দিনের পুরোনো dump মুছে যাবে।

### 11.4 মাসিক restore পরীক্ষা (Mac mini #2-তে)

যে backup কখনো restore করে দেখা হয়নি, সেটা কাজ করবে কিনা জানা নেই। তাই প্রতি মাসে একবার:

1. #2-তে ধাপ ৩ অনুযায়ী একটা Supabase চালান। একই `.env` ব্যবহার করুন, শুধু port আলাদা রাখুন।
2. Dump restore করুন:
   ```bash
   docker exec -i supabase-db pg_restore -U postgres -d postgres --clean --if-exists < craftly-<TS>.dump
   ```
3. Storage ফোল্ডার কপি করুন।
4. ধাপ 8.2-এর count query চালিয়ে মিলিয়ে দেখুন।
5. ফলাফল তারিখসহ লিখে রাখুন।

> **#1 পুরো নষ্ট হলে:** #2-তে এই restore করুন। তারপর `cloudflared` #2-তে একই tunnel
> credentials দিয়ে চালু করুন (`~/.cloudflared` ফোল্ডারটা backup-এ রাখুন)।
> DNS বদলাতে হবে না, tunnel নিজেই নতুন মেশিনে ঘুরে যাবে।

---

## 12. Monitoring

- **Uptime Kuma:** Mac mini #2-তে Docker দিয়ে চালান।
  ```bash
  docker run -d --restart unless-stopped -p 3001:3001 -v uptime-kuma:/app/data --name uptime-kuma louislam/uptime-kuma:1
  ```
  - Monitor যোগ করুন:
    - `https://app.<domain>`
    - `https://api.<domain>/auth/v1/health` (header `apikey: <ANON_KEY>`)
    - `https://api.<domain>/functions/v1/prompt-push?action=config`
  - Notification পাঠান Telegram বা ইমেইলে।
- **Disk:** সপ্তাহে একবার `df -h` চালান। storage দিনে ~৫০–৬০ MB বাড়ে।
- **Backup log:** `tail /opt/craftly/backups/backup.log`। শেষ লাইন "backup ok" হতে হবে।
- **Cloudflare Analytics:** অস্বাভাবিক traffic দেখা যায়।

---

## 13. নিয়মিত রক্ষণাবেক্ষণ

| কখন | কাজ |
|---|---|
| প্রতিদিন (১ মিনিট) | Uptime Kuma সবুজ কিনা, backup log "ok" কিনা |
| প্রতি সপ্তাহ | Disk space; `docker compose ps` সব healthy কিনা |
| প্রতি মাস | Restore পরীক্ষা (11.4); macOS security update (নিচের নিয়মে) |
| প্রতি ২–৩ মাস | Supabase image update (নিচে) |

**macOS update:** রাতে করুন। আগে `backup.sh` চালান, তারপর update দিন, restart-এর পর checklist (ধাপ ১৫) চালান।

**Supabase update:**

```bash
/opt/craftly/backup.sh                           # আগে backup
cd /opt/craftly/supabase-src && git pull
# নতুন docker-compose.yml আর .env.example-এর সাথে নিজেদেরটা মিলিয়ে নতুন কিছু থাকলে যোগ করুন
cd /opt/craftly/supabase && docker compose pull && docker compose up -d
docker compose ps
```

**App code update** (prompt, function বা website বদলালে):

```bash
cd /opt/craftly/app-src && git pull
# function → ধাপ ৫-এর for loop + docker compose restart functions
# database migration → নতুন supabase/migrations/*.sql ফাইল Studio SQL editor-এ চালান
# website → ধাপ ৭
```

---

## 14. সমস্যা হলে (Troubleshooting)

| লক্ষণ | কী দেখবেন |
|---|---|
| Site খুলছে না | `sudo launchctl list \| grep cloudflared`; Cloudflare Zero Trust-এ tunnel "Healthy" কিনা; ইন্টারনেট আছে কিনা |
| Login হচ্ছে না / ইমেইল আসে না | `docker compose logs auth --tail 100`; SMTP মান; SES sandbox থেকে বের হয়েছে কিনা |
| Upload ব্যর্থ | `docker compose logs functions --tail 200`; disk ভরা কিনা (`df -h`); `FILE_SIZE_LIMIT` |
| Push notification যায় না | ধাপ 9.2-এর `cron.job_run_details`; VAPID মান; `PROMPT_SITE_URL` |
| বিদ্যুৎ যাওয়ার পর সব বন্ধ | `pmset -g`-এ autorestart 1 কিনা; auto-login; OrbStack "Start at login" |
| Database ধীর | `docker stats`; RAM কম হলে Mac mini-তে অন্য কাজ বন্ধ করুন |
| সব container লাল | `cd /opt/craftly/supabase && docker compose down && docker compose up -d` (`-v` দেবেন **না**; দিলে data মুছে যায়) |

> ⚠️ **কখনো চালাবেন না:** production-এ `docker compose down -v` বা `rm -rf volumes/db`।
> এতে পুরো database মুছে যায়।

---

## 15. চূড়ান্ত checklist

Cutover-এর পরে, আর প্রতিবার বড় update-এর পরে, নিচের সবগুলো পরীক্ষা করুন:

- [ ] `https://app.<domain>` খোলে, HTTPS-এ তালা দেখায়
- [ ] পুরোনো একজন user তার পুরোনো password দিয়ে login করতে পারে
- [ ] "Forgot password" ইমেইল inbox-এ আসে (spam-এ না)
- [ ] Corpus Archives-এ archive-এর মোট সংখ্যা পুরোনোর সমান
- [ ] একটা পুরোনো archive download হয় আর zip খোলে
- [ ] একটা test zip upload হয়, আর নতুন serial নম্বর ঠিক পরের নম্বর পায়
- [ ] CLI: `curl -H "Authorization: Bearer <CLI key>" "https://api.<domain>/functions/v1/corpus-cli?action=list"` কাজ করে
- [ ] Profile ছবি দেখা যায় (public bucket)
- [ ] Notification: bell চালু → "Send test" → ফোনে আসে
- [ ] `cron.job_run_details`-এ প্রতি ৫ মিনিটে "succeeded"
- [ ] Live Upload Failure Diagnostics পেজ খোলে
- [ ] `backup.sh` চলেছে, আর Mac mini #2 ও R2-তে কপি আছে
- [ ] Uptime Kuma সব সবুজ
- [ ] `studio.<domain>` অচেনা ইমেইল দিয়ে খোলা যায় না (Cloudflare Access কাজ করছে)
- [ ] পুরোনো Supabase-এর cron বন্ধ (দুই জায়গা থেকে push যাচ্ছে না)

সব টিক পড়লে migration সম্পূর্ণ। পুরোনো Supabase project ২ সপ্তাহ পরে, শেষ backup নিয়ে, বন্ধ করুন।
