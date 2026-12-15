# CV Model Lifecycle Tracker — Architecture Proposal (Phase 2, v1)

Status: **DRAFT — awaiting approval**. No implementation code has been written.

## 1. What changed after the interview

| Topic | Decision |
|---|---|
| Top-level entity | **Company** (client, identified by its `companyid`). Everything hangs off a company. |
| Models | Each company has exactly **one SKU model**, plus optional **Competition / Object / Asset / Rack** models. Uniqueness enforced: one active SKU model per company. |
| SKUs | Belong to **one company only** (not shared). Populated **automatically from the model's `data.yaml` (`names:`)** when a version is registered; admins only set display names / categories. |
| Versioning | Models are deployed to blob storage with no history today → this app **is the version tracker**. Every version records blob path + SHA-256 of the weights file, parent version, class list, dataset version, training run, evaluations, deployments. Nothing is overwritten. |
| Accuracy | Headline = **mAP50**. A separate **accuracy report** (custom metric + linked report file) is stored alongside. Per-SKU metrics optional. Each evaluation records its test set; when the test set changed between versions the comparison is flagged **"not like-for-like"** instead of showing a misleading delta. |
| Annotation | Roboflow (manual). v1 stores Roboflow project/version links + manually entered counts. Roboflow API sync is a v2 option. |
| Deployment | Tracker only in v1 (no CI/CD hook). |
| Retraining | **Anyone (incl. viewers) can raise a Retraining Request** with reasons & evidence. Admins triage. **Only Super Admins approve** a retraining cycle. Approvals/starts/completions notify managers by email ("what we're doing and why"). |
| Effort | Estimated vs. actual tracked in **person-days**, per stage (data collection, annotation, training, evaluation, deployment) so timelines can be analysed. |
| Roles | **Super Admin** (2), **Admin** (3, everything except approving retraining & managing users), **Manager** (invited by name; viewer rights + receives retraining notifications), **Viewer** (read all + raise requests + comment on requests). |
| Login | **Email one-time code, `@fieldassist.com` only.** No Microsoft app registration needed. Any `@fieldassist.com` address can sign in and becomes a Viewer automatically; Admin / Manager / Super Admin are granted by a Super Admin to specific emails. No passwords stored. |
| Outlets | **Not in v1.** Per-outlet image counts will come from your own DB later; the schema leaves room for an `outlets` table without breaking anything. |
| Version labels | `v1`, `v2`, `v2.1` (unique per model). |
| Reports | On-demand CSV/Excel export everywhere + **monthly progress digest emailed to all registered users**. |

## 2. Application architecture

```
Browser ──HTTPS──> Next.js app (UI + server actions / route handlers)
                      │  authz check in one service layer (every write)
                      │  SET LOCAL app.user_id / app.user_role per transaction
                      ▼
                  PostgreSQL  ── Row-Level Security policies (2nd line of defence)
                      │         ── audit triggers (append-only audit_log)
                      ▼
                  Worker (same codebase, separate process)
                      ├─ monthly digest (cron, 1st of month 09:00 IST)
                      └─ notification emails (Microsoft Graph sendMail or SMTP)
```

**Stack** (team-maintainable, mainstream):

- **Next.js 16 (App Router) + TypeScript**: one deployable unit for UI and server actions.
- **PostgreSQL 16+** with plain SQL (`src/server/schema.ts`, applied idempotently at start-up). Locally the same schema runs in **PGlite** (Postgres compiled to WebAssembly, stored in `web/.data/pglite`), so no Docker or database install is needed. Production sets `DATABASE_URL`.
- **Auth**: email one-time code (built in, about 200 lines in `src/server/auth.ts`; code instead of link), domain allow-list `@fieldassist.com`. Microsoft Entra SSO can be added later as a config switch if IT ever registers the app.
- **Email sending**: one SMTP / Microsoft 365 mailbox, shared by login codes, notifications and the monthly digest.
- **UI**: Tailwind CSS, custom components, **Recharts** for charts.
- **Exports**: CSV + XLSX (`exceljs`) built from the same data the views use.
- **Local dev**: `npm run dev` only. Without SMTP settings, emails are printed to the server console.
- **Suggested hosting** (since you already use Microsoft auth + blob): Azure App Service / Container Apps + Azure Database for PostgreSQL. Not required for the build; decide later.

