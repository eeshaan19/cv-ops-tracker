"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cookieOptions, requestCode, SESSION_COOKIE, verifyCode } from "@/server/auth";

async function clientIp() {
  const h = await headers();
  // Behind a reverse proxy set TRUST_PROXY=true so the real client address is used.
  if (process.env.TRUST_PROXY === "true") {
    const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (fwd) return fwd.slice(0, 64);
  }
  return h.get("x-real-ip")?.slice(0, 64) || "direct";
}

export type LoginState = { step: "email" | "code"; email: string; error?: string; info?: string };

export async function loginAction(prev: LoginState, form: FormData): Promise<LoginState> {
  const intent = String(form.get("intent") ?? "");
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const ip = await clientIp();

  if (intent === "send") {
    const r = await requestCode(email, ip);
    if (!r.ok) return { step: "email", email, error: r.error };
    return {
      step: "code",
      email,
      info: "If this address can sign in, a 6-digit code is on its way. Temporary email addresses are not accepted.",
    };
  }

  if (intent === "verify") {
    const code = String(form.get("code") ?? "").slice(0, 20);
    const ua = (await headers()).get("user-agent") ?? "";
    const r = await verifyCode(email, code, ip, ua);
    if (!r.ok) return { step: "code", email, error: r.error };
    (await cookies()).set(SESSION_COOKIE, r.token, cookieOptions(r.expires));
    redirect("/");
  }

  return { step: "email", email: "" };
}
