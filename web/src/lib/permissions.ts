// Single source of truth for who may do what. The UI uses it to hide controls;
// the server calls the same function before every write, and the
// database enforces the same matrix with row-level security.
import type { Role, User } from "./types";

export type Action =
  | "view"
  | "export"
  | "request.create"
  | "comment.create"
  | "request.triage"
  | "cycle.approve"
  | "record.write" // companies, models, versions, datasets, batches, evals, deployments, cycles
  | "record.archive"
  | "record.hardDelete"
  | "users.manage"
  | "digest.send";

const MATRIX: Record<Action, Role[]> = {
  view: ["super_admin", "admin", "manager", "viewer"],
  export: ["super_admin", "admin", "manager", "viewer"],
  "request.create": ["super_admin", "admin", "manager", "viewer"],
  "comment.create": ["super_admin", "admin", "manager", "viewer"],
  "request.triage": ["super_admin", "admin"],
  "cycle.approve": ["super_admin"],
  "record.write": ["super_admin", "admin"],
  "record.archive": ["super_admin", "admin"],
  "record.hardDelete": ["super_admin"],
  "users.manage": ["super_admin"],
  "digest.send": ["super_admin"],
};

export function can(user: User | null | undefined, action: Action): boolean {
  if (!user || !user.isActive) return false;
  return MATRIX[action].includes(user.role);
}

export class ForbiddenError extends Error {
  constructor(action: Action) {
    super(`Not allowed: ${action}`);
  }
}

export function authorize(user: User | null | undefined, action: Action) {
  if (!can(user, action)) throw new ForbiddenError(action);
}

export const ALLOWED_DOMAIN = "fieldassist.com";
/** A @fieldassist.com address. Invites (and so Admin / Manager roles) are limited to these. */
export function isWorkEmail(email: string) {
  // Exactly one "@", a plain local part, and the domain itself (no subdomains or look-alikes).
  const e = email.trim().toLowerCase();
  const m = /^([a-z0-9._%+-]+)@([a-z0-9.-]+)$/.exec(e);
  return !!m && m[2] === ALLOWED_DOMAIN && e.length <= 254;
}
