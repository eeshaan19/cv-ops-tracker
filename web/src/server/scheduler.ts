// In-process scheduler started from instrumentation.ts. Every hour it checks whether
// last month's digest has gone out; from 09:00 IST on the 1st it sends it once. If the
// server was down on the 1st, it catches up the next time it runs.
// Off unless DIGEST_SCHEDULE=on. Planned for the next version; serverless hosts (Vercel)
// will need a cron job instead of this in-process timer.

import "server-only";
import { todayIST } from "@/lib/constants";
import { sendMonthlyDigest } from "./digest-mail";

const g = globalThis as unknown as { __cvopsScheduler?: boolean };

function istHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(now));
}

function previousMonth(today: string) {
  const [y, m] = today.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export async function tick() {
  const today = todayIST();
  if (today.slice(8, 10) === "01" && istHour() < 9) return;
  const month = previousMonth(today);
  try {
    const n = await sendMonthlyDigest(month, { actorId: null, force: false });
    if (n) console.log(`[scheduler] sent ${month} digest to ${n} users`);
  } catch (e) {
    console.error("[scheduler] digest failed; will retry next hour", e);
  }
}

export function startScheduler() {
  if (g.__cvopsScheduler || process.env.DIGEST_SCHEDULE !== "on") return;
  g.__cvopsScheduler = true;
  setTimeout(() => void tick(), 60_000);
  setInterval(() => void tick(), 60 * 60_000).unref?.();
}
