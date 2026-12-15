"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { DataTable } from "@/components/data-table";
import { Badge, Button, PageHeader, pct } from "@/components/ui";
import { NewCompanyModal } from "@/components/forms";
import { fmtDate } from "@/lib/dates";
import { MODEL_TYPE_LABEL } from "@/lib/constants";

export default function CompaniesPage() {
  const { ix, me, db } = useStore();
  const [open, setOpen] = useState(false);
  const rows = ix.companies.map((c) => {
    const models = ix.models.filter((m) => m.companyId === c.id);
    const sku = models.find((m) => m.type === "sku");
    const live = sku ? ix.liveVersion(sku.id) : undefined;
    const ev = live ? ix.versionEval(live.id) : undefined;
    return {
      c,
      models,
      sku,
      live,
      ev,
      skus: db.skus.filter((s) => s.companyId === c.id).length,
      cycles: db.cycles.filter((x) => models.some((m) => m.id === x.modelId)).length,
      open: db.requests.filter((r) => r.status === "open" && models.some((m) => m.id === r.modelId)).length,
    };
  });
  return (
    <div>
      <PageHeader
        title="Companies"
        description="Each client company has one SKU model and, optionally, competition, rack, asset or other models."
        actions={can(me, "record.write") && <Button variant="primary" onClick={() => setOpen(true)}><Plus size={14} /> Add company</Button>}
      />
      <DataTable
        rows={rows}
        rowKey={(r) => r.c.id}
        href={(r) => `/companies/${r.c.id}`}
        exportName="companies"
        defaultSort={{ key: "name", dir: "asc" }}
        columns={[
          { key: "name", header: "Company", value: (r) => r.c.name, cell: (r) => <div><div className="font-medium">{r.c.name}</div><div className="font-mono text-[11px] text-ink-3">ID {r.c.code}</div></div> },
          { key: "status", header: "Status", value: (r) => r.c.status, cell: (r) => <Badge tone={r.c.status === "active" ? "good" : r.c.status === "onboarding" ? "info" : "neutral"}>{r.c.status[0].toUpperCase() + r.c.status.slice(1)}</Badge> },
          { key: "models", header: "Models", value: (r) => r.models.map((m) => MODEL_TYPE_LABEL[m.type]).join(", "), cell: (r) => <span className="text-ink-2">{r.models.map((m) => MODEL_TYPE_LABEL[m.type]).join(", ") || "—"}</span> },
          { key: "live", header: "Live SKU version", value: (r) => r.live?.label ?? "", cell: (r) => <span className="font-mono text-[12px]">{r.live?.label ?? "—"}</span> },
          { key: "skus", header: "SKUs", align: "right", value: (r) => r.skus, cell: (r) => r.skus },
          { key: "map", header: "SKU mAP50", align: "right", value: (r) => r.ev?.map50 ?? null, cell: (r) => pct(r.ev?.map50) },
          { key: "cycles", header: "Retrainings", align: "right", value: (r) => r.cycles, cell: (r) => r.cycles },
          { key: "open", header: "Open requests", align: "right", value: (r) => r.open, cell: (r) => (r.open ? <span className="text-warn">{r.open}</span> : "0") },
          { key: "owner", header: "Owner", value: (r) => ix.userName(r.c.ownerId), cell: (r) => ix.userName(r.c.ownerId) },
          { key: "since", header: "Onboarded", value: (r) => r.c.onboardedAt, cell: (r) => <span className="text-ink-2">{fmtDate(r.c.onboardedAt)}</span> },
        ]}
      />
      {open && <NewCompanyModal open onClose={() => setOpen(false)} />}
    </div>
  );
}
