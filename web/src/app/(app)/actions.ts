"use server";

// Server actions for the signed-in app. Each one reads the session from the cookie;
// nothing about the user is taken from the browser.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { can } from "@/lib/permissions";
import type { DB } from "@/lib/types";
import { currentUser, endSession, revokeSessionsOf, SESSION_COOKIE } from "@/server/auth";
import { sendMonthlyDigest } from "@/server/digest-mail";
import { runMutation, snapshotFor } from "@/server/mutate";
import { sendNotices } from "@/server/notify";

type Out = { ok: true; db: DB } | { ok: false; error: string; signedOut?: boolean };
const SIGNED_OUT = { ok: false as const, error: "Your session has ended. Please sign in again.", signedOut: true };

export async function mutateAction(name: string, args: unknown): Promise<Out> {
  const me = await currentUser();
  if (!me) return SIGNED_OUT;
  const r = await runMutation(me, String(name), args);
  if (!r.ok) return r;
  const res = r.result!;
  if (res.revokeSessionsOf && res.revokeSessionsOf !== me.id) await revokeSessionsOf(res.revokeSessionsOf);
  // Sent after the reply; the host keeps the function running until this finishes.
  const notices = res.notices;
  if (notices?.length) after(() => sendNotices(notices).catch((e) => console.error("[notify] failed", e)));
  return { ok: true, db: await snapshotFor(me) };
}

export async function refreshAction(): Promise<Out> {
  const me = await currentUser();
  if (!me) return SIGNED_OUT;
  return { ok: true, db: await snapshotFor(me) };
}

export async function signOutAction() {
  const jar = await cookies();
  await endSession(jar.get(SESSION_COOKIE)?.value);
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}

export async function sendDigestNowAction(month: string): Promise<{ ok: true; sent: number } | { ok: false; error: string }> {
  const me = await currentUser();
  if (!me) return SIGNED_OUT;
  if (!can(me, "digest.send")) return { ok: false, error: "Only Super Admins can send the digest" };
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: "Invalid month" };
  try {
    const sent = await sendMonthlyDigest(month, { actorId: me.id, force: true });
    return { ok: true, sent };
  } catch (e) {
    console.error("[digest] send failed", e);
    return { ok: false, error: "Sending failed. Check the email settings on the server." };
  }
}

/** Admins and Super Admins: list weights files in Azure Blob Storage (read-only). */
export async function scanWeightsAction(force: boolean): Promise<
  { ok: true; scan: import("@/server/blob").BlobScan; configured: true } | { ok: false; error: string; configured?: boolean }
> {
  const me = await currentUser();
  if (!me) return SIGNED_OUT;
  if (!can(me, "record.write")) return { ok: false, error: "Only Admins and Super Admins can view blob storage" };
  const { blobConfigured, scanWeights } = await import("@/server/blob");
  if (!blobConfigured()) return { ok: false, configured: false, error: "Azure Blob Storage is not connected yet." };
  try {
    return { ok: true, configured: true, scan: await scanWeights(force === true) };
  } catch (e) {
    return { ok: false, configured: true, error: (e as Error).message };
  }
}
