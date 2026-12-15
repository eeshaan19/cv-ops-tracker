// Runs one user change end to end:
//   permission check → input validation → transaction as the user (row-level security on)
//   → load → apply domain rule → write changed rows (audited by triggers) → commit
//   → side effects (revoke sessions, send emails).

import "server-only";
import { ZodError } from "zod";
import { todayIST } from "@/lib/constants";
import { can } from "@/lib/permissions";
import type { DB, User } from "@/lib/types";
import { withUser } from "./db";
import { DomainError, MUTATIONS, type MutationName, type Result } from "./domain";
import { loadSnapshot, WriteRefused, writeChanges } from "./tables";

export type MutationOutcome = { ok: true } | { ok: false; error: string };

const WRITE_LOCK = 7342001; // serialises writers; the team is small and writes are quick

export function friendlyDbError(e: unknown): string {
  const err = e as { code?: string; message?: string };
  switch (err.code) {
    case "P0001": // raised by our triggers; messages are written for users
      return err.message ?? "Not allowed";
    case "42501":
      return "You don't have permission to do that";
    case "23505":
      return "That already exists";
    case "23514":
    case "23502":
    case "22P02":
      return "Some values aren't allowed. Check the form and try again.";
    case "23503":
      return "This refers to a record that doesn't exist";
  }
  if (err.message?.includes("row-level security")) return "You don't have permission to do that";
  return "";
}

export async function runMutation(me: User, name: string, args: unknown): Promise<MutationOutcome & { result?: Result }> {
  if (!Object.hasOwn(MUTATIONS, name)) return { ok: false, error: "Unknown action" };
  const def = MUTATIONS[name as MutationName];
  if (!can(me, def.action)) return { ok: false, error: "You don't have permission to do that" };

  const parsed = def.input.safeParse(args);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue?.message && issue.message !== "Required" ? issue.message : "Some fields are missing or invalid" };
  }

  let result: Result | undefined;
  try {
    await withUser(me, async (q) => {
      await q("select pg_advisory_xact_lock($1)", [WRITE_LOCK]);
      const before = await loadSnapshot(q, { withAudit: false });
      const after: DB = structuredClone(before);
      const meNow = after.users.find((u) => u.id === me.id);
      if (!meNow || !meNow.isActive) throw new DomainError("Your access has been turned off");
      result = (def.run as (ctx: unknown, input: unknown) => Result)({ db: after, me: meNow, today: todayIST() }, parsed.data);
      await q(
        `select set_config('app.audit_summary', $1, true), set_config('app.audit_action', $2, true),
                set_config('app.audit_entity', $3, true), set_config('app.audit_entity_id', $4, true)`,
        [result.audit.summary.slice(0, 1000), result.audit.action, result.audit.entity, result.audit.entityId],
      );
      await writeChanges(q, before, after);
    });
  } catch (e) {
    if (e instanceof DomainError || e instanceof WriteRefused) return { ok: false, error: e.message };
    if (e instanceof ZodError) return { ok: false, error: "Some fields are missing or invalid" };
    const msg = friendlyDbError(e);
    if (msg) return { ok: false, error: msg };
    console.error(`[mutation ${name}] failed`, e);
    return { ok: false, error: "Something went wrong. The change was not saved." };
  }
  return { ok: true, result };
}

export async function snapshotFor(me: User): Promise<DB> {
  return withUser(me, (q) => loadSnapshot(q, { withAudit: can(me, "record.write") }));
}
