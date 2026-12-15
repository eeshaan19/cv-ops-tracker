"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Mail } from "lucide-react";
import { useStore } from "@/lib/store";
import { buildDigest } from "@/lib/digest";
import { cycleEffort, cycleImages } from "@/lib/derive";
import { exportXlsx, type Row } from "@/lib/export";
import { Button, Card, Kpi, Mono, num, PageHeader, Select, useToast } from "@/components/ui";
import { can } from "@/lib/permissions";
import { sendDigestNowAction } from "../actions";
import { CycleStatusBadge, DeltaText, DeploymentStatusBadge } from "@/components/status";
import { fmtDate, fmtMonth, lastMonths } from "@/lib/dates";
import { CYCLE_STATUS_LABEL, MODEL_TYPE_LABEL, PURPOSE_LABEL, REASON_LABEL } from "@/lib/constants";

function withoutId<T extends { id: string }>(x: T): Omit<T, "id"> {
  const { id, ...rest } = x;
  void id;
  return rest;
}

// Monthly digest email: turned off for this version.
const DIGEST_EMAIL = false;

export default function ReportsPage() {
  const { ix, db, me, sample } = useStore();
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const months = lastMonths(12).reverse();
  const [month, setMonth] = useState(months[1]); // last full month
  const d = useMemo(() => buildDigest(ix, month), [ix, month]);
  const t = d.totals;

  const exportAll = () => {
    const sheets: { name: string; rows: Row[] }[] = [
      { name: "Models", rows: ix.models.map((m) => { const lv = ix.liveVersion(m.id); const ev = lv ? ix.versionEval(lv.id) : undefined; return { company: ix.company.get(m.companyId)?.name, company_id: ix.company.get(m.companyId)?.code, model: m.name, type: MODEL_TYPE_LABEL[m.type], framework: m.framework, status: m.status, owner: ix.userName(m.ownerId), live_version: lv?.label, map50: ev?.map50, last_evaluated: ix.lastEvalDate(m.id), retrainings: ix.modelCycles(m.id).filter((c) => c.status === "completed").length }; }) },
      { name: "Versions", rows: db.versions.map((v) => ({ model: ix.modelLabel(ix.model.get(v.modelId)), version: v.label, parent: v.parentId ? ix.version.get(v.parentId)?.label : "", status: v.status, classes: v.classNames.length, cycle: v.cycleId ? ix.cycle.get(v.cycleId)?.code : "", blob_path: v.weightsBlobPath, sha256: v.weightsSha256, created: v.createdAt, created_by: ix.userName(v.createdBy) })) },
      { name: "Evaluations", rows: db.evaluations.map((e) => { const v = ix.version.get(e.versionId)!; const c = ix.compareToParent(v); return { model: ix.modelLabel(ix.model.get(v.modelId)), version: v.label, date: e.evaluatedAt, test_set: e.evalSetLabel, test_images: e.evalImages, same_set_as_previous: e.sameSetAsParent, map50: e.map50, map50_95: e.map5095, precision: e.precision, recall: e.recall, f1: e.f1, accuracy_report: e.customAccuracy, accuracy_definition: e.customAccuracyDef, change_vs_previous: c?.delta ?? "", report: e.reportLink }; }) },
      { name: "Retraining cycles", rows: db.cycles.map((c) => { const to = c.toVersionId ? ix.version.get(c.toVersionId) : undefined; const cp = to ? ix.compareToParent(to) : null; const ef = cycleEffort(c); return { cycle: c.code, model: ix.modelLabel(ix.model.get(c.modelId)), summary: c.summary, reasons: c.reasons.map((r) => REASON_LABEL[r]).join("; "), status: CYCLE_STATUS_LABEL[c.status], priority: c.priority, from_version: ix.version.get(c.fromVersionId)?.label, to_version: to?.label ?? "", map50_change: cp?.delta ?? "", like_for_like: cp?.likeForLike ?? "", images_required: c.imagesRequired, images_collected: cycleImages(ix, c.id).collected, est_days: ef.est, actual_days: ef.act, engineer: ix.userName(c.assignedEngineerId), approved_by: ix.userName(c.approvedBy), proposed: c.proposedAt, approved: c.approvedAt ?? "", completed: c.actualCompletion ?? "", resolved: c.issueResolved ?? "" }; }) },
      { name: "Requests", rows: db.requests.map((r) => ({ request: r.code, model: ix.modelLabel(ix.model.get(r.modelId)), title: r.title, reasons: r.reasons.map((x) => REASON_LABEL[x]).join("; "), priority: r.priority, status: r.status, raised_by: ix.userName(r.raisedBy), raised: r.raisedAt, recurring: r.isRecurring, where: r.whereObserved, impact: r.businessImpact, cycle: r.cycleId ? ix.cycle.get(r.cycleId)?.code : "", triage_note: r.triageNote })) },
      { name: "Deployments", rows: db.deployments.map((x) => { const v = ix.version.get(x.versionId)!; return { model: ix.modelLabel(ix.model.get(v.modelId)), version: v.label, environment: x.environment, deployed: x.deployedAt, status: x.status, deployed_by: ix.userName(x.deployedBy), validation_owner: ix.userName(x.validationOwnerId), checklist_done: Object.values(x.checklist).filter((c) => c.done).length, replaced: x.rollbackTargetVersionId ? ix.version.get(x.rollbackTargetVersionId)?.label : "", rolled_back: x.rolledBackAt ?? "", rollback_reason: x.rollbackReason, blob: x.blobPath }; }) },
      { name: "Image batches", rows: db.imageBatches.map((b) => ({ model: ix.modelLabel(ix.model.get(b.modelId)), purpose: PURPOSE_LABEL[b.purpose], cycle: b.cycleId ? ix.cycle.get(b.cycleId)?.code : "", from: b.collectedFrom, to: b.collectedTo, collected: b.collected, annotated: b.annotated, rejected: b.rejected, annotation_status: b.annotationStatus, owner: ix.userName(b.ownerId), source: b.sourceLink })) },
      { name: "SKUs", rows: db.skus.map((s) => ({ company: ix.company.get(s.companyId)?.name, class_name: s.className, display_name: s.displayName, category: s.category, coverage: s.coverageStatus, first_version: s.firstVersionId ? ix.version.get(s.firstVersionId)?.label : "" })) },
    ];
    exportXlsx(sheets, `cv-ops-full-export`);
  };

  const exportDigest = () =>
    exportXlsx(
      [
        { name: "Summary", rows: Object.entries(t).map(([k, v]) => ({ metric: k, value: v })) },
        { name: "Completed retraining", rows: d.completed.map(withoutId) },
        { name: "In progress", rows: d.inProgress.map(withoutId) },
        { name: "Deployments", rows: d.deployments.map(withoutId) },
      ],
      `cv-monthly-digest-${month}`,
    );

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Monthly progress digest (emailed to every registered user on the 1st of each month) and full data exports."
        actions={
          <>
            <Button onClick={exportAll}><Download size={14} /> Full export (Excel)</Button>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select className="w-40" value={month} onChange={setMonth} options={months.map((m) => ({ value: m, label: fmtMonth(m).replace(" ", " 20") }))} />
        <Button onClick={exportDigest}><Download size={14} /> Download this digest</Button>
        {DIGEST_EMAIL && can(me, "digest.send") && (
          <Button
            disabled={sending}
            onClick={async () => {
              if (!confirm(`Email the ${fmtMonth(month).replace(" ", " 20")} digest to ${d.recipients.length} users now?`)) return;
              setSending(true);
              const r = await sendDigestNowAction(month);
              setSending(false);
              toast(r.ok ? `Digest sent to ${r.sent} users${sample ? " (printed to the server console in sample mode)" : ""}` : r.error, r.ok ? undefined : "bad");
            }}
          >
            <Mail size={14} /> {sending ? "Sending…" : `Send now to ${d.recipients.length} users`}
          </Button>
        )}
        <span className="text-[12px] text-ink-3">Monthly email delivery comes in the next version. Use the exports to share it for now.</span>
      </div>

      <div className="rounded-xl border border-line bg-surface p-6">
        <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-ink-3">CV Ops monthly digest</div>
        <h2 className="text-[22px] font-semibold">{fmtMonth(month).replace(" ", " 20")}: what the CV team did and why</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          <Kpi label="Retraining completed" value={t.cyclesCompleted} sub={`${t.cyclesStarted} started · ${t.cyclesInProgress} open`} />
          <Kpi label="Deployments" value={t.deployments} sub={t.rollbacks ? `${t.rollbacks} rolled back` : "no rollbacks"} tone={t.rollbacks ? "warn" : undefined} />
          <Kpi label="Images collected" value={num(t.imagesCollected)} sub={`${num(t.imagesAnnotated)} annotated`} />
          <Kpi label="New SKUs" value={t.newSkus} />
          <Kpi label="Requests" value={t.requestsRaised} sub={`raised · ${t.requestsClosed} reviewed`} />
          <Kpi label="Effort on completed cycles" value={`${t.effortDays} d`} sub="actual person-days" />
        </div>

        <h3 className="mt-6 text-[14px] font-semibold">Retraining completed</h3>
        {d.completed.length === 0 ? (
          <p className="mt-1 text-[13px] text-ink-3">No retraining completed this month.</p>
        ) : (
          <table className="mt-2 w-full text-[13px]">
            <thead><tr className="border-b border-line text-left text-[12px] text-ink-2"><th className="py-1.5 font-medium">Model</th><th className="py-1.5 font-medium">Why</th><th className="py-1.5 font-medium">Versions</th><th className="py-1.5 text-right font-medium">Images</th><th className="py-1.5 text-right font-medium">mAP50</th><th className="py-1.5 text-right font-medium">Days</th><th className="py-1.5 pl-3 font-medium">Resolved</th></tr></thead>
            <tbody>
              {d.completed.map((c) => (
                <tr key={c.id} className="border-b border-line last:border-0 align-top">
                  <td className="py-2 pr-3">{c.model}<div><Link href={`/retraining/cycles/${c.id}`} className="font-mono text-[11px] text-ink-3 hover:underline">{c.code}</Link></div></td>
                  <td className="py-2 pr-3">{c.why}<div className="text-[11px] text-ink-3">{c.reasons}</div></td>
                  <td className="py-2 font-mono text-[12px]">{c.versions}</td>
                  <td className="tnum py-2 text-right">{num(c.images)}</td>
                  <td className="py-2 text-right">{c.delta !== null ? <DeltaText d={c.delta} likeForLike={c.likeForLike} /> : "—"}</td>
                  <td className="tnum py-2 text-right">{c.effortDays}</td>
                  <td className="py-2 pl-3">{c.resolved ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <h3 className="mt-6 text-[14px] font-semibold">Deployments</h3>
        {d.deployments.length === 0 ? (
          <p className="mt-1 text-[13px] text-ink-3">No deployments this month.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-[13px]">
            {d.deployments.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2">{fmtDate(x.date)} · {x.model} <Mono>{x.version}</Mono> <DeploymentStatusBadge s={x.status} /></li>
            ))}
          </ul>
        )}
        {d.rollbacks.length > 0 && (
          <>
            <h3 className="mt-6 text-[14px] font-semibold">Rollbacks</h3>
            <ul className="mt-2 space-y-1 text-[13px]">{d.rollbacks.map((x) => <li key={x.id}>{x.model} <Mono>{x.version}</Mono>: {x.reason}</li>)}</ul>
          </>
        )}

        <h3 className="mt-6 text-[14px] font-semibold">Still in progress at month end</h3>
        {d.inProgress.length === 0 ? (
          <p className="mt-1 text-[13px] text-ink-3">Nothing in progress.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-[13px]">
            {d.inProgress.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2"><Mono>{c.code}</Mono> {c.model}: {c.why} <CycleStatusBadge s={c.status} /> <span className="text-ink-3">due {fmtDate(c.due)}</span></li>
            ))}
          </ul>
        )}
        <p className="mt-6 border-t border-line pt-3 text-[12px] text-ink-3">
          {d.attention} items currently need attention. Open the dashboard for details. Sent to {d.recipients.length} registered users.
        </p>
      </div>

      <Card title="Quick answers" subtitle="Common management questions, calculated live" className="mt-3">
        <ManagerAnswers />
      </Card>
    </div>
  );
}

function ManagerAnswers() {
  const { ix, db } = useStore();
  const completed = db.cycles.filter((c) => c.status === "completed");
  const improved = completed.filter((c) => { const v = c.toVersionId ? ix.version.get(c.toVersionId) : undefined; const cp = v ? ix.compareToParent(v) : null; return cp && cp.delta > 0; }).length;
  const topReason = Object.entries(completed.flatMap((c) => c.reasons).reduce<Record<string, number>>((a, r) => ({ ...a, [r]: (a[r] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])[0];
  const totalEffort = completed.reduce((a, c) => a + cycleEffort(c).act, 0);
  const imgs = completed.map((c) => cycleImages(ix, c.id).collected);
  const items: [string, React.ReactNode][] = [
    ["How many retraining cycles have been completed?", `${completed.length} across ${new Set(completed.map((c) => c.modelId)).size} models`],
    ["Most common reason", topReason ? `${REASON_LABEL[topReason[0] as keyof typeof REASON_LABEL]} (${topReason[1]} cycles)` : "—"],
    ["Did retraining improve accuracy?", `${improved} of ${completed.length} completed cycles raised mAP50`],
    ["Images collected per retraining", imgs.length ? `${num(Math.round(imgs.reduce((a, b) => a + b, 0) / imgs.length))} on average` : "—"],
    ["Total effort on completed retraining", `${totalEffort} person-days`],
    ["Models deployed and live", `${ix.models.filter((m) => ix.liveVersion(m.id)).length} of ${ix.models.length}`],
    ["Models not evaluated in 60+ days", `${ix.attention.filter((a) => a.kind === "Not evaluated recently").length}`],
  ];
  return (
    <dl className="divide-y divide-line">
      {items.map(([q, a]) => (
        <div key={q} className="flex flex-wrap justify-between gap-2 py-2 text-[13px]">
          <dt className="text-ink-2">{q}</dt>
          <dd className="font-medium">{a}</dd>
        </div>
      ))}
    </dl>
  );
}
