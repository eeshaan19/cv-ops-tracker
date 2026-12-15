# CV Ops Tracker

One place for every computer vision model: versions, training data, evaluations, deployments,
retraining requests and cycles, SKU coverage, and the monthly digest.

Design notes: [../docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md). Deploying: [DEPLOY.md](DEPLOY.md).

## Run it locally

Needs Node.js 20 or newer.

```powershell
npm install
npm run dev
```

Open http://localhost:3000 and sign in with a `@fieldassist.com` or `@gmail.com` address
(change this with `ALLOWED_EMAIL_DOMAINS`; temporary-mail services are always refused).
Every code request and sign-in is written to the server log with the address used.

- The database is created in `.data/pglite` the first time the app starts. No database install is needed.
- `.env.local` has `SEED_SAMPLE_DATA=true`, which fills an empty database with **fictional sample data**
  and shows a yellow "Sample data" banner. In this mode no email is sent: sign-in codes and notices are
  printed in the terminal running `npm run dev`.
- Sample Super Admins: `aarav.mehta@fieldassist.com`, `priya.nair@fieldassist.com`.
  Sample Admin: `rohan.verma@fieldassist.com`. Sample Manager: `vikram.rao@fieldassist.com`.
  Sample Viewer: `meera.joshi@fieldassist.com`.

### Start again with an empty database

Stop the dev server first (only one process can open the local database), then:

```powershell
npm run db:reset
```

To start with real data only, also set `SEED_SAMPLE_DATA=false` and put your own address in
`SUPER_ADMIN_EMAILS` in `.env.local`. That address becomes the first Super Admin on its first sign-in.

## Your first Super Admin and invites

Put your own address in `SUPER_ADMIN_EMAILS` in `.env.local`. It becomes a Super Admin on first sign-in.
From **Users & Access** you can then invite `@fieldassist.com` people as Admin, Manager or Viewer;
each gets an email with their role and a sign-in link.

## Model weights from Azure Blob Storage

1. In the Azure portal, create a SAS for the storage account (or container) with **Read** and **List** only,
   and an expiry date. Copy its connection string.
2. Put it in `.env.local` as `AZURE_STORAGE_CONNECTION_STRING` (never in chat or in git).
   Optionally limit the scan with `AZURE_BLOB_CONTAINERS`.
3. Restart and open **Blob weights** (Admins and Super Admins).

The app reads `…/<company id>/weights/v11/…` and `…/<company id>/weights/…`. When a company has files in
`weights/v11`, that folder is its source of truth and files directly in `weights/` are shown as superseded.
Company ids are matched to each company's id in the tracker; unknown ids can be added in one click.
The app only lists files; it never downloads, changes or deletes anything in storage.

## Send real email (Gmail)

1. In the Google account you'll send from, turn on 2-Step Verification.
2. Create an App Password: Google Account → Security → 2-Step Verification → App passwords.
   You get 16 characters. That is the only password the app needs; never use the account password.
3. Add to `.env.local` (this file is never committed):

   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=<the Gmail address>
   SMTP_PASS=<the 16-character app password, no spaces>
   MAIL_FROM=CV Ops Tracker <the Gmail address>
   SEED_SAMPLE_DATA=false
   ```

4. Reset the database (above) so sample mode is off, and restart.

Gmail allows about 500 messages a day from a personal account, which is plenty for sign-in codes,
notices and a monthly digest to a team.

## Production

Set these in the host's settings, not in files (see `.env.example` for all of them):

| Setting | Value |
|---|---|
| `DATABASE_URL` | PostgreSQL 16+ connection string. The app creates its tables and roles on start. The user needs rights to create roles once. |
| `AUTH_SECRET` | 64 random hex characters: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `SUPER_ADMIN_EMAILS` | The two Super Admin addresses, comma-separated |
| `SMTP_*`, `MAIL_FROM` | As above. In production the app refuses to start sign-in without them. |
| `APP_URL` | The address people open, for links in emails |
| `TRUST_PROXY` | `true` only behind a proxy that sets `X-Forwarded-For` |

Serve over HTTPS. Sample data is never loaded in production.

## Checks

```powershell
npm run test:security
npm run test:security:pg
```

Runs 66 checks of roles, database row security, the audit log and sign-in against a throwaway
database. The `:pg` variant runs them over the real Postgres protocol as a non-superuser, like on Supabase. Also: `npx tsc --noEmit`, `npm run lint`, `npm run build`.

## Monthly digest

Sent automatically on the 1st of each month from 09:00 India time to every active user, once per month
(a missed run catches up on the next start). Super Admins can also send it from Reports.
Set `DIGEST_SCHEDULE=off` on any extra server instances so only one sends.
