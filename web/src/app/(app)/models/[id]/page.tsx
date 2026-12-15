"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ArrowRight, FlaskConical, Plus, Rocket, Upload, Archive, MessageSquarePlus, Database } from "lucide-react";
import { useActions, useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { accuracyTrend, cycleEffort, cycleImages, timeline } from "@/lib/derive";
import { diffClasses } from "@/lib/yolo-yaml";
import { Badge, Button, Card, Chip, EmptyState, ExtLink, KV, Mono, PageHeader, pct, num, Tabs, useMutate } from "@/components/ui";
import {
  AnnotationBadge,
  CoverageBadge,
  CycleStatusBadge,
  DeltaText,
  DeploymentStatusBadge,
  ModelStatusBadge,
  PriorityBadge,
  RequestStatusBadge,
  VersionStatusBadge,
} from "@/components/status";
import { DataTable } from "@/components/data-table";
import { Timeline } from "@/components/timeline";
import { AccuracyLines } from "@/components/charts";
import { DeploymentModal, EvaluationModal, ImageBatchModal, ProposeCycleModal, RaiseRequestModal, RegisterVersionModal } from "@/components/forms";
import { MODEL_TYPE_LABEL, PURPOSE_LABEL, REASON_LABEL } from "@/lib/constants";
import { daysBetween, fmtDate, relative } from "@/lib/dates";
import type { ID, ModelVersion } from "@/lib/types";

type Tab = "summary" | "versions" | "timeline" | "retraining" | "performance" | "deployments" | "data" | "classes";

export default function Page() {
  return (
    <Suspense>
      <ModelDetail />
    </Suspense>
  );
}

function ModelDetail() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const { ix, me, db } = useStore();
  const actions = useActions();
  const mutate = useMutate();
  const [modal, setModal] = useState<null | { kind: "version" | "eval" | "deploy" | "batch" | "request" | "cycle"; versionId?: ID }>(null);
  const tab = (sp.get("tab") as Tab) ?? "summary";
  const setTab = (t: Tab) => router.replace(`/models/${id}?tab=${t}`, { scroll: false });

  const m = ix.model.get(id);
  const versions = useMemo(() => (m ? ix.modelVersions(m.id) : []), [ix, m]);
  if (!m || m.archived) return <EmptyState title="Model not found" body="It may have been archived." />;
  const company = ix.company.get(m.companyId)!;
  const lv = ix.liveVersion(m.id);
  const latest = versions.at(-1);
  const liveEval = lv ? ix.versionEval(lv.id) : undefined;
  const cmp = lv ? ix.compareToParent(lv) : null;
  const cycles = ix.modelCycles(m.id);
  const requests = ix.modelRequests(m.id);
  const deployments = ix.modelDeployments(m.id);
  const batches = db.imageBatches.filter((b) => b.modelId === m.id);
  const writer = can(me, "record.write");
  const attention = ix.attention.filter((a) => a.modelId === m.id);

  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: "summary", label: "Summary" },
    { value: "versions", label: "Versions", count: versions.length },
    { value: "timeline", label: "Lifecycle" },
    { value: "retraining", label: "Retraining", count: cycles.length },
    { value: "performance", label: "Performance" },
    { value: "deployments", label: "Deployments", count: deployments.length },
    { value: "data", label: "Data", count: batches.length },
    { value: "classes", label: m.type === "sku" ? "SKUs" : "Classes", count: (lv ?? latest)?.classNames.length },
  ];

  return (
    <div>
      <PageHeader
        crumbs={[{ label: "Model Registry", href: "/models" }, { label: company.name, href: `/companies/${company.id}` }, { label: m.name }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {m.name} <ModelStatusBadge s={m.status} />
          </span>
        }
        description={m.purpose}
        actions={
          <>
            <Button onClick={() => setModal({ kind: "request" })}><MessageSquarePlus size={14} /> Request retraining</Button>
            {writer && <Button onClick={() => setModal({ kind: "version" })}><Upload size={14} /> Register version</Button>}
            {writer && latest && <Button variant="primary" onClick={() => setModal({ kind: "deploy" })}><Rocket size={14} /> Record deployment</Button>}
          </>
        }
      />

      {attention.length > 0 && (
        <div className="mb-4 rounded-lg border border-warn-line bg-warn-soft px-4 py-2.5 text-[13px] text-warn-ink">
          <b>Needs attention:</b> {attention.map((a) => `${a.kind} — ${a.text}`).join(" · ")}
        </div>
      )}

      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === "summary" && (
        <div className="grid gap-3 xl:grid-cols-3">
          <div className="space-y-3 xl:col-span-2">
            <Card title="Model">
              <KV
                cols={4}
                items={[
                  ["Company", <Link key="c" className="hover:underline" href={`/companies/${company.id}`}>{company.name} ({company.code})</Link>],
                  ["Type", MODEL_TYPE_LABEL[m.type]],
                  ["Framework", m.framework],
                  ["Primary owner", ix.userName(m.ownerId)],
                  ["Created", fmtDate(m.createdAt)],
                  ["Live version", <Mono key="l">{lv?.label ?? "—"}</Mono>],
                  ["Latest version", latest ? <span key="v" className="flex items-center gap-1.5"><Mono>{latest.label}</Mono><VersionStatusBadge s={latest.status} /></span> : "—"],
                  ["Classes (live)", lv?.classNames.length ?? "—"],
                ]}
              />
            </Card>
            <Card title="Version lineage" subtitle="Each version keeps its own data, training run, evaluation and deployments">
              {versions.length === 0 ? (
                <EmptyState title="No versions yet" body="Register the initial version with its data.yaml to start the history." />
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {versions.map((v, i) => {
                    const e = ix.versionEval(v.id);
                    return (
                      <div key={v.id} className="flex items-center gap-1.5">
                        <Link
                          href={`/models/${m.id}?tab=versions&v=${v.id}`}
                          className={`rounded-md border px-2.5 py-1.5 text-center hover:border-line-strong ${lv?.id === v.id ? "border-good bg-good-soft/50" : "border-line"}`}
                        >
                          <div className="font-mono text-[12px] font-medium">{v.label}</div>
                          <div className="tnum text-[11px] text-ink-3">{e ? pct(e.map50) : v.status === "training" ? "training" : "—"}</div>
                          {v.status === "rolled_back" && <div className="text-[10px] font-medium text-bad">rolled back</div>}
                        </Link>
                        {i < versions.length - 1 && <ArrowRight size={12} className="text-ink-3" />}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
            <Card title="Accuracy history" subtitle="mAP50 (%) per evaluation">
              {ix.modelEvals(m.id).length ? (
                <AccuracyLines height={220} series={accuracyTrend(ix, [m.id]).map((s) => ({ id: s.modelId, label: m.name, points: s.points }))} />
              ) : (
                <EmptyState title="No evaluations yet" />
              )}
            </Card>
            <InitialTraining modelId={m.id} />
          </div>
          <div className="space-y-3">
            <Card title="In production">
              {lv && liveEval ? (
                <div className="space-y-3">
                  <div className="flex items-end justify-between">
                    <div>
                      <div className="text-[12px] text-ink-3">mAP50 · {lv.label}</div>
                      <div className="text-[28px] font-semibold leading-none">{pct(liveEval.map50)}</div>
                    </div>
                    {cmp && <DeltaText d={cmp.delta} likeForLike={cmp.likeForLike} />}
                  </div>
                  {cmp && !cmp.likeForLike && <div className="text-[11px] text-ink-3">* Test set changed vs {cmp.parent.label} ({cmp.prev.evalSetLabel} → {cmp.cur.evalSetLabel}); the change is indicative only.</div>}
                  <KV
                    cols={2}
                    items={[
                      ["mAP50-95", pct(liveEval.map5095)],
                      ["Precision / recall", `${pct(liveEval.precision)} / ${pct(liveEval.recall)}`],
                      ["F1", pct(liveEval.f1)],
                      ["Accuracy report", liveEval.customAccuracy !== null ? pct(liveEval.customAccuracy) : "—"],
                      ["Evaluated", `${fmtDate(liveEval.evaluatedAt)} (${relative(liveEval.evaluatedAt)})`],
                      ["Test set", `${liveEval.evalSetLabel} · ${liveEval.evalImages} imgs`],
                    ]}
                  />
                  {(() => {
                    const d = ix.versionDeployments(lv.id).find((x) => x.status !== "superseded" && x.status !== "rolled_back");
                    return d ? (
                      <div className="border-t border-line pt-3">
                        <KV cols={1} items={[["Deployed", `${fmtDate(d.deployedAt)} by ${ix.userName(d.deployedBy)}`], ["Blob", <Mono key="b" className="break-all">{d.blobPath}</Mono>], ["SHA-256", <Mono key="s" className="break-all">{lv.weightsSha256 || "—"}</Mono>]]} />
                      </div>
                    ) : null;
                  })()}
                </div>
              ) : (
                <EmptyState title="Not in production" body={latest ? `Latest version ${latest.label} is ${latest.status}.` : "No versions yet."} />
              )}
            </Card>
            <Card title="Retraining" actions={<button className="text-[12px] text-ink-2 hover:text-ink" onClick={() => setTab("retraining")}>All</button>} pad={false}>
              <div className="divide-y divide-line">
                {[...cycles].reverse().slice(0, 4).map((c) => (
                  <Link key={c.id} href={`/retraining/cycles/${c.id}`} className="block px-4 py-2.5 hover:bg-hover">
                    <div className="flex items-center gap-2"><Mono>{c.code}</Mono> <CycleStatusBadge s={c.status} /></div>
                    <div className="text-[13px]">{c.summary}</div>
                    <div className="text-[11px] text-ink-3">{c.reasons.map((r) => REASON_LABEL[r]).join(", ")}</div>
                  </Link>
                ))}
                {cycles.length === 0 && <div className="p-4 text-[13px] text-ink-3">Never retrained.</div>}
              </div>
            </Card>
            <Card title="Open requests" pad={false}>
              <div className="divide-y divide-line">
                {requests.filter((r) => r.status === "open" || r.status === "accepted").map((r) => (
                  <Link key={r.id} href={`/retraining/requests/${r.id}`} className="block px-4 py-2.5 hover:bg-hover">
                    <div className="flex items-center gap-2"><Mono>{r.code}</Mono> <RequestStatusBadge s={r.status} /></div>
                    <div className="text-[13px]">{r.title}</div>
                  </Link>
                ))}
                {!requests.some((r) => r.status === "open" || r.status === "accepted") && <div className="p-4 text-[13px] text-ink-3">None.</div>}
              </div>
            </Card>
            {can(me, "record.archive") && (
              <Button
                variant="danger"
                size="sm"
                onClick={async () => confirm(`Archive ${m.name}? It disappears from lists but its history is kept and audited.`) && (await mutate(actions.archive("model", m.id), "Model archived")) && router.push("/models")}
              >
                <Archive size={13} /> Archive model
              </Button>
            )}
          </div>
        </div>
      )}

      {tab === "versions" && <VersionsTab modelId={m.id} selected={sp.get("v")} onEval={(v) => setModal({ kind: "eval", versionId: v })} onDeploy={(v) => setModal({ kind: "deploy", versionId: v })} />}

      {tab === "timeline" && (
        <Card title="Lifecycle" subtitle="Every recorded activity for this model, newest first">
          <Timeline events={timeline(ix, m.id)} />
        </Card>
      )}

      {tab === "retraining" && (
        <div className="space-y-3">
          <Card title="Retraining cycles" subtitle="Oldest first" actions={writer && <Button size="sm" onClick={() => setModal({ kind: "cycle" })}><Plus size={13} /> Propose cycle</Button>} pad={false}>
            {cycles.length === 0 ? (
              <div className="p-4"><EmptyState title="Never retrained" /></div>
            ) : (
              <table className="w-full text-[13px]">
                <thead><tr className="border-b border-line text-left text-[12px] text-ink-2"><th className="px-4 py-2 font-medium">Cycle</th><th className="px-3 py-2 font-medium">Why</th><th className="px-3 py-2 font-medium">Versions</th><th className="px-3 py-2 text-right font-medium">Images</th><th className="px-3 py-2 text-right font-medium">mAP50 change</th><th className="px-3 py-2 text-right font-medium">Effort (est / actual days)</th><th className="px-3 py-2 font-medium">Resolved?</th></tr></thead>
                <tbody>
                  {cycles.map((c) => {
                    const img = cycleImages(ix, c.id);
                    const to = c.toVersionId ? ix.version.get(c.toVersionId) : undefined;
                    const cp = to ? ix.compareToParent(to) : null;
                    const ef = cycleEffort(c);
                    return (
                      <tr key={c.id} className="cursor-pointer border-b border-line last:border-0 hover:bg-hover" onClick={() => router.push(`/retraining/cycles/${c.id}`)}>
                        <td className="px-4 py-2.5"><div className="flex items-center gap-2"><Mono>{c.code}</Mono><CycleStatusBadge s={c.status} /></div><div className="text-[11px] text-ink-3">{fmtDate(c.proposedAt)}</div></td>
                        <td className="max-w-xs px-3 py-2.5"><div>{c.summary}</div><div className="text-[11px] text-ink-3">{c.reasons.map((r) => REASON_LABEL[r]).join(", ")}</div></td>
                        <td className="px-3 py-2.5 font-mono text-[12px]">{ix.version.get(c.fromVersionId)?.label} → {to?.label ?? "…"}</td>
                        <td className="tnum px-3 py-2.5 text-right">{num(img.collected)}</td>
                        <td className="px-3 py-2.5 text-right">{cp ? <DeltaText d={cp.delta} likeForLike={cp.likeForLike} /> : "—"}</td>
                        <td className="tnum px-3 py-2.5 text-right">{ef.est} / {ef.act || "—"}</td>
                        <td className="px-3 py-2.5">{c.issueResolved ? <Badge tone={c.issueResolved === "yes" ? "good" : c.issueResolved === "partial" ? "warn" : "bad"}>{c.issueResolved === "yes" ? "Yes" : c.issueResolved === "partial" ? "Partly" : "No"}</Badge> : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </Card>
          <Card title="Requests" actions={<Button size="sm" onClick={() => setModal({ kind: "request" })}><MessageSquarePlus size={13} /> Request retraining</Button>} pad={false}>
            <div className="divide-y divide-line">
              {requests.map((r) => (
                <Link key={r.id} href={`/retraining/requests/${r.id}`} className="flex items-start gap-3 px-4 py-2.5 hover:bg-hover">
                  <Mono>{r.code}</Mono>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px]">{r.title}</div>
                    <div className="text-[11px] text-ink-3">{fmtDate(r.raisedAt)} · {ix.userName(r.raisedBy)} · {r.reasons.map((x) => REASON_LABEL[x]).join(", ")}</div>
                  </div>
                  <PriorityBadge p={r.priority} />
                  <RequestStatusBadge s={r.status} />
                </Link>
              ))}
              {requests.length === 0 && <div className="p-4 text-[13px] text-ink-3">No requests.</div>}
            </div>
          </Card>
        </div>
      )}

      {tab === "performance" && <PerformanceTab modelId={m.id} />}

      {tab === "deployments" && (
        <DataTable
          rows={deployments}
          rowKey={(d) => d.id}
          href={(d) => `/deployments?id=${d.id}`}
          exportName={`${company.code}-${m.type}-deployments`}
          searchPlaceholder={false}
          emptyTitle="Never deployed"
          columns={[
            { key: "v", header: "Version", value: (d) => ix.version.get(d.versionId)?.label, cell: (d) => <Mono>{ix.version.get(d.versionId)?.label}</Mono> },
            { key: "env", header: "Environment", value: (d) => d.environment, cell: (d) => d.environment },
            { key: "date", header: "Deployed", value: (d) => d.deployedAt, cell: (d) => fmtDate(d.deployedAt) },
            { key: "status", header: "Status", value: (d) => d.status, cell: (d) => <DeploymentStatusBadge s={d.status} /> },
            { key: "check", header: "Checklist", value: (d) => Object.values(d.checklist).filter((c) => c.done).length, cell: (d) => `${Object.values(d.checklist).filter((c) => c.done).length}/8` },
            { key: "by", header: "Deployed by", value: (d) => ix.userName(d.deployedBy), cell: (d) => ix.userName(d.deployedBy) },
            { key: "val", header: "Validation owner", value: (d) => ix.userName(d.validationOwnerId), cell: (d) => ix.userName(d.validationOwnerId) },
            { key: "rb", header: "Rollback target", value: (d) => (d.rollbackTargetVersionId ? ix.version.get(d.rollbackTargetVersionId)?.label : ""), cell: (d) => <Mono>{d.rollbackTargetVersionId ? ix.version.get(d.rollbackTargetVersionId)?.label : "—"}</Mono> },
          ]}
        />
      )}

      {tab === "data" && (
        <div className="space-y-3">
          <Card title="Image collection batches" actions={writer && <Button size="sm" onClick={() => setModal({ kind: "batch" })}><Database size={13} /> Log images</Button>} pad={false}>
            <div className="p-3">
              <DataTable
                rows={[...batches].sort((a, b) => b.collectedFrom.localeCompare(a.collectedFrom))}
                rowKey={(b) => b.id}
                searchPlaceholder={false}
                exportName={`${company.code}-${m.type}-images`}
                emptyTitle="No image batches logged"
                columns={[
                  { key: "date", header: "Collected", value: (b) => b.collectedFrom, cell: (b) => `${fmtDate(b.collectedFrom)} – ${fmtDate(b.collectedTo)}` },
                  { key: "purpose", header: "Purpose", value: (b) => PURPOSE_LABEL[b.purpose], cell: (b) => PURPOSE_LABEL[b.purpose] },
                  { key: "cycle", header: "Cycle", value: (b) => (b.cycleId ? ix.cycle.get(b.cycleId)?.code : ""), cell: (b) => (b.cycleId ? <Link className="font-mono text-[12px] hover:underline" href={`/retraining/cycles/${b.cycleId}`}>{ix.cycle.get(b.cycleId)?.code}</Link> : <span className="text-ink-3">Initial / ad-hoc</span>) },
                  { key: "col", header: "Collected", align: "right", value: (b) => b.collected, cell: (b) => num(b.collected) },
                  { key: "ann", header: "Annotated", align: "right", value: (b) => b.annotated, cell: (b) => num(b.annotated) },
                  { key: "rej", header: "Rejected", align: "right", value: (b) => b.rejected, cell: (b) => num(b.rejected) },
                  { key: "st", header: "Annotation", value: (b) => b.annotationStatus, cell: (b) => <AnnotationBadge s={b.annotationStatus} /> },
                  { key: "own", header: "Owner", value: (b) => ix.userName(b.ownerId), cell: (b) => ix.userName(b.ownerId) },
                  { key: "src", header: "Source", value: (b) => b.sourceLink, cell: (b) => <ExtLink href={b.sourceLink}>Roboflow</ExtLink> },
                ]}
              />
            </div>
          </Card>
          <Card title="Dataset versions (Roboflow exports used for training)" pad={false}>
            <table className="w-full text-[13px]">
              <thead><tr className="border-b border-line text-left text-[12px] text-ink-2"><th className="px-4 py-2 font-medium">Dataset version</th><th className="px-3 py-2 font-medium">Used by</th><th className="px-3 py-2 text-right font-medium">Train</th><th className="px-3 py-2 text-right font-medium">Val</th><th className="px-3 py-2 text-right font-medium">Test</th><th className="px-3 py-2 text-right font-medium">Classes</th><th className="px-3 py-2 font-medium">Created</th></tr></thead>
              <tbody>
                {versions.filter((v) => v.datasetVersionId).map((v) => {
                  const dv = ix.datasetVersion.get(v.datasetVersionId!)!;
                  return (
                    <tr key={v.id} className="border-b border-line last:border-0">
                      <td className="px-4 py-2 font-mono text-[12px]">Roboflow v{dv.roboflowVersion}</td>
                      <td className="px-3 py-2 font-mono text-[12px]">{v.label}</td>
                      <td className="tnum px-3 py-2 text-right">{num(dv.trainImages)}</td>
                      <td className="tnum px-3 py-2 text-right">{num(dv.valImages)}</td>
                      <td className="tnum px-3 py-2 text-right">{num(dv.testImages)}</td>
                      <td className="tnum px-3 py-2 text-right">{dv.classCount}</td>
                      <td className="px-3 py-2 text-ink-2">{fmtDate(dv.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === "classes" && <ClassesTab modelId={m.id} />}

      {modal?.kind === "version" && <RegisterVersionModal open modelId={m.id} onClose={() => setModal(null)} />}
      {modal?.kind === "eval" && modal.versionId && <EvaluationModal open versionId={modal.versionId} onClose={() => setModal(null)} />}
      {modal?.kind === "deploy" && <DeploymentModal open modelId={m.id} versionId={modal.versionId} onClose={() => setModal(null)} />}
      {modal?.kind === "batch" && <ImageBatchModal open modelId={m.id} onClose={() => setModal(null)} />}
      {modal?.kind === "request" && <RaiseRequestModal open modelId={m.id} onClose={() => setModal(null)} />}
      {modal?.kind === "cycle" && <ProposeCycleModal open modelId={m.id} onClose={() => setModal(null)} />}
    </div>
  );
}

function InitialTraining({ modelId }: { modelId: ID }) {
  const { ix, db } = useStore();
  const v1 = ix.modelVersions(modelId).find((v) => !v.cycleId);
  if (!v1) return null;
  const run = ix.runByVersion.get(v1.id);
  const dv = v1.datasetVersionId ? ix.datasetVersion.get(v1.datasetVersionId) : undefined;
  const ev = ix.versionEval(v1.id);
  const init = db.imageBatches.filter((b) => b.modelId === modelId && b.purpose === "initial");
  const raw = init.reduce((a, b) => a + b.collected, 0);
  const ann = init.reduce((a, b) => a + b.annotated, 0);
  return (
    <Card title="Initial development" subtitle={`Version ${v1.label}`}>
      <KV
        cols={4}
        items={[
          ["Training started", fmtDate(run?.startedAt)],
          ["Training finished", fmtDate(run?.finishedAt)],
          ["Duration", run?.finishedAt ? `${daysBetween(run.startedAt, run.finishedAt)} days · ${run.gpuHours} GPU h` : "—"],
          ["Trained by", ix.userName(run?.trainedBy)],
          ["Raw images", num(raw)],
          ["Annotated images", num(ann)],
          ["Classes", v1.classNames.length],
          ["Split (train/val/test)", dv ? `${num(dv.trainImages)} / ${num(dv.valImages)} / ${num(dv.testImages)}` : "—"],
          ["Base weights", run?.baseWeights],
          ["Config", run ? `${run.epochs} ep · imgsz ${run.imgsz} · batch ${run.batch}` : "—"],
          ["Initial mAP50", pct(ev?.map50)],
          ["Experiment", run ? <ExtLink key="e" href={run.experimentRef}>Open run</ExtLink> : "—"],
        ]}
      />
    </Card>
  );
}

function VersionsTab({ modelId, selected, onEval, onDeploy }: { modelId: ID; selected: string | null; onEval: (v: ID) => void; onDeploy: (v: ID) => void }) {
  const { ix, me } = useStore();
  const versions = [...ix.modelVersions(modelId)].reverse();
  const [sel, setSel] = useState<ID | null>(selected ?? versions[0]?.id ?? null);
  if (!versions.length) return <EmptyState title="No versions yet" body="Register the first version with its data.yaml." />;
  const v = ix.version.get(sel!) ?? versions[0];
  return (
    <div className="grid gap-3 lg:grid-cols-[260px_1fr]">
      <div className="space-y-1">
        {versions.map((x) => {
          const e = ix.versionEval(x.id);
          return (
            <button key={x.id} onClick={() => setSel(x.id)} className={`w-full rounded-md border px-3 py-2 text-left ${x.id === v.id ? "border-ink bg-surface" : "border-line bg-surface hover:border-line-strong"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[13px] font-medium">{x.label}</span>
                <VersionStatusBadge s={x.status} />
              </div>
              <div className="mt-0.5 text-[11px] text-ink-3">{fmtDate(x.createdAt)} · {x.classNames.length} classes · {e ? `mAP50 ${pct(e.map50)}` : "no eval"}</div>
            </button>
          );
        })}
      </div>
      <VersionDetail v={v} canWrite={can(me, "record.write")} onEval={onEval} onDeploy={onDeploy} />
    </div>
  );
}

function VersionDetail({ v, canWrite, onEval, onDeploy }: { v: ModelVersion; canWrite: boolean; onEval: (v: ID) => void; onDeploy: (v: ID) => void }) {
  const { ix } = useStore();
  const run = ix.runByVersion.get(v.id);
  const dv = v.datasetVersionId ? ix.datasetVersion.get(v.datasetVersionId) : undefined;
  const evals = ix.db.evaluations.filter((e) => e.versionId === v.id);
  const parent = v.parentId ? ix.version.get(v.parentId) : undefined;
  const diff = parent ? diffClasses(parent.classNames, v.classNames) : null;
  const cmp = ix.compareToParent(v);
  const cycle = v.cycleId ? ix.cycle.get(v.cycleId) : undefined;
  const deps = ix.versionDeployments(v.id);
  return (
    <div className="space-y-3">
      <Card
        title={<span className="flex items-center gap-2"><span className="font-mono">{v.label}</span><VersionStatusBadge s={v.status} /></span>}
        subtitle={parent ? `Built from ${parent.label}${cycle ? ` in retraining ${cycle.code}` : ""}` : "Initial version"}
        actions={
          canWrite && (
            <>
              {v.status !== "training" && <Button size="sm" onClick={() => onEval(v.id)}><FlaskConical size={13} /> Record evaluation</Button>}
              {v.status !== "training" && v.status !== "deployed" && v.status !== "rolled_back" && <Button size="sm" variant="primary" onClick={() => onDeploy(v.id)}><Rocket size={13} /> Deploy</Button>}
            </>
          )
        }
      >
        <KV
          cols={3}
          items={[
            ["Registered", `${fmtDate(v.createdAt)} by ${ix.userName(v.createdBy)}`],
            ["Retraining cycle", cycle ? <Link key="c" className="text-accent hover:underline" href={`/retraining/cycles/${cycle.id}`}>{cycle.code} — {cycle.summary}</Link> : "—"],
            ["Classes", v.classNames.length],
            ["Weights path", <Mono key="w" className="break-all">{v.weightsBlobPath}</Mono>],
            ["SHA-256", <Mono key="s" className="break-all">{v.weightsSha256 || "—"}</Mono>],
            ["Dataset", dv ? `Roboflow v${dv.roboflowVersion} · ${num(dv.trainImages)} / ${num(dv.valImages)} / ${num(dv.testImages)}` : "—"],
          ]}
        />
        {v.notes && <p className="mt-3 text-[13px] text-ink-2">{v.notes}</p>}
      </Card>
      {diff && (
        <Card title="Class changes" subtitle={`Compared with ${parent!.label}`}>
          <div className="mb-2 text-[13px]"><span className="text-good">+{diff.added.length} added</span> · <span className="text-bad">−{diff.removed.length} removed</span> · {diff.kept} unchanged</div>
          <div className="flex flex-wrap gap-1">
            {diff.added.map((n) => <Chip key={n}>+ {n}</Chip>)}
            {diff.removed.map((n) => <Chip key={n}>− {n}</Chip>)}
            {!diff.added.length && !diff.removed.length && <span className="text-[12px] text-ink-3">Same classes as {parent!.label}.</span>}
          </div>
        </Card>
      )}
      <Card title="Training run">
        {run ? (
          <KV cols={4} items={[["Started", fmtDate(run.startedAt)], ["Finished", run.finishedAt ? fmtDate(run.finishedAt) : "In progress"], ["GPU hours", run.gpuHours], ["Hardware", run.hardware || "—"], ["Base weights", run.baseWeights], ["Epochs", run.epochs], ["imgsz / batch", `${run.imgsz} / ${run.batch}`], ["Experiment", <ExtLink key="e" href={run.experimentRef}>Open</ExtLink>]]} />
        ) : (
          <span className="text-[13px] text-ink-3">No training run recorded.</span>
        )}
      </Card>
      <Card title="Evaluation" subtitle={cmp ? (cmp.likeForLike ? `Same test set as ${cmp.parent.label}: like-for-like comparison` : `Test set differs from ${cmp.parent.label}: change is indicative only`) : undefined}>
        {evals.length === 0 ? (
          <EmptyState title="Not evaluated" />
        ) : (
          evals.map((e) => (
            <div key={e.id} className="space-y-2">
              <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
                {[["mAP50", e.map50, cmp?.prev.map50], ["mAP50-95", e.map5095, cmp?.prev.map5095], ["Precision", e.precision, cmp?.prev.precision], ["Recall", e.recall, cmp?.prev.recall], ["F1", e.f1, cmp?.prev.f1], ["Accuracy report", e.customAccuracy, cmp?.prev.customAccuracy]].map(([k, val, prev]) => (
                  <div key={k as string} className="rounded-md bg-sunken/60 px-3 py-2">
                    <div className="text-[11px] text-ink-3">{k as string}</div>
                    <div className="tnum text-[16px] font-semibold">{pct(val as number | null)}</div>
                    {typeof prev === "number" && typeof val === "number" && <div className="tnum text-[11px] text-ink-3">was {pct(prev)}</div>}
                  </div>
                ))}
              </div>
              <div className="text-[12px] text-ink-2">
                {fmtDate(e.evaluatedAt)} by {ix.userName(e.evaluatedBy)} · test set <b>{e.evalSetLabel}</b> ({e.evalImages} images) · <ExtLink href={e.reportLink}>Accuracy report</ExtLink>
              </div>
              {e.customAccuracyDef && <div className="text-[12px] text-ink-3">Accuracy report definition: {e.customAccuracyDef}</div>}
            </div>
          ))
        )}
      </Card>
      <Card title="Deployments of this version" pad={false}>
        {deps.length === 0 ? (
          <div className="p-4 text-[13px] text-ink-3">Not deployed.</div>
        ) : (
          <div className="divide-y divide-line">
            {deps.map((d) => (
              <Link key={d.id} href={`/deployments?id=${d.id}`} className="flex items-center gap-3 px-4 py-2.5 text-[13px] hover:bg-hover">
                <DeploymentStatusBadge s={d.status} />
                <span>{d.environment}</span>
                <span className="text-ink-2">{fmtDate(d.deployedAt)}</span>
                <span className="text-ink-3">checklist {Object.values(d.checklist).filter((c) => c.done).length}/8</span>
                {d.rolledBackAt && <span className="text-bad">rolled back {fmtDate(d.rolledBackAt)}: {d.rollbackReason}</span>}
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function PerformanceTab({ modelId }: { modelId: ID }) {
  const { ix } = useStore();
  const m = ix.model.get(modelId)!;
  const evals = [...ix.modelEvals(modelId)].reverse();
  const lv = ix.liveVersion(modelId) ?? ix.latestVersion(modelId);
  const ev = lv ? ix.versionEval(lv.id) : undefined;
  const skuRows = ev ? (ix.skuMetricsByEval.get(ev.id) ?? []).map((r) => ({ ...r, sku: ix.sku.get(r.skuId) })) : [];
  return (
    <div className="space-y-3">
      <DataTable
        rows={evals}
        rowKey={(e) => e.id}
        searchPlaceholder={false}
        exportName={`${m.name}-evaluations`}
        emptyTitle="No evaluations"
        columns={[
          { key: "v", header: "Version", value: (e) => ix.version.get(e.versionId)?.label, cell: (e) => <Mono>{ix.version.get(e.versionId)?.label}</Mono> },
          { key: "d", header: "Date", value: (e) => e.evaluatedAt, cell: (e) => fmtDate(e.evaluatedAt) },
          { key: "set", header: "Test set", value: (e) => e.evalSetLabel, cell: (e) => <span>{e.evalSetLabel} <span className="text-ink-3">({e.evalImages})</span></span> },
          { key: "lfl", header: "Like-for-like", value: (e) => (e.sameSetAsParent ? "yes" : "no"), cell: (e) => (e.sameSetAsParent ? <Badge tone="good" dot={false}>Same set</Badge> : <Badge dot={false}>New set</Badge>) },
          { key: "m50", header: "mAP50", align: "right", value: (e) => e.map50, cell: (e) => pct(e.map50) },
          { key: "m95", header: "mAP50-95", align: "right", value: (e) => e.map5095, cell: (e) => pct(e.map5095) },
          { key: "p", header: "Precision", align: "right", value: (e) => e.precision, cell: (e) => pct(e.precision) },
          { key: "r", header: "Recall", align: "right", value: (e) => e.recall, cell: (e) => pct(e.recall) },
          { key: "f1", header: "F1", align: "right", value: (e) => e.f1, cell: (e) => pct(e.f1) },
          { key: "acc", header: "Accuracy report", align: "right", value: (e) => e.customAccuracy, cell: (e) => pct(e.customAccuracy) },
          { key: "dl", header: "Change", align: "right", value: (e) => ix.compareToParent(ix.version.get(e.versionId)!)?.delta ?? null, cell: (e) => { const c = ix.compareToParent(ix.version.get(e.versionId)!); return c ? <DeltaText d={c.delta} likeForLike={c.likeForLike} /> : "—"; } },
          { key: "rep", header: "Report", value: (e) => e.reportLink, cell: (e) => <ExtLink href={e.reportLink}>Open</ExtLink> },
        ]}
      />
      {m.type === "sku" && (
        <Card title={`Per-SKU performance — ${lv?.label ?? ""}`} subtitle="From the latest evaluation of the live version. Lowest first: these SKUs most likely need more training data." pad={false}>
          <div className="p-3">
            <DataTable
              rows={skuRows}
              rowKey={(r) => r.skuId}
              exportName={`${m.name}-sku-metrics`}
              defaultSort={{ key: "map", dir: "asc" }}
              emptyTitle="No per-SKU metrics recorded"
              emptyBody="Per-SKU metrics are optional; add them when your evaluation report includes them."
              dense
              columns={[
                { key: "sku", header: "SKU", value: (r) => r.sku?.className, cell: (r) => <div><div className="font-mono text-[12px]">{r.sku?.className}</div><div className="text-[11px] text-ink-3">{r.sku?.displayName}</div></div> },
                { key: "cat", header: "Category", value: (r) => r.sku?.category, cell: (r) => r.sku?.category },
                { key: "map", header: "mAP50", align: "right", value: (r) => r.map50, cell: (r) => <span className={r.map50 < 0.65 ? "font-medium text-bad" : ""}>{pct(r.map50)}</span> },
                { key: "p", header: "Precision", align: "right", value: (r) => r.precision, cell: (r) => pct(r.precision) },
                { key: "r", header: "Recall", align: "right", value: (r) => r.recall, cell: (r) => pct(r.recall) },
                { key: "n", header: "Test instances", align: "right", value: (r) => r.instances, cell: (r) => r.instances },
              ]}
            />
          </div>
        </Card>
      )}
    </div>
  );
}

function ClassesTab({ modelId }: { modelId: ID }) {
  const { ix, db } = useStore();
  const m = ix.model.get(modelId)!;
  const v = ix.liveVersion(modelId) ?? ix.latestVersion(modelId);
  if (!v) return <EmptyState title="No classes yet" body="Classes come from the data.yaml of a registered version." />;
  const skuMap = new Map(db.skus.filter((s) => s.companyId === m.companyId).map((s) => [s.className, s]));
  const rows = v.classNames.map((cn, i) => ({ i, cn, sku: skuMap.get(cn) }));
  return (
    <div>
      <p className="mb-3 text-[13px] text-ink-2">Classes in <Mono>{v.label}</Mono> ({v === ix.liveVersion(modelId) ? "live" : "latest"}), read from its data.yaml.</p>
      <DataTable
        rows={rows}
        rowKey={(r) => r.cn}
        exportName={`${m.name}-${v.label}-classes`}
        dense
        pageSize={60}
        columns={[
          { key: "i", header: "#", align: "right", value: (r) => r.i, cell: (r) => <span className="text-ink-3">{r.i}</span> },
          { key: "cn", header: "Class name", value: (r) => r.cn, cell: (r) => <Mono>{r.cn}</Mono> },
          ...(m.type === "sku"
            ? [
                { key: "dn", header: "Display name", value: (r: (typeof rows)[number]) => r.sku?.displayName, cell: (r: (typeof rows)[number]) => r.sku?.displayName ?? "—" },
                { key: "cat", header: "Category", value: (r: (typeof rows)[number]) => r.sku?.category, cell: (r: (typeof rows)[number]) => r.sku?.category ?? "—" },
                { key: "st", header: "Coverage", value: (r: (typeof rows)[number]) => r.sku?.coverageStatus, cell: (r: (typeof rows)[number]) => (r.sku ? <CoverageBadge s={r.sku.coverageStatus} /> : "—") },
                { key: "since", header: "First version", value: (r: (typeof rows)[number]) => (r.sku?.firstVersionId ? ix.version.get(r.sku.firstVersionId)?.label : ""), cell: (r: (typeof rows)[number]) => <Mono>{r.sku?.firstVersionId ? ix.version.get(r.sku.firstVersionId)?.label : "—"}</Mono> },
              ]
            : []),
        ]}
      />
    </div>
  );
}
