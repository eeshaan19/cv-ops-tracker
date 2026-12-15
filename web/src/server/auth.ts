// Sign-in with a one-time code sent by email. No passwords are stored.
//
//   * Who may sign in is set in email-policy.ts (default @fieldassist.com and @gmail.com,
//     never temporary mail). New people become Viewers on first sign-in; Super Admins
//     grant other roles. SUPER_ADMIN_EMAILS are created as Super Admins.
//   * Every code request and sign-in is written to the server log with the address used.
//   * Codes: 6 digits, stored as an HMAC (never in plain text), valid 10 minutes,
//     single use, at most 5 wrong tries, any new code cancels older ones.
//   * Rate limits: 5 codes per address and 20 per IP in 15 minutes.
//   * The response to "send me a code" is the same whether or not the address can sign
//     in, so it can't be used to find out who has access.
//   * Sessions: random 256-bit token in an httpOnly cookie; only its SHA-256 is stored.
//     Ends after 12 hours idle or 7 days, on sign-out, or when a Super Admin changes
//     the user's role or turns their access off.

import "server-only";
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cache } from "react";
import { cookies } from "next/headers";
import { checkEmail, checkEmailForCode, superAdminEmails } from "./email-policy";
import type { User } from "@/lib/types";
import { withSystem, type Q } from "./db";
import { esc, layoutHtml, mailConfigured, sendMail } from "./mail";
import { isSampleMode } from "./seed";

export const SESSION_COOKIE = "cvops_session";
const CODE_TTL_MIN = 10;
const MAX_ATTEMPTS = 5;
const PER_EMAIL_15M = 5;
const PER_IP_15M = 20;
const IDLE_HOURS = 12;
const ABSOLUTE_DAYS = 7;

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET must be set (at least 32 characters)");
  // Local development: keep a generated secret next to the local database.
  const file = path.join(process.cwd(), ".data", "dev-auth-secret");
  if (!existsSync(file)) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  return readFileSync(file, "utf8").trim();
}

const hmac = (v: string) => createHmac("sha256", secret()).update(v).digest("hex");
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const normalise = (email: string) => email.trim().toLowerCase();

