"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "./actions";

const field = "h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-[14px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/20";
const primary = "h-9 w-full rounded-md bg-ink text-[13px] font-medium text-on-ink hover:bg-ink/90 disabled:opacity-60";

export function LoginForm({ defaultEmail = "" }: { defaultEmail?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, { step: "email", email: defaultEmail });

  return (
    <div className="mt-5">
      {state.step === "email" ? (
        <form action={action} className="space-y-3">
          <input type="hidden" name="intent" value="send" />
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-ink-2">Work email</span>
            <input name="email" type="email" required autoComplete="email" autoFocus defaultValue={state.email} placeholder="you@example.com" className={field} />
          </label>
          {state.error && <p className="text-[12px] text-bad" role="alert">{state.error}</p>}
          <button className={primary} disabled={pending}>{pending ? "Sending…" : "Send code"}</button>
        </form>
      ) : (
        <form action={action} className="space-y-3">
          <input type="hidden" name="email" value={state.email} />
          {state.info && <p className="rounded-md bg-accent-soft px-3 py-2 text-[12px] text-ink-2">{state.info}</p>}
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-ink-2">Code sent to {state.email}</span>
            <input
              name="code" inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength={7} required autoComplete="one-time-code" autoFocus
              placeholder="123456" className={field + " tnum tracking-[0.3em]"}
            />
          </label>
          {state.error && <p className="text-[12px] text-bad" role="alert">{state.error}</p>}
          <button name="intent" value="verify" className={primary} disabled={pending}>{pending ? "Checking…" : "Sign in"}</button>
          <button type="submit" name="intent" value="send" formNoValidate className="w-full text-[12px] text-ink-3 hover:text-ink">
            Send a new code
          </button>
        </form>
      )}
    </div>
  );
}
