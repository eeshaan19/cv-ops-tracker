"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useActions, useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { Badge, Button, Card, Chip, EmptyState, ExtLink, KV, Mono, PageHeader, ReadOnlyNote, Select, Textarea, useMutate } from "@/components/ui";
import { CycleStatusBadge, PriorityBadge, RequestStatusBadge } from "@/components/status";
import { Comments } from "@/components/comments";
import { ProposeCycleModal } from "@/components/forms";
import { REASON_LABEL } from "@/lib/constants";
import { fmtDate, relative } from "@/lib/dates";

export default function RequestPage() {
  const { id } = useParams<{ id: string }>();
  const { ix, db, me } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const [note, setNote] = useState("");
  const [mergeInto, setMergeInto] = useState("");
  const [propose, setPropose] = useState(false);
  const r = db.requests.find((x) => x.id === id);
  if (!r) return <EmptyState title="Request not found" />;
  const m = ix.model.get(r.modelId);
  const cycle = r.cycleId ? ix.cycle.get(r.cycleId) : undefined;
  const openCycles = db.cycles.filter((c) => c.modelId === r.modelId && !["completed", "cancelled"].includes(c.status));
  const canTriage = can(me, "request.triage");
  const pending = r.status === "open" || r.status === "accepted";

  return (
    <div>
      <PageHeader
        crumbs={[{ label: "Retraining", href: "/retraining" }, { label: "Requests", href: "/retraining?tab=requests" }, { label: r.code }]}
        title={<span className="flex flex-wrap items-center gap-2">{r.title} <RequestStatusBadge s={r.status} /></span>}
        description={<>Raised by {ix.userName(r.raisedBy)} on {fmtDate(r.raisedAt)} ({relative(r.raisedAt)}) for <Link className="text-accent hover:underline" href={`/models/${r.modelId}`}>{ix.modelLabel(m)}</Link></>}
      />
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          <Card title="What was observed">
            <p className="whitespace-pre-wrap text-[13px]">{r.description}</p>
            <div className="mt-4">
              <KV
                cols={3}
                items={[
                  ["Reasons", <div key="r" className="flex flex-wrap gap-1">{r.reasons.map((x) => <Chip key={x}>{REASON_LABEL[x]}</Chip>)}</div>],
                  ["Priority", <PriorityBadge key="p" p={r.priority} />],
                  ["Recurring issue?", r.isRecurring ? <Badge tone="warn">Yes, seen before</Badge> : "No / first time"],
                  ["Where observed", r.whereObserved],
                  ["Business impact", r.businessImpact || "—"],
                  ["Affected SKUs", r.affectedSkuIds.length ? <div key="s" className="flex flex-wrap gap-1">{r.affectedSkuIds.map((s) => <Chip key={s}><span className="font-mono">{ix.sku.get(s)?.className}</span></Chip>)}</div> : "—"],
                ]}
              />
            </div>
          </Card>
          <Card title="Evidence">
            {r.evidence.length ? (
              <ul className="space-y-1 text-[13px]">{r.evidence.map((e, i) => <li key={i}>{e.label}: <ExtLink href={e.url} /></li>)}</ul>
            ) : (
              <span className="text-[13px] text-ink-3">No evidence links.</span>
            )}
          </Card>
          <Comments entity="request" entityId={r.id} />
        </div>
        <div className="space-y-3">
          <Card title="Review">
            {r.triagedBy && (
              <div className="mb-3 text-[13px]">
                <div><b>{ix.userName(r.triagedBy)}</b> marked it <RequestStatusBadge s={r.status} /> on {fmtDate(r.triagedAt)}</div>
                {r.triageNote && <p className="mt-1 text-ink-2">{r.triageNote}</p>}
              </div>
            )}
            {cycle && (
              <Link href={`/retraining/cycles/${cycle.id}`} className="mb-3 block rounded-md border border-line p-3 hover:border-line-strong">
                <div className="flex items-center gap-2"><Mono>{cycle.code}</Mono><CycleStatusBadge s={cycle.status} /></div>
                <div className="text-[13px]">{cycle.summary}</div>
              </Link>
            )}
            {pending && canTriage && (
              <div className="space-y-2">
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note to the requester (required to reject)" />
                <div className="flex flex-wrap gap-2">
                  {r.status === "open" && <Button size="sm" onClick={() => mutate(a.triageRequest(r.id, "accepted", note), `${r.code} accepted`)}>Accept</Button>}
                  <Button size="sm" variant="danger" onClick={() => mutate(a.triageRequest(r.id, "rejected", note), `${r.code} rejected`)}>Reject</Button>
                  {can(me, "record.write") && <Button size="sm" variant="primary" onClick={() => setPropose(true)}>Propose new cycle</Button>}
                </div>
                {openCycles.length > 0 && (
                  <div className="flex gap-2 border-t border-line pt-2">
                    <Select value={mergeInto} onChange={setMergeInto} placeholder="Add to existing cycle…" options={openCycles.map((c) => ({ value: c.id, label: `${c.code} — ${c.summary}` }))} />
                    <Button size="sm" disabled={!mergeInto} onClick={() => mutate(a.triageRequest(r.id, "merged", note || "Added to an existing cycle.", mergeInto), `Merged into ${ix.cycle.get(mergeInto)?.code}`)}>Merge</Button>
                  </div>
                )}
              </div>
            )}
            {pending && !canTriage && <ReadOnlyNote>Waiting for an admin to review this request.</ReadOnlyNote>}
            {!pending && !r.triagedBy && <span className="text-[13px] text-ink-3">—</span>}
          </Card>
        </div>
      </div>
      {propose && <ProposeCycleModal open requestIds={[r.id]} onClose={() => setPropose(false)} />}
    </div>
  );
}