function safeEqualHex(a: string, b: string) {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

async function audit(q: Q, actor: string | null, action: string, entityId: string, summary: string) {
  await q("select audit_event($1, $2, 'auth', $3, $4)", [actor, action, entityId, summary]);
}

export type RequestCodeResult = { ok: true } | { ok: false; error: string };

// Every "send me a code" reply takes at least this long, so the response time does not
// show whether an email was actually sent.
const MIN_REPLY_MS = 1500;

export async function requestCode(rawEmail: string, ip: string): Promise<RequestCodeResult> {
  const started = Date.now();
  try {
    return await requestCodeInner(rawEmail, ip);
  } finally {
    const wait = MIN_REPLY_MS - (Date.now() - started);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
}

async function requestCodeInner(rawEmail: string, ip: string): Promise<RequestCodeResult> {
  const email = normalise(rawEmail);
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(email)) return { ok: false, error: "Enter a valid email address" };

  if (process.env.NODE_ENV === "production" && !mailConfigured()) return { ok: false, error: "Email sending is not set up yet. Contact the administrator." };

  const verdict = await checkEmailForCode(email);
  const outcome = await withSystem(async (q) => {
    const recent = await q<{ by_email: number; by_ip: number }>(
      `select count(*) filter (where email = $1)::int as by_email, count(*) filter (where ip = $2)::int as by_ip
       from login_codes where created_at > now() - interval '15 minutes'`,
      [email, ip],
    );
    if (recent.rows[0].by_email >= PER_EMAIL_15M || recent.rows[0].by_ip >= PER_IP_15M)
      return { ok: false as const, error: "Too many codes requested. Wait 15 minutes and try again." };

    // Record the attempt even when no email goes out, so probing is rate-limited too.
    const allowed = verdict.ok;
    const user = allowed
      ? (await q<{ id: string; is_active: boolean }>("select id, is_active from users where email = $1", [email])).rows[0]
      : undefined;
    const canSignIn = allowed && (!user || user.is_active);
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await q("update login_codes set used_at = now() where email = $1 and used_at is null", [email]);
    await q(
      `insert into login_codes (email, code_hash, expires_at, ip) values ($1, $2, now() + interval '${CODE_TTL_MIN} minutes', $3)`,
      [email, canSignIn ? hmac(`${email}:${code}`) : "refused", ip],
    );
    if (!canSignIn) {
      console.info(`[auth] code refused for ${email} from ${ip}: ${verdict.ok ? "access turned off" : verdict.reason}`);
      return { ok: true as const, send: null };
    }
    console.info(`[auth] code sent to ${email} from ${ip}`);
    return { ok: true as const, send: { code, sample: await isSampleMode(q) } };
  });
  if (!outcome.ok) return outcome;
  if (outcome.send) {
    const { code, sample } = outcome.send;
    // Awaited: serverless hosts may stop the function once it replies. The minimum reply
    // time above keeps sent and refused requests looking the same.
    await sendMail(
      {
        to: [email],
        subject: `${code} is your CV Ops Tracker sign-in code`,
        text: `Your sign-in code is ${code}\n\nIt works once and expires in ${CODE_TTL_MIN} minutes. If you didn't ask for it, ignore this email.`,
        html: layoutHtml(
          "Your sign-in code",
          `<p style="font-size:32px;letter-spacing:6px;font-weight:700;margin:8px 0">${esc(code)}</p>
           <p style="color:#52525b">It works once and expires in ${CODE_TTL_MIN} minutes. If you didn't ask for it, ignore this email.</p>`,
        ),
      },
      { sampleMode: sample },
    ).catch((e) => console.error("[auth] could not send sign-in code", e));
  }
  return { ok: true };
}

export type VerifyResult = { ok: true; token: string; expires: Date } | { ok: false; error: string };
const WRONG = "That code is wrong or has expired. Request a new one if needed.";

export async function verifyCode(rawEmail: string, rawCode: string, ip: string, userAgent: string): Promise<VerifyResult> {
  const email = normalise(rawEmail);
  const code = rawCode.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code) || !checkEmail(email).ok) return { ok: false, error: WRONG };

  return withSystem(async (q) => {
    const row = (
      await q<{ id: number; code_hash: string; attempts: number }>(
        `select id, code_hash, attempts from login_codes
         where email = $1 and used_at is null and expires_at > now()
         order by created_at desc limit 1 for update`,
        [email],
      )
    ).rows[0];
    if (!row || row.code_hash === "refused") return { ok: false, error: WRONG };
    if (row.attempts >= MAX_ATTEMPTS) {
      await q("update login_codes set used_at = now() where id = $1", [row.id]);
      return { ok: false, error: "Too many wrong tries. Request a new code." };
    }
    if (!safeEqualHex(row.code_hash, hmac(`${email}:${code}`))) {
      await q("update login_codes set attempts = attempts + 1 where id = $1", [row.id]);
      await audit(q, null, "sign_in_failed", email, `Wrong sign-in code for ${email}`);
      return { ok: false, error: WRONG };
    }
    await q("update login_codes set used_at = now() where id = $1", [row.id]);

    let user = (await q<{ id: string; is_active: boolean; role: string }>("select id, is_active, role from users where email = $1", [email])).rows[0];
    if (!user) {
      const role = superAdminEmails().includes(email) ? "super_admin" : "viewer";
      const id = `u_${randomBytes(6).toString("hex")}`;
      const name = email.split("@")[0].split(/[._-]/).filter(Boolean).map((p) => p[0].toUpperCase() + p.slice(1)).join(" ") || email;
      await q("select set_config('app.audit_summary', $1, true), set_config('app.audit_action', 'create', true)", [`First sign-in: ${email} joined as ${role}`]);
      await q("insert into users (id, name, email, role, is_active, created_via) values ($1, $2, $3, $4, true, 'self')", [id, name, email, role]);
      user = { id, is_active: true, role };
    }
    if (!user.is_active) return { ok: false, error: "Your access has been turned off. Ask a Super Admin to restore it." };

    const token = randomBytes(32).toString("base64url");
    const expires = new Date(Date.now() + ABSOLUTE_DAYS * 864e5);
    await q(
      "insert into sessions (token_hash, user_id, expires_at, ip, user_agent) values ($1, $2, $3, $4, $5)",
      [sha256(token), user.id, expires.toISOString(), ip, userAgent.slice(0, 300)],
    );
    // Attribute the audit row to the person signing in (only this one update follows).
    await q("select set_config('app.audit_summary', 'Signed in', true), set_config('app.audit_action', 'sign_in', true), set_config('app.user_id', $1, true)", [user.id]);
    await q("update users set last_login_at = now() where id = $1", [user.id]);
    console.info(`[auth] signed in ${email} (${user.role}) from ${ip}`);
    return { ok: true, token, expires };
  });
}

async function readUser(token: string): Promise<User | null> {
  return withSystem(async (q) => {
    const r = (
      await q<{ id: string; name: string; email: string; role: User["role"]; is_active: boolean; created_via: User["createdVia"]; last_login_at: string | null; last_seen_at: string }>(
        `select u.*, s.last_seen_at from sessions s join users u on u.id = s.user_id
         where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()
           and s.last_seen_at > now() - interval '${IDLE_HOURS} hours' and u.is_active`,
        [sha256(token)],
      )
    ).rows[0];
    if (!r) return null;
    if (!checkEmail(r.email).ok) return null; // the allowed domains were narrowed after this session began
    if (Date.now() - Date.parse(r.last_seen_at) > 5 * 60_000)
      await q("update sessions set last_seen_at = now() where token_hash = $1", [sha256(token)]);
    return { id: r.id, name: r.name, email: r.email, role: r.role, isActive: r.is_active, createdVia: r.created_via, lastLoginAt: r.last_login_at };
  });
}

/** The signed-in user for this request, or null. Cached for the duration of one request. */
export const currentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  return readUser(token);
});

export async function endSession(token: string | undefined) {
  if (!token) return;
  await withSystem(async (q) => {
    const r = await q<{ user_id: string }>("update sessions set revoked_at = now() where token_hash = $1 and revoked_at is null returning user_id", [sha256(token)]);
    if (r.rows[0]) await audit(q, r.rows[0].user_id, "sign_out", r.rows[0].user_id, "Signed out");
  });
}

export async function revokeSessionsOf(userId: string) {
  await withSystem((q) => q("update sessions set revoked_at = now() where user_id = $1 and revoked_at is null", [userId]));
}

export function cookieOptions(expires: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires,
  };
}
