// Sending email.
//   SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/MAIL_FROM set → real email through that server
//     (for Gmail: smtp.gmail.com, port 587, an App Password — never the account password).
//   Not set, or the installation is in sample mode → nothing is sent; the message is
//     printed to the server console instead (local development only).

import "server-only";

export interface Mail {
  to: string[];
  subject: string;
  text: string;
  html: string;
}

export function mailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

const g = globalThis as unknown as { __cvopsMailer?: Promise<import("nodemailer").Transporter> };

async function transporter() {
  if (!g.__cvopsMailer) {
    g.__cvopsMailer = import("nodemailer").then((nm) =>
      nm.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 587),
        secure: Number(process.env.SMTP_PORT ?? 587) === 465,
        requireTLS: Number(process.env.SMTP_PORT ?? 587) !== 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      }),
    );
  }
  return g.__cvopsMailer;
}

/** Sends each recipient their own copy, so addresses are never shown to each other. */
export async function sendMail(mail: Mail, opts: { sampleMode: boolean }): Promise<void> {
  const to = [...new Set(mail.to.map((t) => t.trim().toLowerCase()).filter(Boolean))];
  if (to.length === 0) return;
  if (opts.sampleMode || !mailConfigured()) {
    if (process.env.NODE_ENV === "production" && !opts.sampleMode) throw new Error("Email is not configured (SMTP_* settings)");
    console.log(
      `\n[dev mail — not sent${opts.sampleMode ? ", sample mode" : ""}]\nTo: ${to.join(", ")}\nSubject: ${mail.subject}\n\n${mail.text}\n[end mail]\n`,
    );
    return;
  }
  const t = await transporter();
  const from = process.env.MAIL_FROM || process.env.SMTP_USER!;
  for (const addr of to) {
    await t.sendMail({ from, to: addr, subject: mail.subject, text: mail.text, html: mail.html });
  }
}

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function appUrl(p = "/") {
  return (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "") + p;
}

/** Simple, readable HTML wrapper. All dynamic values must already be escaped. */
export function layoutHtml(title: string, bodyHtml: string) {
  return `<!doctype html><html><body style="margin:0;background:#f7f7f8;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#18181b">
<div style="max-width:640px;margin:0 auto;padding:24px">
<div style="font-size:12px;color:#71717a;margin-bottom:8px">CV Ops Tracker</div>
<div style="background:#fff;border:1px solid #e7e7e9;border-radius:10px;padding:24px">
<h1 style="font-size:18px;margin:0 0 12px">${title}</h1>
${bodyHtml}
</div>
<div style="font-size:11px;color:#a1a1aa;margin-top:12px">You get this because you have access to the CV Ops Tracker.</div>
</div></body></html>`;
}
