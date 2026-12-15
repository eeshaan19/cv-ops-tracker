import { redirect } from "next/navigation";
import { currentUser } from "@/server/auth";
import { allowedDomainsText } from "@/server/email-policy";
import { LoginForm } from "./form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (await currentUser()) redirect("/");
  const domains = allowedDomainsText();
  const q = (await searchParams).email;
  const defaultEmail = typeof q === "string" ? q.trim().toLowerCase().slice(0, 254) : "";
  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-4">
      <div className="w-full max-w-[380px]">
        <div className="mb-6 flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-ink text-[12px] font-bold text-on-ink">CV</div>
          <div>
            <div className="text-[14px] font-semibold leading-tight">CV Ops Tracker</div>
            <div className="text-[12px] text-ink-3">Model lifecycle</div>
          </div>
        </div>
        <div className="rounded-xl border border-line bg-surface p-6">
          <h1 className="text-[18px] font-semibold">Sign in</h1>
          <p className="mt-1 text-[13px] text-ink-2">{domains ? `Use your ${domains} email.` : "Use your email address."} We&apos;ll send you a one-time code. There is no password.</p>
          <LoginForm defaultEmail={defaultEmail} />
        </div>
      </div>
    </div>
  );
}
