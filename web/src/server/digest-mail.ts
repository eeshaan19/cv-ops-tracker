// Monthly progress digest by email, to every active user.
// Sent automatically by the scheduler (scheduler.ts) for the previous month, once per
// month, from 09:00 IST on the 1st. A Super Admin can also send any month from Reports.

import "server-only";
import { buildDigest } from "@/lib/digest";
import { makeIndex } from "@/lib/derive";
import { fmtDate } from "@/lib/dates";
import { CYCLE_STATUS_LABEL } from "@/lib/constants";
import { withSystem } from "./db";
import { appUrl, esc, layoutHtml, sendMail } from "./mail";
import { isSampleMode } from "./seed";
import { loadSnapshot } from "./tables";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const pts = (d: number) => `${d > 0 ? "+" : ""}${(d * 100).toFixed(1)} pts`;

export async function sendMonthlyDigest(month: string, opts: { actorId: string | null; force: boolean }): Promise<number> {
  const key = `digest_sent:${month}`;
  const { db, sample, already } = await withSystem(async (q) => ({
    db: await loadSnapshot(q, { withAudit: false }),
    sample: await isSampleMode(q),
    already: (await q("select 1 from app_settings where key = $1", [key])).rows.length > 0,
  }));
  if (already && !opts.force) return 0;

  const ix = makeIndex(db);
  const d = buildDigest(ix, month);
  const t = d.totals;
  const title = `${monthName(month)}: what the CV team did and why`;
  const stat = (label: string, value: string | number, sub = "") =>
    `<td style="padding:8px 12px 8px 0;vertical-align:top"><div style="font-size:11px;color:#71717a">${esc(label)}</div><div style="font-size:20px;font-weight:600">${esc(value)}</div><div style="font-size:11px;color:#71717a">${esc(sub)}</div></td>`;

  const completedHtml = d.completed.length
    ? `<ul style="padding-left:18px;font-size:13px">${d.completed
        .map(
          (c) =>
            `<li style="margin-bottom:8px"><b>${esc(c.model)}</b> ${esc(c.versions)}: ${esc(c.why)}<br><span style="color:#71717a">${esc(c.reasons)} · ${esc(
              c.images.toLocaleString("en-IN"),
            )} images · ${esc(c.effortDays)} days${c.delta !== null ? ` · mAP50 ${esc(pts(c.delta))}${c.likeForLike ? "" : " (different test set)"}` : ""}${
              c.resolved ? ` · resolved: ${esc(c.resolved)}` : ""
            }</span></li>`,
        )
        .join("")}</ul>`
    : `<p style="font-size:13px;color:#71717a">No retraining completed this month.</p>`;
  const deployHtml = d.deployments.length
    ? `<ul style="padding-left:18px;font-size:13px">${d.deployments.map((x) => `<li>${esc(fmtDate(x.date))}: ${esc(x.model)} ${esc(x.version)}</li>`).join("")}</ul>`
    : `<p style="font-size:13px;color:#71717a">No deployments this month.</p>`;
  const rollbackHtml = d.rollbacks.length
    ? `<h3 style="font-size:14px;margin:18px 0 4px">Rollbacks</h3><ul style="padding-left:18px;font-size:13px">${d.rollbacks.map((x) => `<li>${esc(x.model)} ${esc(x.version)}: ${esc(x.reason)}</li>`).join("")}</ul>`
    : "";
  const openHtml = d.inProgress.length
    ? `<ul style="padding-left:18px;font-size:13px">${d.inProgress.map((c) => `<li>${esc(c.code)} ${esc(c.model)}: ${esc(c.why)} <span style="color:#71717a">(${esc(CYCLE_STATUS_LABEL[c.status as keyof typeof CYCLE_STATUS_LABEL] ?? c.status)}, due ${esc(fmtDate(c.due))})</span></li>`).join("")}</ul>`
    : `<p style="font-size:13px;color:#71717a">Nothing in progress.</p>`;

  const html = layoutHtml(
    esc(title),
    `<table style="border-collapse:collapse"><tr>
       ${stat("Retraining completed", t.cyclesCompleted, `${t.cyclesStarted} started`)}
       ${stat("Deployments", t.deployments, t.rollbacks ? `${t.rollbacks} rolled back` : "no rollbacks")}
       ${stat("Images collected", t.imagesCollected.toLocaleString("en-IN"), `${t.imagesAnnotated.toLocaleString("en-IN")} annotated`)}
     </tr><tr>
       ${stat("New SKUs", t.newSkus)}
       ${stat("Requests", t.requestsRaised, `raised · ${t.requestsClosed} reviewed`)}
       ${stat("Effort", `${t.effortDays} d`, "on completed retraining")}
     </tr></table>
     <h3 style="font-size:14px;margin:18px 0 4px">Retraining completed</h3>${completedHtml}
     <h3 style="font-size:14px;margin:18px 0 4px">Deployments</h3>${deployHtml}
     ${rollbackHtml}
     <h3 style="font-size:14px;margin:18px 0 4px">Still in progress</h3>${openHtml}
     <p style="font-size:12px;color:#71717a;margin-top:18px">${esc(d.attention)} items currently need attention.</p>
     <p style="margin-top:16px"><a href="${esc(appUrl("/reports"))}" style="background:#18181b;color:#fff;text-decoration:none;padding:8px 14px;border-radius:6px;font-size:13px">Open the dashboard</a></p>`,
  );
  const text = [
    title,
    "",
    `Retraining completed: ${t.cyclesCompleted} (${t.cyclesStarted} started)`,
    `Deployments: ${t.deployments}${t.rollbacks ? ` (${t.rollbacks} rolled back)` : ""}`,
    `Images collected: ${t.imagesCollected} (${t.imagesAnnotated} annotated)`,
    `New SKUs: ${t.newSkus} · Requests raised: ${t.requestsRaised} · Effort: ${t.effortDays} days`,
    "",
    "Retraining completed:",
    ...(d.completed.length ? d.completed.map((c) => `- ${c.model} ${c.versions}: ${c.why} (${c.reasons})`) : ["- none"]),
    "",
    "Still in progress:",
    ...(d.inProgress.length ? d.inProgress.map((c) => `- ${c.code} ${c.model}: ${c.why}`) : ["- none"]),
    "",
    appUrl("/reports"),
  ].join("\n");

  const to = d.recipients.map((u) => u.email);
  await sendMail({ to, subject: `CV Ops monthly digest: ${monthName(month)}`, html, text }, { sampleMode: sample });
  await withSystem(async (q) => {
    await q(
      "insert into app_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value",
      [key, new Date().toISOString()],
    );
    await q("select audit_event($1, 'digest', 'digest', $2, $3)", [opts.actorId, month, `Sent ${monthName(month)} digest to ${to.length} users`]);
  });
  return to.length;
}
