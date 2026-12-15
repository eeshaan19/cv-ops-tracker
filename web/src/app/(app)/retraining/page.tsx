"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MessageSquarePlus, Plus } from "lucide-react";
import { useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { cycleEffort, cycleImages, reasonCounts } from "@/lib/derive";
import { Button, Card, Mono, PageHeader, Select, Tabs, num } from "@/components/ui";
import { CycleStatusBadge, DeltaText, PriorityBadge, RequestStatusBadge } from "@/components/status";
import { DataTable } from "@/components/data-table";
import { RankedBars } from "@/components/charts";
import { ProposeCycleModal, RaiseRequestModal } from "@/components/forms";
import { CYCLE_FLOW, CYCLE_STATUS_LABEL, REASON_LABEL, REASONS, REQUEST_STATUS_LABEL } from "@/lib/constants";
import { daysAgo, fmtDate } from "@/lib/dates";

export default function Page() {
  return (
    <Suspense>
      <Retraining />
    </Suspense>
  );
}

function Retraining() {
  const { ix, me, db } = useStore();
  const sp = useSearchParams();
  const router = useRouter();
  const tab = (sp.get("tab") ?? "requests") as "requests" | "cycles" | "patterns";
  const [modal, setModal] = useState<"request" | "cycle" | null>(null);
  const [model, setModel] = useState("");
  const [reason, setReason] = useState("");
  const [status, setStatus] = useState("");
  const [view, setView] = useState<"board" | "table">("board");

  const match = (modelId: string, reasons: string[]) => (!model || modelId === model) && (!reason || reasons.includes(reason));
  const requests = db.requests.filter((r) => match(r.modelId, r.reasons) && (!status || r.status === status));
  const cycles = db.cycles.filter((c) => match(c.modelId, c.reasons) && (!status || c.status === status));

  const filters = (
    <>
      <Select className="w-56" value={model} onChange={setModel} placeholder="All models" options={ix.models.map((m) => ({ value: m.id, label: ix.modelLabel(m) }))} />
      <Select className="w-48" value={reason} onChange={setReason} placeholder="All reasons" options={REASONS.map((r) => ({ value: r, label: REASON_LABEL[r] }))} />
      <Select
        className="w-44"
        value={status}
        onChange={setStatus}
        placeholder="All statuses"
        options={tab === "requests" ? Object.entries(REQUEST_STATUS_LABEL).map(([value, label]) => ({ value, label })) : Object.entries(CYCLE_STATUS_LABEL).map(([value, label]) => ({ value, label }))}
      />
    </>
  );

  return (
    <div>
      <PageHeader
        title="Retraining"
        description="Anyone can request retraining. Admins review requests and propose cycles; a Super Admin approves each cycle before work starts."
        actions={
          <>
            <Button onClick={() => setModal("request")}><MessageSquarePlus size={14} /> Request retraining</Button>
            {can(me, "record.write") && <Button variant="primary" onClick={() => setModal("cycle")}><Plus size={14} /> Propose cycle</Button>}
          </>
        }
      />
      <Tabs
        value={tab}
        onChange={(t) => { setStatus(""); router.replace(`/retraining?tab=${t}`, { scroll: false }); }}
        tabs={[
          { value: "requests", label: "Requests", count: db.requests.filter((r) => r.status === "open").length },
          { value: "cycles", label: "Cycles", count: db.cycles.length },
          { value: "patterns", label: "Patterns" },
        ]}
      />

      {tab === "requests" && (
        <DataTable
          rows={requests}
          rowKey={(r) => r.id}
          href={(r) => `/retraining/requests/${r.id}`}
          exportName="retraining-requests"
          toolbar={filters}
          defaultSort={{ key: "raised", dir: "desc" }}
          emptyTitle="No requests"
          columns={[
            { key: "code", header: "ID", value: (r) => r.code, cell: (r) => <Mono>{r.code}</Mono> },
            { key: "title", header: "Request", value: (r) => r.title, cell: (r) => <div className="max-w-md"><div className="font-medium">{r.title}</div><div className="text-[11px] text-ink-3">{ix.modelLabel(ix.model.get(r.modelId))}</div></div> },
            { key: "reasons", header: "Reasons", value: (r) => r.reasons.map((x) => REASON_LABEL[x]).join("; "), cell: (r) => <span className="text-[12px] text-ink-2">{r.reasons.map((x) => REASON_LABEL[x]).join(", ")}</span> },
            { key: "prio", header: "Priority", value: (r) => ["low", "medium", "high", "critical"].indexOf(r.priority), cell: (r) => <PriorityBadge p={r.priority} /> },
            { key: "by", header: "Raised by", value: (r) => ix.userName(r.raisedBy), cell: (r) => ix.userName(r.raisedBy) },
            { key: "raised", header: "Raised", value: (r) => r.raisedAt, cell: (r) => <span className={r.status === "open" && daysAgo(r.raisedAt) > 14 ? "text-warn" : "text-ink-2"}>{fmtDate(r.raisedAt)}</span> },
            { key: "status", header: "Status", value: (r) => r.status, cell: (r) => <RequestStatusBadge s={r.status} /> },
            { key: "cycle", header: "Cycle", value: (r) => (r.cycleId ? ix.cycle.get(r.cycleId)?.code : ""), cell: (r) => (r.cycleId ? <Mono>{ix.cycle.get(r.cycleId)?.code}</Mono> : "—") },
          ]}
        />
      )}

      {tab === "cycles" && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {filters}
            <div className="ml-auto flex rounded-md border border-line bg-surface p-0.5 text-[12px]">
              {(["board", "table"] as const).map((v) => (
                <button key={v} onClick={() => setView(v)} className={`rounded px-2.5 py-1 ${view === v ? "bg-sunken font-medium" : "text-ink-2"}`}>
                  {v === "board" ? "Board" : "Table"}
                </button>
              ))}
            </div>
          </div>
          {view === "board" ? (
            <div className="flex gap-3 overflow-x-auto pb-2">
              {CYCLE_FLOW.map((s) => {
                const col = cycles.filter((c) => c.status === s).sort((a, b) => b.proposedAt.localeCompare(a.proposedAt));
                return (
                  <div key={s} className="w-[250px] shrink-0">
                    <div className="mb-2 flex items-center justify-between px-1 text-[12px] font-medium text-ink-2">
                      {CYCLE_STATUS_LABEL[s]} <span className="text-ink-3">{col.length}</span>
                    </div>
                    <div className="space-y-2">
                      {col.slice(0, s === "completed" ? 6 : 50).map((c) => (
                        <Link key={c.id} href={`/retraining/cycles/${c.id}`} className="block rounded-lg border border-line bg-surface p-3 hover:border-line-strong">
                          <div className="flex items-center justify-between"><Mono>{c.code}</Mono><PriorityBadge p={c.priority} /></div>
                          <div className="mt-1 text-[13px] font-medium leading-snug">{c.summary}</div>
                          <div className="mt-1 text-[11px] text-ink-3">{ix.modelLabel(ix.model.get(c.modelId))}</div>
                          <div className="mt-1.5 text-[11px] text-ink-2">{c.reasons.map((r) => REASON_LABEL[r]).join(" · ")}</div>
                          <div className="mt-1.5 text-[11px] text-ink-3">{ix.userName(c.assignedEngineerId)} · due {fmtDate(c.expectedCompletion)}</div>
                        </Link>
                      ))}
                      {s === "completed" && col.length > 6 && (
                        <button onClick={() => setView("table")} className="w-full rounded-md py-1.5 text-[12px] text-ink-2 hover:bg-sunken">+{col.length - 6} more in table view</button>
                      )}
                      {col.length === 0 && <div className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[12px] text-ink-3">None</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <DataTable
              rows={cycles}
              rowKey={(c) => c.id}
              href={(c) => `/retraining/cycles/${c.id}`}
              exportName="retraining-cycles"
              searchPlaceholder="Search cycles…"
              defaultSort={{ key: "proposed", dir: "desc" }}
              columns={[
                { key: "code", header: "Cycle", value: (c) => c.code, cell: (c) => <Mono>{c.code}</Mono> },
                { key: "model", header: "Model", value: (c) => ix.modelLabel(ix.model.get(c.modelId)), cell: (c) => <span className="text-ink-2">{ix.modelLabel(ix.model.get(c.modelId))}</span> },
                { key: "summary", header: "Summary", value: (c) => c.summary, cell: (c) => <span className="font-medium">{c.summary}</span> },
                { key: "reasons", header: "Reasons", value: (c) => c.reasons.map((r) => REASON_LABEL[r]).join("; "), cell: (c) => <span className="text-[12px] text-ink-2">{c.reasons.map((r) => REASON_LABEL[r]).join(", ")}</span> },
                { key: "status", header: "Status", value: (c) => c.status, cell: (c) => <CycleStatusBadge s={c.status} /> },
                { key: "ver", header: "Versions", value: (c) => `${ix.version.get(c.fromVersionId)?.label} → ${c.toVersionId ? ix.version.get(c.toVersionId)?.label : ""}`, cell: (c) => <Mono>{ix.version.get(c.fromVersionId)?.label} → {c.toVersionId ? ix.version.get(c.toVersionId)?.label : "…"}</Mono> },
                { key: "img", header: "Images", align: "right", value: (c) => cycleImages(ix, c.id).collected, cell: (c) => num(cycleImages(ix, c.id).collected) },
                { key: "delta", header: "mAP50 change", align: "right", value: (c) => { const v = c.toVersionId ? ix.version.get(c.toVersionId) : undefined; return v ? (ix.compareToParent(v)?.delta ?? null) : null; }, cell: (c) => { const v = c.toVersionId ? ix.version.get(c.toVersionId) : undefined; const cp = v ? ix.compareToParent(v) : null; return cp ? <DeltaText d={cp.delta} likeForLike={cp.likeForLike} /> : "—"; } },
                { key: "est", header: "Est. days", align: "right", value: (c) => cycleEffort(c).est, cell: (c) => cycleEffort(c).est },
                { key: "act", header: "Actual days", align: "right", value: (c) => cycleEffort(c).act || null, cell: (c) => cycleEffort(c).act || "—" },
                { key: "eng", header: "Engineer", value: (c) => ix.userName(c.assignedEngineerId), cell: (c) => ix.userName(c.assignedEngineerId) },
                { key: "proposed", header: "Proposed", value: (c) => c.proposedAt, cell: (c) => fmtDate(c.proposedAt) },
                { key: "done", header: "Completed", value: (c) => c.actualCompletion, cell: (c) => fmtDate(c.actualCompletion) },
                { key: "res", header: "Resolved", value: (c) => c.issueResolved ?? "", cell: (c) => c.issueResolved ?? "—" },
              ]}
            />
          )}
        </>
      )}

      {tab === "patterns" && <Patterns />}

      {modal === "request" && <RaiseRequestModal open onClose={() => setModal(null)} />}
      {modal === "cycle" && <ProposeCycleModal open onClose={() => setModal(null)} />}
    </div>
  );
}

function Patterns() {
  const { ix, db } = useStore();
  const byModel = ix.models
    .map((m) => {
      const cs = db.cycles.filter((c) => c.modelId === m.id);
      const counts = new Map<string, number>();
      for (const c of cs) for (const r of c.reasons) counts.set(r, (counts.get(r) ?? 0) + 1);
      const repeated = [...counts.entries()].filter(([, n]) => n >= 2).map(([r, n]) => `${REASON_LABEL[r as keyof typeof REASON_LABEL]} ×${n}`);
      const done = cs.filter((c) => c.status === "completed");
      const intervals = done.slice(1).map((c, i) => (Date.parse(c.proposedAt) - Date.parse(done[i].proposedAt)) / 864e5);
      return {
        m,
        total: cs.length,
        repeated,
        avgGap: intervals.length ? Math.round(intervals.reduce((a, b) => a + b, 0) / intervals.length) : null,
        drops: done.filter((c) => { const v = c.toVersionId ? ix.version.get(c.toVersionId) : undefined; const cp = v ? ix.compareToParent(v) : null; return cp && cp.delta < 0; }).length,
        unresolved: done.filter((c) => c.issueResolved === "no" || c.issueResolved === "partial").length,
      };
    })
    .filter((r) => r.total > 0);
  const recurring = db.requests.filter((r) => r.isRecurring);
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card title="Reasons behind retraining cycles">
        <RankedBars data={reasonCounts(ix, "cycles")} />
      </Card>
      <Card title="Reasons people raise in requests">
        <RankedBars data={reasonCounts(ix, "requests")} />
      </Card>
      <Card title="Retraining frequency and repeat causes per model" className="lg:col-span-2" pad={false}>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-ink-2">
              <th className="px-4 py-2 font-medium">Model</th>
              <th className="px-3 py-2 text-right font-medium">Cycles</th>
              <th className="px-3 py-2 text-right font-medium">Avg days between cycles</th>
              <th className="px-3 py-2 font-medium">Repeated reasons</th>
              <th className="px-3 py-2 text-right font-medium">Cycles that lowered mAP50</th>
              <th className="px-3 py-2 text-right font-medium">Not fully resolved</th>
            </tr>
          </thead>
          <tbody>
            {byModel.sort((a, b) => b.total - a.total).map((r) => (
              <tr key={r.m.id} className="border-b border-line last:border-0">
                <td className="px-4 py-2"><Link className="hover:underline" href={`/models/${r.m.id}?tab=retraining`}>{ix.modelLabel(r.m)}</Link></td>
                <td className="tnum px-3 py-2 text-right">{r.total}</td>
                <td className="tnum px-3 py-2 text-right">{r.avgGap ?? "—"}</td>
                <td className="px-3 py-2 text-[12px]">{r.repeated.length ? <span className="text-warn">{r.repeated.join(", ")}</span> : <span className="text-ink-3">—</span>}</td>
                <td className="tnum px-3 py-2 text-right">{r.drops || "—"}</td>
                <td className="tnum px-3 py-2 text-right">{r.unresolved || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title={`Issues marked as recurring (${recurring.length})`} className="lg:col-span-2" pad={false}>
        <div className="divide-y divide-line">
          {recurring.map((r) => (
            <Link key={r.id} href={`/retraining/requests/${r.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover">
              <Mono>{r.code}</Mono>
              <span className="flex-1 text-[13px]">{r.title}</span>
              <span className="text-[12px] text-ink-3">{ix.modelLabel(ix.model.get(r.modelId))}</span>
              <RequestStatusBadge s={r.status} />
            </Link>
          ))}
          {!recurring.length && <div className="p-4 text-[13px] text-ink-3">None.</div>}
        </div>
      </Card>
    </div>
  );
}
