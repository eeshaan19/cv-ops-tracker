// Emails sent after a change is saved. Managers hear what the team is doing and why.
//
//   Retraining proposed  → Super Admins (to approve) and Managers
//   Approved / declined  → Managers, Super Admins, whoever proposed it, and requesters
//   Request raised       → Admins and Super Admins (to review)
//   Request rejected     → whoever raised it, with the reason
//   User invited         → the invited person, with their role and a sign-in link

import "server-only";
import { CYCLE_STATUS_LABEL, PRIORITY_LABEL, REASON_LABEL, ROLE_LABEL } from "@/lib/constants";
import { fmtDate } from "@/lib/dates";
import type { DB, Role } from "@/lib/types";
import { withSystem } from "./db";
import type { Notice } from "./domain";
import { appUrl, esc, layoutHtml, sendMail } from "./mail";
import { isSampleMode } from "./seed";
import { loadSnapshot } from "./tables";

const emailsOf = (db: DB, roles: Role[]) => db.users.filter((u) => u.isActive && roles.includes(u.role)).map((u) => u.email);
const emailOf = (db: DB, id: string | null) => {
  const u = db.users.find((x) => x.id === id);
  return u && u.isActive ? [u.email] : [];
};
const nameOf = (db: DB, id: string | null) => db.users.find((x) => x.id === id)?.name ?? "—";

function row(label: string, value: string) {
  return `<tr><td style="padding:4px 12px 4px 0;color:#71717a;vertical-align:top;white-space:nowrap">${esc(label)}</td><td style="padding:4px 0">${value}</td></tr>`;
}
const button = (href: string, label: string) =>
  `<p style="margin-top:20px"><a href="${esc(href)}" style="background:#18181b;color:#fff;text-decoration:none;padding:8px 14px;border-radius:6px;font-size:13px">${esc(label)}</a></p>`;

export async function sendNotices(notices: Notice[]) {
  const { db, sample } = await withSystem(async (q) => ({ db: await loadSnapshot(q, { withAudit: false }), sample: await isSampleMode(q) }));
  for (const n of notices) {
    const mail = compose(db, n);
    if (mail) await sendMail(mail, { sampleMode: sample });
  }
}

