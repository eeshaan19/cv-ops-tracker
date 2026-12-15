"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { useActions, useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, useMutate } from "@/components/ui";
import { DataTable } from "@/components/data-table";
import { ROLE_LABEL } from "@/lib/constants";
import { fmtDate } from "@/lib/dates";
import type { Role } from "@/lib/types";

const ROLES = Object.entries(ROLE_LABEL).map(([value, label]) => ({ value, label }));

export default function UsersPage() {
  const { db, me } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const [invite, setInvite] = useState(false);
  if (!can(me, "users.manage")) return <EmptyState title="Super Admins only" body="Only Super Admins can manage users and roles." />;
  return (
    <div>
      <PageHeader
        title="Users & Access"
        description="People from the allowed email domains can sign in with an emailed code and become Viewers. Invite @fieldassist.com people here to give them a role; they get an email with a sign-in link."
        actions={<Button variant="primary" onClick={() => setInvite(true)}><UserPlus size={14} /> Invite / pre-assign role</Button>}
      />
      <div className="mb-3 grid gap-3 md:grid-cols-4">
        {(["super_admin", "admin", "manager", "viewer"] as Role[]).map((r) => (
          <Card key={r}>
            <div className="text-[12px] text-ink-3">{ROLE_LABEL[r]}s</div>
            <div className="text-[20px] font-semibold">{db.users.filter((u) => u.role === r && u.isActive).length}</div>
            <div className="mt-1 text-[11px] text-ink-3">
              {r === "super_admin" && "Everything, plus approving retraining and managing users"}
              {r === "admin" && "Create and edit all records, triage requests"}
              {r === "manager" && "View everything, raise requests, receive retraining emails"}
              {r === "viewer" && "View everything, raise requests and comment"}
            </div>
          </Card>
        ))}
      </div>
      <DataTable
        rows={db.users}
        rowKey={(u) => u.id}
        exportName="users"
        columns={[
          { key: "name", header: "Name", value: (u) => u.name, cell: (u) => <div><div className="font-medium">{u.name}{u.id === me.id && <span className="ml-1 text-[11px] text-ink-3">(you)</span>}</div><div className="text-[12px] text-ink-3">{u.email}</div></div> },
          {
            key: "role",
            header: "Role",
            value: (u) => ROLE_LABEL[u.role],
            cell: (u) => <Select className="w-40" value={u.role} disabled={u.id === me.id} onChange={(v) => mutate(a.setUser(u.id, { role: v as Role }), `${u.name} is now ${ROLE_LABEL[v as Role]}. Their sessions are signed out.`)} options={ROLES} />,
          },
          { key: "status", header: "Status", value: (u) => (u.isActive ? "active" : "deactivated"), cell: (u) => (u.isActive ? <Badge tone="good">Active</Badge> : <Badge>Deactivated</Badge>) },
          { key: "via", header: "Joined via", value: (u) => u.createdVia, cell: (u) => <span className="text-ink-2">{u.createdVia === "self" ? "Signed in" : u.createdVia === "invited" ? "Invited" : "Seeded"}</span> },
          { key: "last", header: "Last sign-in", value: (u) => u.lastLoginAt, cell: (u) => <span className="text-ink-2">{fmtDate(u.lastLoginAt)}</span> },
          {
            key: "act",
            header: "",
            hideExport: true,
            cell: (u) =>
              u.id !== me.id && (
                <Button size="sm" variant={u.isActive ? "danger" : "secondary"} onClick={() => mutate(a.setUser(u.id, { isActive: !u.isActive }), u.isActive ? `${u.name} deactivated` : `${u.name} reactivated`)}>
                  {u.isActive ? "Deactivate" : "Reactivate"}
                </Button>
              ),
          },
        ]}
      />
      {invite && <InviteModal onClose={() => setInvite(false)} />}
    </div>
  );
}

function InviteModal({ onClose }: { onClose: () => void }) {
  const a = useActions();
  const mutate = useMutate();
  const [f, setF] = useState({ email: "", name: "", role: "manager" as Role });
  const valid = /^[^@\s]+@fieldassist\.com$/i.test(f.email.trim());
  return (
    <Modal
      open
      onClose={onClose}
      title="Invite / pre-assign role"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} onClick={async () => (await mutate(a.inviteUser(f.email, f.name, f.role), `${f.email} added as ${ROLE_LABEL[f.role]}`)) && onClose()}>Send invite</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Email" required error={f.email && !valid ? "Must be an @fieldassist.com address" : undefined}>
          <Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@fieldassist.com" />
        </Field>
        <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Role" required><Select value={f.role} onChange={(v) => setF({ ...f, role: v as Role })} options={ROLES} /></Field>
        <p className="text-[12px] text-ink-3">They sign in with an emailed code; no password is created. The role applies from their first sign-in.</p>
      </div>
    </Modal>
  );
}
