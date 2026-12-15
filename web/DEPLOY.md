# Deploying: GitHub → Vercel (app) + Supabase (database)

Every secret below goes **directly into the Supabase or Vercel dashboard**. Never paste one into
chat, an issue, a commit or a file in this repository.

## 1. Supabase: create the database

1. https://supabase.com → **New project**. Pick a strong database password (save it in your password manager)
   and the region closest to your users (for India: **Mumbai, ap-south-1**).
2. When it's ready: **Connect** (top bar) → **Connection string** → **Transaction pooler**.
   Copy the URI (port **6543**) and put your database password in it. This is `DATABASE_URL`.
   Use the pooler, not the direct connection: Vercel needs it.
3. **Project Settings → Database → SSL Configuration → Download certificate**.
   Open the `.crt` file in Notepad; its whole text (from `-----BEGIN CERTIFICATE-----` to
   `-----END CERTIFICATE-----`) is `DATABASE_CA_CERT`. It lets the app verify it's really talking to Supabase.
4. Recommended: **Project Settings → Database → Network restrictions** stays open (Vercel's addresses change),
   and **SSL enforcement** on.

You don't need to create tables. The app creates them, its own restricted role and all security rules
on its first start, and removes Supabase's public API access to them.

## 2. Vercel: create the app

1. https://vercel.com → **Add New… → Project** → import the GitHub repository (allow Vercel access to it).
2. **Root Directory: `web`**. Framework: Next.js (detected). Leave build settings as they are.
3. **Environment Variables**, before the first deploy:

| Name | Value |
|---|---|
| `DATABASE_URL` | Supabase transaction pooler URI (step 1.2) |
| `DATABASE_CA_CERT` | Text of the Supabase certificate (step 1.3) |
| `AUTH_SECRET` | 64 random characters. Run this in **your own** PowerShell and paste the output: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `SUPER_ADMIN_EMAILS` | Your own sign-in address |
| `ALLOWED_EMAIL_DOMAINS` | `fieldassist.com,gmail.com` |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` |
| `SMTP_USER` | The Gmail address that sends mail |
| `SMTP_PASS` | Its 16-character Google **App Password** (not the account password) |
| `MAIL_FROM` | `CV Ops Tracker <the same Gmail address>` |
| `APP_URL` | `https://<your-project>.vercel.app` (fix it after the first deploy if the name differs) |
| `AZURE_STORAGE_CONNECTION_STRING` | Optional now: read-only SAS (Read + List) connection string |

4. **Deploy**. Then **Settings → Functions → Function Region**: choose the region next to your Supabase
   project (Mumbai: `bom1`) and redeploy. This keeps every page fast.

## 3. First sign-in

Open the site, sign in with the address in `SUPER_ADMIN_EMAILS`, and check your inbox for the code.
You are the first Super Admin. Invite the team from **Users & Access**.

## Changing settings later

Vercel → Project → Settings → Environment Variables, then **Deployments → … → Redeploy**.
Rotate `AUTH_SECRET` to sign everyone out; rotate `SMTP_PASS` or the Azure SAS by replacing the value.

## Not in this version

The monthly digest email is turned off (`DIGEST_SCHEDULE` unset). Reports and Excel exports work.
