// Who may sign in, by email address.
//
//   ALLOWED_EMAIL_DOMAINS  comma-separated domains, default "fieldassist.com,gmail.com".
//                          "*" allows any real mail domain (one with MX records).
//   BLOCKED_EMAIL_DOMAINS  extra domains to refuse, added to the built-in list of
//                          temporary / disposable mail services below.
//   SUPER_ADMIN_EMAILS     always allowed, whatever the domain list says.
//
// Rules for every address: one plain "@", no look-alike subdomains (a domain must match
// exactly), never a disposable domain, and no "+tag" aliases on public mail providers
// (so one person cannot create many accounts from one inbox).

import "server-only";
import { resolveMx } from "node:dns/promises";

const DEFAULT_DOMAINS = "fieldassist.com,gmail.com";
const PUBLIC_PROVIDERS = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "proton.me", "protonmail.com"]);

// Common temporary-inbox services. Not exhaustive; add more with BLOCKED_EMAIL_DOMAINS.
const DISPOSABLE = new Set(
  `10minutemail.com 10minutemail.net 20minutemail.com 33mail.com anonaddy.com burnermail.io byom.de
  discard.email dispostable.com dropmail.me emailondeck.com emailfake.com fakeinbox.com fakemail.net
  getairmail.com getnada.com guerrillamail.biz guerrillamail.com guerrillamail.de guerrillamail.info
  guerrillamail.net guerrillamail.org guerrillamailblock.com harakirimail.com inboxbear.com
  inboxkitten.com mail.tm mail7.io maildrop.cc mailcatch.com mailinator.com mailinator.net
  mailinator2.com mailnesia.com mailpoof.com mailsac.com mintemail.com moakt.com mohmal.com
  mytemp.email mytrashmail.com nada.email sharklasers.com spam4.me spambox.us spamgourmet.com
  temp-mail.io temp-mail.org tempail.com tempinbox.com tempmail.com tempmail.dev tempmail.net
  tempmailo.com tempr.email throwawaymail.com trash-mail.com trashmail.com trashmail.de trashmail.net
  tmail.ws tmpmail.net tmpmail.org yopmail.com yopmail.fr yopmail.net emailtemporanea.net
  minuteinbox.com tempmailaddress.com fakemailgenerator.com luxusmail.org gmailnator.com
  emailnator.com smailpro.com 1secmail.com 1secmail.net 1secmail.org`.split(/\s+/).filter(Boolean),
);

export function superAdminEmails(): string[] {
  return (process.env.SUPER_ADMIN_EMAILS ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function list(v: string | undefined) {
  return (v ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export function signInDomains(): string[] | "*" {
  const d = list(process.env.ALLOWED_EMAIL_DOMAINS ?? DEFAULT_DOMAINS);
  return d.includes("*") ? "*" : d.length ? d : list(DEFAULT_DOMAINS);
}

function parse(email: string) {
  const e = email.trim().toLowerCase();
  const m = /^([a-z0-9._%+-]{1,64})@((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})$/.exec(e);
  return m && e.length <= 254 ? { email: e, local: m[1], domain: m[2] } : null;
}

export const isEmailAddress = (email: string) => parse(email) !== null;

export function isDisposable(domain: string) {
  const blocked = new Set([...DISPOSABLE, ...list(process.env.BLOCKED_EMAIL_DOMAINS)]);
  // Also catch subdomains of a blocked service (x.mailinator.com).
  return [...blocked].some((b) => domain === b || domain.endsWith(`.${b}`));
}

export type Verdict = { ok: true } | { ok: false; reason: string };

/** Policy check without network lookups. Used on every sign-in and every page load. */
export function checkEmail(email: string): Verdict {
  const p = parse(email);
  if (!p) return { ok: false, reason: "invalid address" };
  if (superAdminEmails().includes(p.email)) return { ok: true };
  if (isDisposable(p.domain)) return { ok: false, reason: "temporary mail domain" };
  if (PUBLIC_PROVIDERS.has(p.domain) && p.local.includes("+")) return { ok: false, reason: "+alias on public provider" };
  const domains = signInDomains();
  if (domains !== "*" && !domains.includes(p.domain)) return { ok: false, reason: "domain not allowed" };
  return { ok: true };
}

/** Full check before sending a code. When any domain is allowed, the domain must also receive mail. */
export async function checkEmailForCode(email: string): Promise<Verdict> {
  const v = checkEmail(email);
  if (!v.ok || signInDomains() !== "*") return v;
  const domain = email.trim().toLowerCase().split("@")[1];
  try {
    const mx = await Promise.race([resolveMx(domain), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000))]);
    return mx.length ? { ok: true } : { ok: false, reason: "domain has no mail server" };
  } catch {
    return { ok: false, reason: "domain has no mail server" };
  }
}

/** Human wording for the sign-in page, e.g. "@fieldassist.com or @gmail.com". */
export function allowedDomainsText(): string | null {
  const d = signInDomains();
  if (d === "*") return null;
  const at = d.map((x) => `@${x}`);
  return at.length > 1 ? `${at.slice(0, -1).join(", ")} or ${at.at(-1)}` : at[0];
}
