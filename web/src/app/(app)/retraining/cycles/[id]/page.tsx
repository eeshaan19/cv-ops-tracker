"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Check, Database, ShieldCheck, Upload } from "lucide-react";
import { useActions, useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { cycleEffort, cycleImages } from "@/lib/derive";
import { Badge, Button, Card, Chip, cx, EmptyState, Input, KV, Mono, PageHeader, pct, num, Progress, ReadOnlyNote, Select, Textarea, useMutate } from "@/components/ui";
import { AnnotationBadge, CycleStatusBadge, DeltaText, PriorityBadge, RequestStatusBadge } from "@/components/status";
import { Comments } from "@/components/comments";
import { ImageBatchModal, RegisterVersionModal } from "@/components/forms";
import { CYCLE_FLOW, CYCLE_STATUS_LABEL, EFFORT_STAGE_LABEL, PURPOSE_LABEL, REASON_LABEL } from "@/lib/constants";
import { fmtDate } from "@/lib/dates";
import type { CycleStatus } from "@/lib/types";

export default function CyclePage() {
  const { id } = useParams<{ id: string }>();
  const { ix, db, me } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const [note, setNote] = useState("");
  const [modal, setModal] = useState<"batch" | "version" | null>(null);
  const c = db.cycles.find((x) => x.id === id);
  if (!c) return <EmptyState title="Cycle not found" />;
  const m = ix.model.get(c.modelId)!;
  const from = ix.version.get(c.fromVersionId);
  const to = c.toVersionId ? ix.version.get(c.toVersionId) : undefined;
  const cmp = to ? ix.compareToParent(to) : null;
  const img = cycleImages(ix, c.id);
  const eff = cycleEffort(c);
  const reqs = db.requests.filter((r) => r.cycleId === c.id);
  const writer = can(me, "record.write");
  const approver = can(me, "cycle.approve");
  const superAdmins = db.users.filter((u) => u.role === "super_admin" && u.isActive).map((u) => u.name).join(" or ");
  const stepIdx = CYCLE_FLOW.indexOf(c.status);
  const nextStatus = stepIdx >= 1 && stepIdx < CYCLE_FLOW.length - 1 ? CYCLE_FLOW[stepIdx + 1] : null;
  const dep = to ? ix.versionDeployments(to.id)[0] : undefined;
  const newClasses = to && from ? to.classNames.filter((n) => !from.classNames.includes(n)) : [];

  return (
    <div>
      <PageHeader
        crumbs={[{ label: "Retraining", href: "/retraining?tab=cycles" }, { label: c.code }]}
        title={<span className="flex flex-wrap items-center gap-2">{c.summary} <CycleStatusBadge s={c.status} /></span>}
        description={<><Mono>{c.code}</Mono> · <Link className="text-accent hover:underline" href={`/models/${m.id}?tab=retraining`}>{ix.modelLabel(m)}</Link> · proposed by {ix.userName(c.proposedBy)} on {fmtDate(c.proposedAt)}</>}
      />

      {c.status !== "cancelled" && (
        <div className="mb-4 flex overflow-x-auto rounded-lg border border-line bg-surface">
          {CYCLE_FLOW.map((s, i) => (
            <div key={s} className={cx("flex min-w-[110px] flex-1 items-center gap-1.5 border-r border-line px-3 py-2 text-[12px] last:border-0", i < stepIdx ? "text-good" : i === stepIdx ? "bg-sunken font-semibold text-ink" : "text-ink-3")}>
              {i < stepIdx ? <Check size={13} /> : <span className="tnum text-[11px]">{i + 1}</span>}
              {CYCLE_STATUS_LABEL[s]}
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-3 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          <Card title="Why">
            <div className="mb-3 flex flex-wrap gap-1">{c.reasons.map((r) => <Chip key={r}>{REASON_LABEL[r]}</Chip>)}</div>
            <KV cols={4} items={[["Priority", <PriorityBadge key="p" p={c.priority} />], ["Assigned engineer", ix.userName(c.assignedEngineerId)], ["Expected completion", fmtDate(c.expectedCompletion)], ["Actual completion", fmtDate(c.actualCompletion)]]} />
            <div className="mt-4 text-[12px] font-medium text-ink-2">Requests resolved by this cycle</div>
            <div className="mt-1 divide-y divide-line rounded-md border border-line">
              {reqs.map((r) => (
                <Link key={r.id} href={`/retraining/requests/${r.id}`} className="flex items-center gap-3 px-3 py-2 text-[13px] hover:bg-hover">
                  <Mono>{r.code}</Mono>
                  <span className="flex-1">{r.title}</span>
                  <span className="text-[12px] text-ink-3">{ix.userName(r.raisedBy)}</span>
                  <RequestStatusBadge s={r.status} />
                </Link>
              ))}
              {!reqs.length && <div className="px-3 py-2 text-[13px] text-ink-3">Started by the CV team (no linked requests).</div>}
            </div>
          </Card>

          <Card title="Data work" subtitle="Images collected and annotated for this cycle" actions={writer && c.status !== "proposed" && c.status !== "completed" && <Button size="sm" onClick={() => setModal("batch")}><Database size={13} /> Log images</Button>}>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <div className="text-[12px] text-ink-3">Collected / needed</div>
                <div className="tnum text-[18px] font-semibold">{num(img.collected)} <span className="text-[13px] font-normal text-ink-3">/ {num(c.imagesRequired)}</span></div>
                <Progress value={c.imagesRequired ? img.collected / c.imagesRequired : 0} />
              </div>
              <div>
                <div className="text-[12px] text-ink-3">Annotated</div>
                <div className="tnum text-[18px] font-semibold">{num(img.annotated)}</div>
                <Progress value={img.collected ? img.annotated / Math.max(1, img.collected - img.rejected) : 0} tone="good" />
              </div>
              <div>
                <div className="text-[12px] text-ink-3">Rejected</div>
                <div className="tnum text-[18px] font-semibold">{num(img.rejected)}</div>
                <div className="text-[11px] text-ink-3">{img.collected ? pct(img.rejected / img.collected) : "—"} of collected</div>
              </div>
            </div>
            {img.batches.length > 0 && (
              <table className="mt-4 w-full text-[13px]">
                <thead><tr className="border-b border-line text-left text-[12px] text-ink-2"><th className="py-1.5 font-medium">Purpose</th><th className="py-1.5 font-medium">Dates</th><th className="py-1.5 text-right font-medium">Collected</th><th className="py-1.5 text-right font-medium">Annotated</th><th className="py-1.5 pl-3 font-medium">Status</th><th className="py-1.5 font-medium">Owner</th></tr></thead>
                <tbody>
                  {img.batches.map((b) => (
                    <tr key={b.id} className="border-b border-line last:border-0">
                      <td className="py-1.5">{PURPOSE_LABEL[b.purpose]}</td>
                      <td className="py-1.5 text-ink-2">{fmtDate(b.collectedFrom)} – {fmtDate(b.collectedTo)}</td>
                      <td className="tnum py-1.5 text-right">{num(b.collected)}</td>
                      <td className="tnum py-1.5 text-right">
                        {writer && b.annotationStatus !== "done" ? (
                          <Input
                            type="number"
                            defaultValue={b.annotated}
                            className="ml-auto h-7 w-24 text-right"
                            onBlur={(e) => {
                              const v = Number(e.target.value);
                              if (v !== b.annotated) mutate(a.updateBatch(b.id, { annotated: v, annotationStatus: v + b.rejected >= b.collected ? "done" : "in_progress" }), "Annotation count updated");
                            }}
                          />
                        ) : (
                          num(b.annotated)
                        )}
                      </td>
                      <td className="py-1.5 pl-3"><AnnotationBadge s={b.annotationStatus} /></td>
                      <td className="py-1.5 text-ink-2">{ix.userName(b.ownerId)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {newClasses.length > 0 && (
              <div className="mt-3 text-[12px]">
                <span className="text-ink-2">New classes in {to!.label}:</span>{" "}
                <span className="inline-flex flex-wrap gap-1">{newClasses.map((n) => <Chip key={n}>{n}</Chip>)}</span>
              </div>
            )}
          </Card>

          <Card title="Outcome" actions={writer && !to && !["proposed", "cancelled"].includes(c.status) && <Button size="sm" onClick={() => setModal("version")}><Upload size={13} /> Register new version</Button>}>
            {!to ? (
              <div className="text-[13px] text-ink-3">No new version yet. Current production version: <Mono>{from?.label}</Mono>.</div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3 text-[13px]">
                  <span><Mono>{from?.label}</Mono> → <Link className="font-mono text-accent hover:underline" href={`/models/${m.id}?tab=versions&v=${to.id}`}>{to.label}</Link></span>
                  {cmp && <DeltaText d={cmp.delta} likeForLike={cmp.likeForLike} />}
                  {cmp && !cmp.likeForLike && <span className="text-[11px] text-ink-3">* different test set ({cmp.prev.evalSetLabel} → {cmp.cur.evalSetLabel})</span>}
                </div>
                {cmp && (
                  <table className="w-full max-w-xl text-[13px]">
                    <thead><tr className="border-b border-line text-left text-[12px] text-ink-2"><th className="py-1.5 font-medium">Metric</th><th className="py-1.5 text-right font-medium">{cmp.parent.label}</th><th className="py-1.5 text-right font-medium">{to.label}</th><th className="py-1.5 text-right font-medium">Change</th></tr></thead>
                    <tbody>
                      {([["mAP50", "map50"], ["mAP50-95", "map5095"], ["Precision", "precision"], ["Recall", "recall"], ["F1", "f1"], ["Accuracy report", "customAccuracy"]] as const).map(([label, k]) => {
                        const p = cmp.prev[k];
                        const n = cmp.cur[k];
                        return (
                          <tr key={k} className="border-b border-line last:border-0">
                            <td className="py-1.5 text-ink-2">{label}</td>
                            <td className="tnum py-1.5 text-right">{pct(p)}</td>
                            <td className="tnum py-1.5 text-right font-medium">{pct(n)}</td>
                            <td className="py-1.5 text-right">{typeof p === "number" && typeof n === "number" ? <DeltaText d={n - p} likeForLike={cmp.likeForLike} /> : "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                <KV cols={3} items={[["Deployed", dep ? `${fmtDate(dep.deployedAt)} (${dep.status.replace("_", " ")})` : "Not yet"], ["Rolled back", dep?.rolledBackAt ? `${fmtDate(dep.rolledBackAt)}: ${dep.rollbackReason}` : "—"], ["Training", (() => { const r = ix.runByVersion.get(to.id); return r ? `${r.gpuHours} GPU h, ${r.epochs} epochs` : "—"; })()]]} />
                <Outcome cycleId={c.id} writer={writer} />
              </div>
            )}
          </Card>
          <Comments entity="cycle" entityId={c.id} />
        </div>

        <div className="space-y-3">
          <Card title="Approval">
            {c.status === "proposed" ? (
              approver ? (
                <div className="space-y-2">
                  <p className="text-[13px] text-ink-2">Approving starts the work and emails Managers, Super Admins and the requesters with the reason.</p>
                  <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional for approval, recommended for decline)" />
                  <div className="flex gap-2">
                    <Button variant="primary" size="sm" onClick={() => mutate(a.approveCycle(c.id, true, note), `${c.code} approved`)}><ShieldCheck size={13} /> Approve</Button>
                    <Button variant="danger" size="sm" onClick={() => mutate(a.approveCycle(c.id, false, note), `${c.code} declined`)}>Decline</Button>
                  </div>
                </div>
              ) : (
                <ReadOnlyNote>Awaiting approval from a Super Admin ({superAdmins}).</ReadOnlyNote>
              )
            ) : c.approvedBy ? (
              <div className="text-[13px]">
                <Badge tone="good">Approved</Badge> by <b>{ix.userName(c.approvedBy)}</b> on {fmtDate(c.approvedAt)}
              </div>
            ) : (
              <div className="text-[13px] text-ink-3">{c.status === "cancelled" ? "Declined / cancelled" : "—"}</div>
            )}
          </Card>

          {writer && !["proposed", "completed", "cancelled"].includes(c.status) && (
            <Card title="Progress">
              <div className="space-y-2">
                {nextStatus && (
                  <Button className="w-full" onClick={() => mutate(a.setCycleStatus(c.id, nextStatus as CycleStatus), `Moved to ${CYCLE_STATUS_LABEL[nextStatus]}`)}>
                    Move to {CYCLE_STATUS_LABEL[nextStatus]}
                  </Button>
                )}
                <Button variant="ghost" size="sm" className="w-full" onClick={() => confirm("Cancel this retraining cycle?") && mutate(a.setCycleStatus(c.id, "cancelled"), "Cycle cancelled")}>
                  Cancel cycle
                </Button>
              </div>
            </Card>
          )}

          <Card title="Effort" subtitle={`Estimated ${eff.est} days · actual ${eff.act || "—"} days`} pad={false}>
            <table className="w-full text-[13px]">
              <thead><tr className="border-b border-line text-left text-[12px] text-ink-2"><th className="px-4 py-1.5 font-medium">Stage</th><th className="px-2 py-1.5 text-right font-medium">Est.</th><th className="px-4 py-1.5 text-right font-medium">Actual</th></tr></thead>
              <tbody>
                {c.effort.map((e, i) => (
                  <tr key={e.stage} className="border-b border-line last:border-0">
                    <td className="px-4 py-1.5 text-ink-2">{EFFORT_STAGE_LABEL[e.stage]}</td>
                    <td className="tnum px-2 py-1.5 text-right">{e.estimatedDays}</td>
                    <td className="px-4 py-1 text-right">
                      {writer && c.status !== "cancelled" ? (
                        <Input
                          type="number"
                          min={0}
                          defaultValue={e.actualDays ?? ""}
                          className="ml-auto h-7 w-16 text-right"
                          onBlur={(ev) => {
                            const v = ev.target.value === "" ? null : Number(ev.target.value);
                            if (v !== e.actualDays) mutate(a.updateCycle(c.id, { effort: c.effort.map((x, j) => (j === i ? { ...x, actualDays: v } : x)) }), "Effort updated");
                          }}
                        />
                      ) : (
                        <span className="tnum">{e.actualDays ?? "—"}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {eff.complete && <div className={cx("border-t border-line px-4 py-2 text-[12px]", eff.act > eff.est ? "text-warn" : "text-good")}>{eff.act > eff.est ? `${eff.act - eff.est} days over estimate` : eff.act < eff.est ? `${eff.est - eff.act} days under estimate` : "On estimate"}</div>}
          </Card>
        </div>
      </div>

      {modal === "batch" && <ImageBatchModal open modelId={m.id} cycleId={c.id} onClose={() => setModal(null)} />}
      {modal === "version" && <RegisterVersionModal open modelId={m.id} onClose={() => setModal(null)} />}
    </div>
  );
}

function Outcome({ cycleId, writer }: { cycleId: string; writer: boolean }) {
const { db } = useStore();
const a = useActions();
const mutate = useMutate();
const c = db.cycles.find((x) => x.id === cycleId)!;
  const [resolved, setResolved] = useState(c.issueResolved ?? "");
  const [notes, setNotes] = useState(c.outcomeNotes);
  if (!writer)
    return (
      <KV cols={2} items={[["Issue resolved?", c.issueResolved ? <Badge key="r" tone={c.issueResolved === "yes" ? "good" : c.issueResolved === "partial" ? "warn" : "bad"}>{c.issueResolved === "yes" ? "Yes" : c.issueResolved === "partial" ? "Partly" : "No"}</Badge> : "Not assessed yet"], ["Observations", c.outcomeNotes || "—"]]} />
    );
  return (
    <div className="grid gap-2 border-t border-line pt-3 sm:grid-cols-[180px_1fr_auto] sm:items-end">
      <label className="block text-[12px] text-ink-2">
        Issue resolved?
        <Select value={resolved} onChange={setResolved} placeholder="Not assessed" options={[{ value: "yes", label: "Yes" }, { value: "partial", label: "Partly" }, { value: "no", label: "No" }]} />
      </label>
      <label className="block text-[12px] text-ink-2">
        Post-deployment observations
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <Button
        size="sm"
        onClick={() =>
          mutate(
            a.updateCycle(c.id, { issueResolved: (resolved || null) as "yes" | "partial" | "no" | null, outcomeNotes: notes, ...(resolved && c.status === "deployment" ? { status: "completed" as const } : {}) }),
            resolved && c.status === "deployment" ? "Outcome saved — cycle completed" : "Outcome saved",
          )
        }
      >
        Save outcome
      </Button>
    </div>
  );
}
