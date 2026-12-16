# Staging (test) deployment on Vercel

A public test copy of TestMaster to try everything before the real launch. It has its **own database, files and keys**,
uses **Razorpay test mode** (no real money), and can be deleted at any time without touching production.

| Piece | Service (free tier) | Region |
|---|---|---|
| Website + API | **Vercel**, root directory `apps/web` | Functions region **Mumbai (bom1)** |
| Database | **Neon** (Postgres) | Singapore, or Mumbai if offered |
| Redis (rate limits, upload queue) | **Upstash** Redis | Mumbai |
| Uploaded files | **Cloudflare R2** bucket (private) | automatic |
| Worker + extractor (read PDFs/CSVs) | **your PC** while testing | - |
| E-mail codes (optional) | **Brevo** SMTP | - |

Keep everything in or near India: the exam timer and autosave call the server constantly.

> Never paste keys or passwords into chats, tickets or code. Type them only into the service dashboards and your local
> `apps/web/.env.staging` file (git ignores it).

## Limits of this setup

* **Uploads over ~4.5 MB fail** (Vercel's request size limit). Normal text PDFs/CSVs are far smaller; big scanned PDFs are not.
* Uploaded files are **processed only while the worker runs on your PC** (step 6). Until then they wait in the queue.
* The **"Re-read file and fix imported questions"** button needs the extractor reachable from Vercel, so it does not work here.
* Vercel's free Hobby plan is for **non-commercial** use: fine for testing; the paying live site needs Pro or another host (see DEPLOYMENT.md).

## 1. Create the services

1. **Neon** → new project → copy two connection strings:
   * the **pooled** one (host contains `-pooler`) → for Vercel. Append `&pgbouncer=true&connect_timeout=15`.
   * the **direct** one (no `-pooler`) → for migrations and the seed from your PC.
2. **Upstash** → Create Database (Redis), Mumbai → copy the **`rediss://...` TCP URL** (not the REST URL).
3. **Cloudflare R2** → create bucket `testmaster-staging` (keep it private) → *Manage R2 API tokens* → token with
   *Object Read & Write* on that bucket → note Access Key ID, Secret Access Key and the endpoint
   `https://<account-id>.r2.cloudflarestorage.com`.
4. *(optional)* **Brevo** → SMTP & API → SMTP key; verify the sender address you will use as `MAIL_FROM`.
   Without SMTP the site still works: e-mailed sign-up/sign-in codes and password-reset mails are simply switched off.
5. Generate two random secrets (PowerShell, run twice):
   `[Convert]::ToBase64String((1..48 | % { Get-Random -Maximum 256 }) -as [byte[]])` → `AUTH_SECRET`, `CRON_SECRET`.

## 2. Create the database tables and the super admin (on your PC)

In PowerShell, from `apps/web` (shell values override `.env`, so your local setup is untouched):

```powershell
$env:DATABASE_URL = "<Neon DIRECT url>"
npx prisma migrate deploy
$env:SEED_SUPER_ADMIN_EMAIL = "<your admin e-mail>"
$env:SEED_SUPER_ADMIN_PASSWORD = "<new strong password - NOT the local one>"
npm run db:seed
Remove-Item Env:DATABASE_URL, Env:SEED_SUPER_ADMIN_EMAIL, Env:SEED_SUPER_ADMIN_PASSWORD
```

## 3. Create the Vercel project

1. vercel.com → **Add New → Project** → import your GitHub repo.
2. **Root Directory: `apps/web`** (framework is detected as Next.js; keep the default build command).
3. **Environment Variables** (Production):

| Variable | Value |
|---|---|
| `DATABASE_URL` | Neon **pooled** URL (with `&pgbouncer=true&connect_timeout=15`) |
| `REDIS_URL` | Upstash `rediss://...` URL |
| `AUTH_SECRET` | random secret from step 1.5 |
| `AUTH_URL` | `https://<project>.vercel.app` (fill in after the first deploy, then redeploy) |
| `CRON_SECRET` | the other random secret |
| `S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` |
| `S3_REGION` | `auto` |
| `S3_BUCKET` | `testmaster-staging` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | R2 token |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | **test mode** keys (`rzp_test_...`), or leave all three out to hide payments |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Brevo values (optional) |
| `BUSINESS_NAME` | optional, printed on receipts |

Do **not** set `EXTRACTOR_URL`, `ALLOW_LOCAL_STORAGE` or `RAZORPAY_API_BASE` on Vercel.

4. **Settings → Functions → Region: Mumbai (bom1).**
5. Deploy. If something is missing the site will not start, and the Vercel **Logs** say exactly which variable.
6. Set `AUTH_URL` to the final `https://...vercel.app` address and **Redeploy**.

Every push to `main` now redeploys the test site automatically.

## 4. Razorpay test webhook

Razorpay Dashboard (Test Mode) → Webhooks → URL `https://<project>.vercel.app/api/webhooks/razorpay`, the same secret
as `RAZORPAY_WEBHOOK_SECRET`, events as listed in [PAYMENTS.md](PAYMENTS.md). Pay with Razorpay's test cards/UPI.

## 5. Expired-attempt sweeper (optional)

GitHub repo → Settings → Secrets → Actions: `APP_URL` = `https://<project>.vercel.app`, `CRON_SECRET` = same value as
on Vercel. The `sweep.yml` workflow then closes attempts whose time ran out while the student was offline.

## 6. Run the worker on your PC (needed for uploads)

Create `apps/web/.env.staging` (ignored by git) with the **cloud** values:

```
DATABASE_URL=<Neon pooled url>
REDIS_URL=<Upstash rediss:// url>
S3_ENDPOINT=...
S3_REGION=auto
S3_BUCKET=testmaster-staging
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
EXTRACTOR_URL=http://localhost:8000
EXTRACTOR_SHARED_SECRET=<copy the line from your local .env>
```

Make sure the extractor container is running (`docker start tm-extractor`), then, from `apps/web`:

```powershell
$env:ENV_FILE = ".env.staging"; npm run worker
```

Leave the window open while you test uploads; close it (Ctrl+C) when done. Don't run your local `npm run worker`
at the same time against the same Upstash database. An always-on worker polls Redis continuously, which uses up
Upstash's free request allowance, so stop it when you are not testing. To make uploads work without your PC, deploy
the worker and extractor to Railway/Render later (see DEPLOYMENT.md, option B).

## 7. Test checklist

- [ ] Sign up → (e-mail code, if SMTP set) → dashboard
- [ ] Sign in as super admin → change password → enable 2FA (optional)
- [ ] Admin: category → exam → series → test; **upload a PDF/CSV inside the test** (worker running) → review → add to test
- [ ] Publish test, then publish the series (the test page warns until both are published)
- [ ] Student: take the test - timer, autosave, palette scroll, submit → result and solutions
- [ ] Paid series: buy with Razorpay test card → receipt → access granted
- [ ] Repeat the student flow on a real phone (Android + iPhone)

## Removing the test site

Delete the Vercel project, the Neon project, the Upstash database and the R2 bucket (and revoke its token).