### Security ("everything closed")

- **Domain check is not enough on its own**: anyone can *type* an `@fieldassist.com` address. So sign-in sends a **6-digit code to that inbox**, which proves the person owns it. Code: hashed at rest, 10-min expiry, single use, 5 wrong tries then invalidated, rate-limited per email and per IP. A code (not a magic link) is used because Outlook/Defender link scanners can consume links.
- Non-`@fieldassist.com` emails are refused before any email is sent (same response either way, so the form doesn't reveal who exists).
- First sign-in creates a Viewer record (needed for audit trail names and the monthly digest list). Elevated roles exist only where a Super Admin set them. The 2 Super Admins are seeded from config (`SUPER_ADMIN_EMAILS`), not from the UI.
- Deactivated users are refused even with a valid code.
- Sessions: stored server-side per session, HTTP-only, Secure, SameSite=Lax cookie, 12 h idle / 7 day absolute expiry, revoked immediately when a role changes or a user is deactivated; CSRF protection on mutations.
- **Permissions enforced three times**: UI hides controls → service layer `authorize(user, action, resource)` on every mutation → Postgres RLS + table grants (app's DB role cannot bypass; viewer sessions can only INSERT into `retraining_requests` / `comments`).
- Audit log is append-only (no UPDATE/DELETE grant to the app role).
- Nothing is ever deleted: records are archived. The app database role has no DELETE grant on any table.
- Security headers (CSP, HSTS in production, frame-ancestors none).
- How a write works: the server action checks the session, then `can(user, action)`, validates input with zod, and runs the change in one transaction as role `cvops_app` with the user id and role set. Row-level security and guard triggers decide again; an update that RLS filters out counts as refused. Audit rows are written by a trigger, not by app code.
- `npm run test:security` runs 51 checks against a throwaway database (roles, RLS bypass attempts, audit, sign-in).

## 3. Roles & permissions

| Action | Super Admin | Admin | Manager | Viewer |
|---|:-:|:-:|:-:|:-:|
| Sign in | assigned | assigned | assigned | any `@fieldassist.com` |
| View everything, filter, export | ✅ | ✅ | ✅ | ✅ |
| Raise retraining request, comment, attach evidence links | ✅ | ✅ | ✅ | ✅ |
| Receive retraining approved / started / completed emails | ✅ | ✅ | ✅ | only for own requests |
| Receive monthly digest | ✅ | ✅ | ✅ | ✅ |
| Triage request (accept / reject / merge into cycle) | ✅ | ✅ | ❌ | ❌ |
| **Approve retraining cycle** | ✅ | ❌ | ❌ | ❌ |
| Create/edit companies, models, versions, datasets, image batches, evaluations, deployments | ✅ | ✅ | ❌ | ❌ |
| Archive records | ✅ | ✅ | ❌ | ❌ |
| Hard delete | ✅ | ❌ | ❌ | ❌ |
| Manage users & roles, notification settings | ✅ | ❌ | ❌ | ❌ |

## 4. Data model

```mermaid
erDiagram
  COMPANY ||--o{ MODEL : has
  COMPANY ||--o{ SKU : owns
  MODEL ||--o{ MODEL_VERSION : versions
  MODEL_VERSION ||--o{ MODEL_CLASS : "classes from data.yaml"
  MODEL_CLASS }o--|| SKU : maps
  MODEL_VERSION ||--o| TRAINING_RUN : "trained by"
  MODEL_VERSION }o--|| DATASET_VERSION : "trained on"
  DATASET ||--o{ DATASET_VERSION : versions
  DATASET_VERSION ||--o{ IMAGE_BATCH : includes
  MODEL_VERSION ||--o{ EVALUATION : evaluated
  EVALUATION ||--o{ EVAL_SKU_METRIC : "per SKU"
  MODEL_VERSION ||--o{ DEPLOYMENT : deployed
  DEPLOYMENT ||--o{ CHECKLIST_ITEM : checklist
  MODEL ||--o{ RETRAINING_REQUEST : "raised against"
  RETRAINING_REQUEST }o--o| RETRAINING_CYCLE : "resolved by"
  RETRAINING_CYCLE ||--o{ IMAGE_BATCH : collects
  RETRAINING_CYCLE ||--o| MODEL_VERSION : produces
  MODEL ||--o{ ACTIVITY : timeline
```

### Core tables (key columns)

- **users**: email (unique, `@fieldassist.com` enforced by CHECK constraint), name, role `super_admin|admin|manager|viewer`, is_active, created_via `self|invited|seed`, last_login_at.
- **login_codes**: email, code_hash, expires_at, attempts, used_at. **sessions**: user_id, token_hash, created_at, last_seen_at, expires_at, revoked_at, ip, user_agent.
- **companies**: company_code (your `companyid`, unique), name, status, onboarded_at, primary_owner_id.
- **models**: company_id, type `sku|competition|object|asset|rack|other`, name, framework (YOLOv8/YOLO11/…), purpose, status `development|testing|live|retired`, primary_owner_id, current_live_version_id (derived/denormalised, recomputed on deploy). *Partial unique index: one non-retired `sku` model per company.*
- **model_versions**: model_id, version_label (unique per model), parent_version_id, retraining_cycle_id (null for initial), dataset_version_id, status `training|evaluated|approved|deployed|superseded|rolled_back|rejected`, weights_blob_path, weights_sha256, data_yaml (raw text, stored), class_count, notes. **Immutable once deployed** (only status/notes change).
- **model_classes**: model_version_id, class_index, raw_name, sku_id. Auto-created from `data.yaml`; the app computes a **class diff vs. parent version** (added / removed / renamed SKUs).
- **skus**: company_id, class_name (raw YOLO name, unique per company), display_name, category, coverage_status `planned|data_collection|annotation|training|testing|deployed|live|on_hold`, first_version_id, packaging_note.
- **training_runs**: model_version_id, started_at, finished_at, base_weights, epochs, imgsz, batch, hardware, gpu_hours, experiment_ref (link), config (JSON), trained_by.
- **datasets / dataset_versions**: dataset per model; version has roboflow_project_url, roboflow_version, train/val/test image counts, total_annotated, class_count, created_at.
- **image_batches**: company_id, model_id, retraining_cycle_id?, dataset_version_id?, purpose `initial|accuracy|orientation|lighting|new_sku|packaging|false_positive|false_negative|general`, collected_from/to dates, images_collected, images_annotated, images_rejected, annotation_status, annotation_owner_id, source_link. *Training/annotated/eval/production image counts are separate columns or tables, never one number.*
- **evaluations**: model_version_id, evaluated_at, eval_set_ref, eval_set_label, eval_image_count, **same_set_as_parent** (bool, drives like-for-like flag), map50, map50_95, precision, recall, f1, custom_accuracy, custom_accuracy_definition, report_link, evaluated_by. **eval_sku_metrics**: evaluation_id, sku_id, precision, recall, map50, instances.
- **deployments**: model_version_id, environment, blob_path, deployed_at, deployed_by, validation_owner_id, status `planned|in_progress|validated|live|rolled_back|failed`, rollback_target_version_id, rolled_back_at, rollback_reason, notes. **deployment_checklist_items**: 8 fixed keys from your spec, done/done_by/done_at.
- **retraining_requests**: model_id, raised_by, raised_at, reasons (enum array, 14 categories), description, where_observed, affected_sku_ids, affected_outlets (text/ids), is_recurring, business_impact, priority, status `open|accepted|rejected|merged`, triaged_by, triage_note, retraining_cycle_id.
- **retraining_cycles**: model_id, from_version_id, to_version_id, reasons (union of linked requests + own), status `proposed|approved|data_collection|annotation|training|evaluation|deployment|completed|cancelled`, approved_by/at (super admin only), assigned_engineer_id, images_required, expected_completion, actual_completion, issue_resolved (yes/partial/no), outcome_notes. **cycle_effort**: cycle_id, stage, estimated_days, actual_days.
- **attachments**: entity_type, entity_id, kind `link|file`, url, label (evidence, accuracy reports, artifacts).
- **comments**: entity_type, entity_id, author_id, body.
- **activity**: model_id, company_id, type (≈20 lifecycle event types), from_version, to_version, actor_id, summary, reason, metrics (JSON), occurred_at. Written automatically by the service layer for every lifecycle write (+ manual "note" events). Powers every timeline.
- **audit_log**: table, row_id, action, before, after, actor_id, at. Written by DB triggers; append-only.
- **notification_settings / report_runs**: digest recipients, send history.

## 5. Navigation

1. **Overview**: KPIs, attention list, trends (period selector: month / quarter, MoM & QoQ deltas).
2. **Companies**: per-company page: its models, SKUs, open requests.
3. **Model Registry**: list → **model detail** (tabs: Summary · Versions · Timeline · Retraining · Performance · Deployments · Data · SKUs).
4. **Lifecycle History**: global activity feed, filterable.
5. **Retraining**: *Requests* (inbox, anyone can raise) and *Cycles* (board + table).
6. **Performance & Impact**: version-over-version metrics, like-for-like flags, per-SKU metrics.
7. **Deployments & Versions**: version tracker, blob paths, checklist, rollbacks.
8. **Datasets & Images**: batches, collection/annotation trends.
9. **SKU Coverage**
10. **Reports**: monthly digest preview/history + exports.
11. **Users & Settings** (Super Admin).

*(Outlet Coverage deferred to when your outlet DB is connected.)*

## 6. Main workflows

**A. New company / initial model.** Create company → create SKU model → register v1 (paste/upload `data.yaml` → classes & SKUs auto-created) → log image batch(es) + dataset version (Roboflow link) → training run → evaluation → deployment (blob path, SHA, checklist) → model goes Live. Each step writes a timeline entry.

**B. Retraining.** Viewer/admin raises request (reasons, evidence) → admin triages (accept / reject / merge into an existing cycle) → admin proposes cycle with estimates → **Super Admin approves** → email to Managers + Super Admins + requester → image batches logged against the cycle → new version registered (class diff shown) → evaluation (delta vs. parent, like-for-like flag) → deployment → "issue resolved?" recorded → requester + managers notified.

**C. Rollback.** On a deployment, "Roll back" selects the target version, records the reason, and marks the deployment `rolled_back`; history is kept.

**D. Monthly digest.** Worker builds the previous month's summary from stored data (new versions, cycles started/completed with reasons, accuracy deltas, images collected/annotated, deployments, new SKUs/companies, effort spent, open requests, attention items) → emails all active users; archived under Reports.

### "Needs attention" rules (configurable defaults)
- Live version not evaluated in **60 days**.
- mAP50 dropped **> 3 pts** vs. parent on a like-for-like test set.
- Retraining request open > **14 days** without triage.
- Approved cycle past expected completion.
- Deployment checklist incomplete > **7 days** after deploy.

## 7. Delivery plan

- **Phase 3 (UI):** the full UI against a realistic **SAMPLE** dataset (clearly badged, removable), all views/filters/timelines/detail pages working.
- **Phase 4 (Backend):** Postgres schema + migrations, email-code auth + roles, RLS, CRUD, audit, activity, exports, digest worker.
- **Phase 5 (Validation):** permission tests per role (incl. direct API/DB attempts), history preservation tests, KPI-vs-SQL reconciliation tests, export tests.

> Practical note: sign-in codes need **one mailbox that can send email** (an SMTP account or a Microsoft 365 mailbox). Locally, all email goes to Mailpit (a test inbox), so nothing is needed until deployment.
