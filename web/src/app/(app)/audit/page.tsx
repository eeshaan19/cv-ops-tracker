"use client";

import { useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { DataTable } from "@/components/data-table";
import { fmtDate } from "@/lib/dates";

export default function AuditPage() {
  const { db, ix, me } = useStore();
  if (!can(me, "record.write")) return <EmptyState title="Admins only" body="The audit log is visible to Admins and Super Admins." />;
  return (
    <div>
      <PageHeader title="Audit log" description="Every change: who did it and when. The database writes these entries itself, with before and after values. Nobody can edit or delete them." />
      <DataTable
        rows={[...db.audit].reverse()}
        rowKey={(a) => a.id}
        exportName="audit-log"
        defaultSort={{ key: "at", dir: "desc" }}
        columns={[
          { key: "at", header: "Date", value: (a) => a.at, cell: (a) => <span className="text-ink-2">{fmtDate(a.at)}</span> },
          { key: "who", header: "User", value: (a) => ix.userName(a.actorId), cell: (a) => ix.userName(a.actorId) },
          { key: "action", header: "Action", value: (a) => a.action, cell: (a) => <Badge tone={a.action === "rollback" ? "bad" : a.action === "approve" ? "good" : a.action === "archive" ? "warn" : "neutral"} dot={false}>{a.action}</Badge> },
          { key: "entity", header: "Record", value: (a) => a.entity, cell: (a) => <span className="font-mono text-[12px] text-ink-2">{a.entity}</span> },
          { key: "summary", header: "Change", value: (a) => a.summary, cell: (a) => a.summary },
        ]}
      />
    </div>
  );
}