function compose(db: DB, n: Notice) {
  if (n.kind === "user_invited") {
    const u = db.users.find((x) => x.id === n.userId);
    if (!u || !u.isActive) return null;
    const link = appUrl(`/login?email=${encodeURIComponent(u.email)}`);
    const by = nameOf(db, n.invitedBy);
    const subject = `You have been given access to CV Ops Tracker`;
    return {
      to: [u.email],
      subject,
      html: layoutHtml(
        esc(subject),
        `<p>${esc(by)} gave you <b>${esc(ROLE_LABEL[u.role])}</b> access to CV Ops Tracker, where the team tracks computer vision models, retraining and deployments.</p>
         <p>Sign in with this email address (${esc(u.email)}). We send you a one-time code; there is no password.</p>
         ${button(link, "Sign in")}`,
      ),
      text: `${by} gave you ${ROLE_LABEL[u.role]} access to CV Ops Tracker.\nSign in with ${u.email}; we send you a one-time code, there is no password.\n\n${link}`,
    };
  }
  if (n.kind === "cycle_proposed" || n.kind === "cycle_decided") {
    const c = db.cycles.find((x) => x.id === n.cycleId);
    if (!c) return null;
    const m = db.models.find((x) => x.id === c.modelId);
    const co = db.companies.find((x) => x.id === m?.companyId);
    const from = db.versions.find((v) => v.id === c.fromVersionId);
    const reqs = db.requests.filter((r) => r.cycleId === c.id);
    const est = c.effort.reduce((a, e) => a + e.estimatedDays, 0);
    const reasons = c.reasons.map((r) => REASON_LABEL[r]).join(", ");
    const link = appUrl(`/retraining/cycles/${c.id}`);
    const decided = n.kind === "cycle_decided";
    const verdict = c.status === "approved" ? "approved" : "declined";
    const subject = decided
      ? `Retraining ${verdict}: ${c.code} ${m?.name ?? ""}`
      : `Retraining proposed: ${c.code} ${m?.name ?? ""}: ${c.summary}`;
    const to = decided
      ? [...emailsOf(db, ["manager", "super_admin"]), ...emailOf(db, c.proposedBy), ...reqs.flatMap((r) => emailOf(db, r.raisedBy))]
      : emailsOf(db, ["manager", "super_admin"]);
    const lead = decided
      ? c.status === "approved"
        ? `${esc(nameOf(db, c.approvedBy))} approved this retraining. Work can start.`
        : `A Super Admin declined this retraining.${c.outcomeNotes ? ` Reason: ${esc(c.outcomeNotes)}` : ""}`
      :`${esc(nameOf(db, c.proposedBy))} proposed retraining this model. A Super Admin needs to approve it before work starts.`;
    const html = layoutHtml(
      esc(subject),
      `<p>${lead}</p>
       <table style="font-size:13px;border-collapse:collapse;margin-top:8px">
         ${row("Model", esc(`${co?.name ?? ""} · ${m?.name ?? ""}`))}
         ${row("What", esc(c.summary))}
         ${row("Why", esc(reasons))}
         ${row("Current version", esc(from?.label ?? "—"))}
         ${row("Priority", esc(PRIORITY_LABEL[c.priority]))}
         ${row("Engineer", esc(nameOf(db, c.assignedEngineerId)))}
         ${row("Images needed", esc(c.imagesRequired.toLocaleString("en-IN")))}
         ${row("Estimated effort", esc(`${est} days · expected by ${fmtDate(c.expectedCompletion)}`))}
         ${row("Status", esc(CYCLE_STATUS_LABEL[c.status]))}
         ${reqs.length ? row("Requests", reqs.map((r) => `${esc(r.code)}: ${esc(r.title)} <span style="color:#71717a">(${esc(nameOf(db, r.raisedBy))})</span>`).join("<br>")) : ""}
       </table>
       ${button(link, "Open in CV Ops Tracker")}`,
    );
    const text = [
      decided ? `${c.code} was ${verdict}.` : `${nameOf(db, c.proposedBy)} proposed retraining. A Super Admin needs to approve it.`,
      `Model: ${co?.name ?? ""} · ${m?.name ?? ""}`,
      `What: ${c.summary}`,
      `Why: ${reasons}`,
      `Current version: ${from?.label ?? "—"}`,
      `Priority: ${PRIORITY_LABEL[c.priority]} · Engineer: ${nameOf(db, c.assignedEngineerId)}`,
      `Estimated effort: ${est} days, expected by ${fmtDate(c.expectedCompletion)}`,
      ...reqs.map((r) => `Request ${r.code}: ${r.title}`),
      c.status === "cancelled" && c.outcomeNotes ? `Reason: ${c.outcomeNotes}` : "",
      "",
      link,
    ].filter((l) => l !== "").join("\n");
    return { to, subject, html, text };
  }

  const r = db.requests.find((x) => x.id === n.requestId);
  if (!r) return null;
  const m = db.models.find((x) => x.id === r.modelId);
  const link = appUrl(`/retraining/requests/${r.id}`);
  const reasons = r.reasons.map((x) => REASON_LABEL[x]).join(", ");
  if (n.kind === "request_raised") {
    const subject = `New retraining request ${r.code}: ${r.title}`;
    return {
      to: emailsOf(db, ["admin", "super_admin"]).filter((e) => !emailOf(db, r.raisedBy).includes(e)),
      subject,
      html: layoutHtml(
        esc(subject),
        `<p>${esc(nameOf(db, r.raisedBy))} asked for <b>${esc(m?.name ?? "")}</b> to be retrained.</p>
         <table style="font-size:13px;border-collapse:collapse">${row("Why", esc(reasons))}${row("Priority", esc(PRIORITY_LABEL[r.priority]))}${row("Details", esc(r.description || "—"))}${row("Impact", esc(r.businessImpact || "—"))}</table>
         ${button(link, "Review the request")}`,
      ),
      text: `${nameOf(db, r.raisedBy)} asked for ${m?.name ?? ""} to be retrained.\nWhy: ${reasons}\nPriority: ${PRIORITY_LABEL[r.priority]}\n${r.description}\n\n${link}`,
    };
  }
  const subject = `Your retraining request ${r.code} was not accepted`;
  return {
    to: emailOf(db, r.raisedBy),
    subject,
    html: layoutHtml(
      esc(subject),
      `<p>${esc(nameOf(db, r.triagedBy))} reviewed <b>${esc(r.title)}</b> (${esc(m?.name ?? "")}).</p><p><b>Reason:</b> ${esc(r.triageNote)}</p>${button(link, "Open the request")}`,
    ),
    text: `${nameOf(db, r.triagedBy)} reviewed "${r.title}" (${m?.name ?? ""}).\nReason: ${r.triageNote}\n\n${link}`,
  };
}
