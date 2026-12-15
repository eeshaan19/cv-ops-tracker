"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Undo2, X } from "lucide-react";
import { useActions, useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { Button, Card, cx, EmptyState, KV, Mono, PageHeader, ReadOnlyNote, Select, Textarea, useMutate } from "@/components/ui";
import { DeploymentStatusBadge } from "@/components/status";
import { DataTable } from "@/components/data-table";
import { CHECKLIST_KEYS, CHECKLIST_LABEL, DEPLOYMENT_STATUS_LABEL } from "@/lib/constants";
import { fmtDate } from "@/lib/dates";

export default function Page() {
  return (
    <Suspense>
      <Deployments />
    </Suspense>
  );
}

function Deployments() {
  const { ix, db } = useStore();
  const sp = useSearchParams();
  const router = useRouter();
  const selected = sp.get("id");
  const [company, setCompany] = useState("");
  const [status, setStatus] = useState("");
  const [env, setEnv] = useState("");
  const [owner, setOwner] = useState("");

  const rows = db.deployments
    .map((d) => {
      const v = ix.version.get(d.versionId)!;
      const m = ix.model.get(v.modelId)!;
      return { d, v, m, done: Object.values(d.checklist).filter((c) => c.done).length };
    })
    .filter((r) => ix.models.includes(r.m))
    .filter((r) => (!company || r.m.companyId === company) && (!status || r.d.status === status) && (!env || r.d.environment === env) && (!owner || r.d.deployedBy === owner || r.d.validationOwnerId === owner));

  return (
    <div>
      <PageHeader title="Deployments" description="Version tracker for every model pushed to blob storage: who deployed it, who validated it, and what it replaced. Nothing is overwritten." />
      <div className={cx("grid gap-3", selected && "xl:grid-cols-[minmax(0,1fr)_420px]")}>
        <DataTable
          rows={rows}
          rowKey={(r) => r.d.id}
          href={(r) => `/deployments?id=${r.d.id}`}
          exportName="deployments"
          defaultSort={{ key: "date", dir: "desc" }}
          toolbar={
            <>
              <Select className="w-44" value={company} onChange={setCompany} placeholder="All companies" options={ix.companies.map((c) => ({ value: c.id, label: c.name }))} />
              <Select className="w-36" value={status} onChange={setStatus} placeholder="All statuses" options={Object.entries(DEPLOYMENT_STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
              <Select className="w-32" value={env} onChange={setEnv} placeholder="All envs" options={[{ value: "production", label: "Production" }, { value: "staging", label: "Staging" }]} />
              <Select className="w-36" value={owner} onChange={setOwner} placeholder="Any owner" options={db.users.filter((u) => u.role === "admin" || u.role === "super_admin").map((u) => ({ value: u.id, label: u.name }))} />
            </>
          }
          columns={[
            { key: "date", header: "Deployed", value: (r) => r.d.deployedAt, cell: (r) => fmtDate(r.d.deployedAt) },
            { key: "model", header: "Model", value: (r) => ix.modelLabel(r.m), cell: (r) => <div><div className="font-medium">{r.m.name}</div><div className="text-[11px] text-ink-3">{ix.company.get(r.m.companyId)?.name}</div></div> },
            { key: "v", header: "Version", value: (r) => r.v.label, cell: (r) => <Mono>{r.v.label}</Mono> },
            { key: "rep", header: "Replaced", value: (r) => (r.d.rollbackTargetVersionId ? ix.version.get(r.d.rollbackTargetVersionId)?.label : ""), cell: (r) => <Mono>{r.d.rollbackTargetVersionId ? ix.version.get(r.d.rollbackTargetVersionId)?.label : "—"}</Mono> },
            { key: "env", header: "Env", value: (r) => r.d.environment, cell: (r) => <span className="text-ink-2">{r.d.environment}</span> },
            { key: "status", header: "Status", value: (r) => r.d.status, cell: (r) => <DeploymentStatusBadge s={r.d.status} /> },
            { key: "check", header: "Checklist", align: "right", value: (r) => r.done, cell: (r) => <span className={r.done < 8 && r.d.status !== "superseded" && r.d.status !== "rolled_back" ? "text-warn" : ""}>{r.done}/8</span> },
            { key: "by", header: "Deployed by", value: (r) => ix.userName(r.d.deployedBy), cell: (r) => ix.userName(r.d.deployedBy) },
            { key: "val", header: "Validated by", value: (r) => ix.userName(r.d.validationOwnerId), cell: (r) => ix.userName(r.d.validationOwnerId) },
            { key: "blob", header: "Blob path", value: (r) => r.d.blobPath, cell: (r) => <Mono className="block max-w-[220px] truncate">{r.v.weightsBlobPath}</Mono> },
          ]}
        />
        {selected && <DeploymentPanel id={selected} onClose={() => router.replace("/deployments", { scroll: false })} />}
      </div>
    </div>
  );
}

function DeploymentPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { ix, db, me } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const [reason, setReason] = useState("");
  const [showRb, setShowRb] = useState(false);
  const d = db.deployments.find((x) => x.id === id);
  if (!d) return <EmptyState title="Deployment not found" />;
  const v = ix.version.get(d.versionId)!;
  const m = ix.model.get(v.modelId)!;
  const writer = can(me, "record.write");
  const active = d.status === "live" || d.status === "in_progress" || d.status === "validated";
  return (
    <div className="xl:sticky xl:top-12 xl:max-h-[calc(100vh-4rem)] xl:self-start xl:overflow-y-auto">
      <Card
        title={<span className="flex items-center gap-2"><Mono>{v.label}</Mono> <DeploymentStatusBadge s={d.status} /></span>}
        subtitle={<Link className="hover:underline" href={`/models/${m.id}?tab=deployments`}>{ix.modelLabel(m)}</Link>}
        actions={<button onClick={onClose} className="rounded p-1 text-ink-3 hover:bg-sunken" aria-label="Close"><X size={15} /></button>}
      >
        <KV
          cols={2}
          items={[
            ["Deployed", fmtDate(d.deployedAt)],
            ["Environment", d.environment],
            ["Deployed by", ix.userName(d.deployedBy)],
            ["Validation owner", ix.userName(d.validationOwnerId)],
            ["Replaced / rollback target", <Mono key="r">{d.rollbackTargetVersionId ? ix.version.get(d.rollbackTargetVersionId)?.label : "—"}</Mono>],
            ["Rolled back", d.rolledBackAt ? fmtDate(d.rolledBackAt) : "—"],
          ]}
        />
        <div className="mt-3 space-y-1 text-[12px]">
          <div className="text-ink-3">Blob</div>
          <Mono className="block break-all">{d.blobPath}</Mono>
          <div className="pt-1 text-ink-3">Weights SHA-256</div>
          <Mono className="block break-all">{v.weightsSha256 || "—"}</Mono>
        </div>
        {d.rollbackReason && <div className="mt-3 rounded-md bg-bad-soft px-3 py-2 text-[12px] text-bad">Rollback reason: {d.rollbackReason}</div>}
        {d.notes && <p className="mt-3 text-[13px] text-ink-2">{d.notes}</p>}

        <div className="mt-4 text-[12px] font-semibold uppercase tracking-wide text-ink-3">Deployment checklist</div>
        <ul className="mt-2 space-y-1">
          {CHECKLIST_KEYS.map((k) => {
            const item = d.checklist[k];
            return (
              <li key={k}>
                <button
                  disabled={!writer || !active}
                  onClick={() => mutate(a.toggleChecklist(d.id, k), item.done ? "Unchecked" : "Checked")}
                  className={cx("flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-[13px]", writer && active && "hover:bg-sunken")}
                >
                  <span className={cx("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border", item.done ? "border-good bg-good text-on-ink" : "border-line-strong")}>
                    {item.done && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span className="flex-1">
                    {CHECKLIST_LABEL[k]}
                    {item.done && <span className="block text-[11px] text-ink-3">{ix.userName(item.by)} · {fmtDate(item.at)}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {!writer && <div className="mt-2"><ReadOnlyNote>Only admins can update the checklist.</ReadOnlyNote></div>}
        {writer && d.status === "in_progress" && <p className="mt-2 text-[11px] text-ink-3">The deployment becomes Live when every item is checked.</p>}

        {writer && active && d.rollbackTargetVersionId && (
          <div className="mt-4 border-t border-line pt-3">
            {!showRb ? (
              <Button variant="danger" size="sm" onClick={() => setShowRb(true)}><Undo2 size={13} /> Roll back to {ix.version.get(d.rollbackTargetVersionId)?.label}</Button>
            ) : (
              <div className="space-y-2">
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why are you rolling back? (required)" />
                <div className="flex gap-2">
                  <Button variant="danger" size="sm" disabled={!reason.trim()} onClick={async () => (await mutate(a.rollback(d.id, reason.trim()), "Rolled back")) && setShowRb(false)}>Confirm rollback</Button>
                  <Button variant="ghost" size="sm" onClick={() => setShowRb(false)}>Cancel</Button>
                </div>
                <p className="text-[11px] text-ink-3">This records the rollback. Restoring the previous weights in blob storage is still done manually in v1.</p>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
