"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { DataTable } from "@/components/data-table";
import { Button, PageHeader, pct, Select } from "@/components/ui";
import { DeltaText, ModelStatusBadge } from "@/components/status";
import { NewModelModal } from "@/components/forms";
import { MODEL_STATUS_LABEL, MODEL_TYPE_LABEL } from "@/lib/constants";
import { daysAgo, fmtDate } from "@/lib/dates";

export default function ModelsPage() {
  const { ix, me } = useStore();
  const [open, setOpen] = useState(false);
  const [company, setCompany] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [owner, setOwner] = useState("");

  const rows = ix.models
    .filter((m) => (!company || m.companyId === company) && (!type || m.type === type) && (!status || m.status === status) && (!owner || m.ownerId === owner))
    .map((m) => {
      const lv = ix.liveVersion(m.id);
      const ev = lv ? ix.versionEval(lv.id) : undefined;
      const cmp = lv ? ix.compareToParent(lv) : null;
      const last = ix.lastEvalDate(m.id);
      return { m, lv, ev, cmp, last, latest: ix.latestVersion(m.id), cycles: ix.modelCycles(m.id).filter((c) => c.status === "completed").length, attention: ix.attention.filter((a) => a.modelId === m.id).length };
    });

  const owners = [...new Set(ix.models.map((m) => m.ownerId))].map((id) => ({ value: id, label: ix.userName(id) }));

  return (
    <div>
      <PageHeader
        title="Model Registry"
        description="Every model, the version serving production, and its latest measured accuracy."
        actions={can(me, "record.write") && <Button variant="primary" onClick={() => setOpen(true)}><Plus size={14} /> New model</Button>}
      />
      <DataTable
        rows={rows}
        rowKey={(r) => r.m.id}
        href={(r) => `/models/${r.m.id}`}
        exportName="model-registry"
        defaultSort={{ key: "company", dir: "asc" }}
        toolbar={
          <>
            <Select className="w-44" value={company} onChange={setCompany} placeholder="All companies" options={ix.companies.map((c) => ({ value: c.id, label: c.name }))} />
            <Select className="w-36" value={type} onChange={setType} placeholder="All types" options={Object.entries(MODEL_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
            <Select className="w-36" value={status} onChange={setStatus} placeholder="All statuses" options={Object.entries(MODEL_STATUS_LABEL).map(([value, label]) => ({ value, label }))} />
            <Select className="w-36" value={owner} onChange={setOwner} placeholder="All owners" options={owners} />
          </>
        }
        columns={[
          { key: "company", header: "Company", value: (r) => ix.company.get(r.m.companyId)?.name, cell: (r) => <span className="text-ink-2">{ix.company.get(r.m.companyId)?.name}</span> },
          { key: "name", header: "Model", value: (r) => r.m.name, cell: (r) => <div><div className="font-medium">{r.m.name}</div><div className="text-[11px] text-ink-3">{MODEL_TYPE_LABEL[r.m.type]} · {r.m.framework}</div></div> },
          { key: "status", header: "Status", value: (r) => r.m.status, cell: (r) => <ModelStatusBadge s={r.m.status} /> },
          { key: "live", header: "Live", value: (r) => r.lv?.label ?? "", cell: (r) => <span className="font-mono text-[12px]">{r.lv?.label ?? "—"}{r.latest && r.lv && r.latest.id !== r.lv.id && <span className="ml-1 text-ink-3">({r.latest.label} in progress)</span>}</span> },
          { key: "classes", header: "Classes", align: "right", value: (r) => r.lv?.classNames.length ?? r.latest?.classNames.length ?? 0, cell: (r) => r.lv?.classNames.length ?? r.latest?.classNames.length ?? "—" },
          { key: "map", header: "mAP50", align: "right", value: (r) => r.ev?.map50 ?? null, cell: (r) => pct(r.ev?.map50) },
          { key: "delta", header: "vs previous", align: "right", value: (r) => r.cmp?.delta ?? null, cell: (r) => (r.cmp ? <DeltaText d={r.cmp.delta} likeForLike={r.cmp.likeForLike} /> : "—") },
          { key: "evald", header: "Last evaluated", value: (r) => r.last, cell: (r) => <span className={r.last && daysAgo(r.last) > 60 ? "text-warn" : "text-ink-2"}>{fmtDate(r.last)}</span> },
          { key: "cycles", header: "Retrainings", align: "right", value: (r) => r.cycles, cell: (r) => r.cycles },
          { key: "owner", header: "Owner", value: (r) => ix.userName(r.m.ownerId), cell: (r) => ix.userName(r.m.ownerId) },
          { key: "att", header: "", value: (r) => r.attention, hideExport: true, cell: (r) => (r.attention ? <span className="rounded bg-warn-soft px-1.5 text-[11px] font-medium text-warn" title="Needs attention">{r.attention} ⚠</span> : null) },
        ]}
      />
      <p className="mt-2 text-[11px] text-ink-3">* Different test set from the previous version, so the change is not like-for-like.</p>
      {open && <NewModelModal open onClose={() => setOpen(false)} />}
    </div>
  );
}
