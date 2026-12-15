"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { timeline } from "@/lib/derive";
import { Badge, Button, Card, EmptyState, KV, PageHeader, pct } from "@/components/ui";
import { ModelStatusBadge, RequestStatusBadge } from "@/components/status";
import { Timeline } from "@/components/timeline";
import { NewModelModal } from "@/components/forms";
import { MODEL_TYPE_LABEL } from "@/lib/constants";
import { fmtDate, relative } from "@/lib/dates";

export default function CompanyPage() {
  const { id } = useParams<{ id: string }>();
  const { ix, me, db } = useStore();
  const [open, setOpen] = useState(false);
  const c = ix.company.get(id);
  if (!c) return <EmptyState title="Company not found" body="It may have been archived." />;
  const models = ix.models.filter((m) => m.companyId === c.id);
  const ids = new Set(models.map((m) => m.id));
  const events = timeline(ix).filter((e) => ids.has(e.modelId)).slice(0, 30);
  const requests = db.requests.filter((r) => ids.has(r.modelId) && (r.status === "open" || r.status === "accepted"));
  const skus = db.skus.filter((s) => s.companyId === c.id);
  return (
    <div>
      <PageHeader
        crumbs={[{ label: "Companies", href: "/companies" }, { label: c.name }]}
        title={c.name}
        description={<>Company ID <span className="font-mono">{c.code}</span> · onboarded {fmtDate(c.onboardedAt)} · owner {ix.userName(c.ownerId)}</>}
        actions={can(me, "record.write") && <Button variant="primary" onClick={() => setOpen(true)}><Plus size={14} /> New model</Button>}
      />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {models.length === 0 && <EmptyState title="No models yet" body="Create the company's SKU model to start tracking." />}
        {models.map((m) => {
          const lv = ix.liveVersion(m.id);
          const ev = lv ? ix.versionEval(lv.id) : undefined;
          const latest = ix.latestVersion(m.id);
          return (
            <Link key={m.id} href={`/models/${m.id}`} className="rounded-lg border border-line bg-surface p-4 hover:border-line-strong">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[12px] text-ink-3">{MODEL_TYPE_LABEL[m.type]}</div>
                  <div className="text-[14px] font-semibold">{m.name}</div>
                </div>
                <ModelStatusBadge s={m.status} />
              </div>
              <div className="mt-3">
                <KV
                  cols={3}
                  items={[
                    ["Live version", <span key="l" className="font-mono">{lv?.label ?? "—"}</span>],
                    ["mAP50", pct(ev?.map50)],
                    ["Classes", lv?.classNames.length ?? latest?.classNames.length ?? "—"],
                  ]}
                />
              </div>
              {latest && lv && latest.id !== lv.id && (
                <div className="mt-2 text-[12px] text-ink-2">
                  Newer version in progress: <span className="font-mono">{latest.label}</span>
                </div>
              )}
              <div className="mt-2 text-[12px] text-ink-3">Last evaluated {relative(ix.lastEvalDate(m.id))}</div>
            </Link>
          );
        })}
      </div>
      <div className="mt-3 grid gap-3 xl:grid-cols-3">
        <Card title="Recent lifecycle activity" className="xl:col-span-2">
          <Timeline events={events} showModel pageSize={15} />
        </Card>
        <div className="space-y-3">
          <Card title="Open retraining requests" pad={false}>
            {requests.length === 0 ? (
              <div className="p-4 text-[13px] text-ink-3">None.</div>
            ) : (
              <div className="divide-y divide-line">
                {requests.map((r) => (
                  <Link key={r.id} href={`/retraining/requests/${r.id}`} className="block px-4 py-2.5 hover:bg-hover">
                    <div className="flex items-center gap-2 text-[13px]"><span className="font-mono text-[11px] text-ink-3">{r.code}</span> <RequestStatusBadge s={r.status} /></div>
                    <div className="text-[13px]">{r.title}</div>
                  </Link>
                ))}
              </div>
            )}
          </Card>
          <Card title="SKUs" actions={<Link href={`/skus?company=${c.id}`} className="text-[12px] text-ink-2 hover:text-ink">View all</Link>}>
            <div className="flex flex-wrap gap-2 text-[13px]">
              <Badge tone="good">{skus.filter((s) => s.coverageStatus === "live").length} live</Badge>
              <Badge tone="violet">{skus.filter((s) => ["data_collection", "annotation", "training"].includes(s.coverageStatus)).length} in progress</Badge>
              <Badge tone="info">{skus.filter((s) => ["testing", "deployed"].includes(s.coverageStatus)).length} testing</Badge>
              <Badge>{skus.filter((s) => ["planned", "on_hold"].includes(s.coverageStatus)).length} planned / on hold</Badge>
            </div>
          </Card>
        </div>
      </div>
      {open && <NewModelModal open onClose={() => setOpen(false)} companyId={c.id} />}
    </div>
  );
}
