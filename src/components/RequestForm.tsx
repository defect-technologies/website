"use client";

import { ArrowClockwise, CheckCircle, PaperPlaneTilt } from "@phosphor-icons/react";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { submitRequest, type RequestFormState } from "@/app/start/actions";
import { track } from "@/lib/analytics";
import { ABOUT_LIMIT } from "@/lib/inbound";
import { checkRequest, type RequestErrors, type RequestField } from "@/lib/requestForm";
import { Button } from "./Button";
import { TextAreaField, TextField } from "./admin/fields";
import KnifeStroke from "./admin/KnifeStroke";
import SubmitButton from "./admin/SubmitButton";
import { Card, Notice } from "./admin/ui";
import SpamTrap from "./SpamTrap";

const LAYOUT = "grid items-start gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)]";

const STEPS = ["You tell us about the business", "We build its new website", "We email you the link", "You keep it for $79 a month, or you don't"];

/** The knife stroke marks where the visitor is: on the form while they fill it in, on the build once it's sent. */
function Steps({ current }: { current: number }) {
  return (
    <ol className="flex flex-col gap-1">
      {STEPS.map((step, index) => {
        const here = index === current;
        return (
          <li key={step} aria-current={here ? "step" : undefined} className={`relative isolate flex min-h-11 items-center gap-3 px-3 text-lg ${here ? "text-ink font-semibold" : "text-ink-soft"}`}>
            {here && <KnifeStroke variant={index} className="text-vermilion/30 absolute inset-x-0 inset-y-1 -z-10 h-[calc(100%-0.5rem)] w-full" />}
            <span className="tabular-nums">{index + 1}</span>
            <span>{step}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Sent({ email, onSendAgain }: { email: string; onSendAgain: () => void }) {
  return (
    <Card className="flex flex-col items-start gap-4 p-6 sm:p-8" role="status">
      <CheckCircle size={40} weight="fill" className="text-good" aria-hidden="true" />
      <h2 className="heading-page">Got it</h2>
      <p className="text-ink-soft text-lg text-pretty">
        We&apos;ll build your new website. Then we&apos;ll email the link to <span className="text-ink font-medium wrap-break-word">{email}</span>.
      </p>
      <Button variant="ghost" size="sm" className="-ml-3.5" onClick={onSendAgain}>
        Wrong email? Send it again
      </Button>
    </Card>
  );
}

/** The sent card shows until the visitor asks for the form again, which still holds what they typed. */
function useSentCard(form: RefObject<HTMLFormElement | null>, state: RequestFormState) {
  const [reopened, setReopened] = useState<RequestFormState | null>(null);
  useEffect(() => {
    if (reopened) form.current?.querySelector<HTMLInputElement>("[name='email']")?.focus();
  }, [form, reopened]);
  const email = state.state === "sent" && reopened !== state ? state.email : null;
  return { email, sendAgain: () => setReopened(state) };
}

/** Checked in the browser first, so a mistake never leaves the page. A request that can't reach us keeps the form and says so. */
async function sendRequest(previous: RequestFormState, data: FormData): Promise<RequestFormState> {
  const checked = checkRequest(data);
  if (!checked.ok) return { state: "invalid", errors: checked.errors };
  try {
    const answer = await submitRequest(previous, data);
    if (answer.state === "sent") track("website_requested");
    return answer;
  } catch {
    return { state: "failed" };
  }
}

function useFirstErrorFocus(form: RefObject<HTMLFormElement | null>, state: RequestFormState) {
  useEffect(() => {
    if (state.state === "invalid") form.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
  }, [form, state]);
}

/** Each field that had an error keeps it until its value passes. Fields without one stay quiet until the next send. */
function stillFailing(shown: RequestErrors, fresh: RequestErrors): RequestErrors {
  const fields = Object.keys(shown) as RequestField[];
  return Object.fromEntries(fields.filter((field) => fresh[field]).map((field) => [field, fresh[field]]));
}

function useShownErrors(state: RequestFormState) {
  const [corrected, setCorrected] = useState<{ after: RequestFormState; errors: RequestErrors } | null>(null);
  const submitted = state.state === "invalid" ? state.errors : {};
  const shown = corrected?.after === state ? corrected.errors : submitted;
  const recheck = (form: HTMLFormElement) => {
    if (Object.keys(shown).length === 0) return;
    const checked = checkRequest(new FormData(form));
    setCorrected({ after: state, errors: checked.ok ? {} : stillFailing(shown, checked.errors) });
  };
  return { errors: shown, recheck };
}

function SendFailed({ onRetry, pending }: { onRetry: () => void; pending: boolean }) {
  return (
    <Notice tone="bad">
      <div className="flex flex-col items-start gap-3">
        <p>Your request didn&rsquo;t reach us. Check your connection, then send it again. Everything you typed is still here.</p>
        <Button size="sm" variant="soft" onClick={onRetry} disabled={pending} icon={<ArrowClockwise size={16} weight="bold" aria-hidden="true" />}>
          Send again
        </Button>
      </div>
    </Notice>
  );
}

function RequestFields({ errors }: { errors: RequestErrors }) {
  return (
    <>
      <TextField label="Business name" name="businessName" autoComplete="organization" error={errors.businessName} required />
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="Your name" name="name" autoComplete="name" error={errors.name} required />
        <TextField label="Email" name="email" type="email" autoComplete="email" placeholder="name@example.com" error={errors.email} required />
      </div>
      <TextField
        label="Current website"
        name="website"
        type="url"
        autoComplete="url"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="sunrisebakery.com"
        error={errors.website}
        required
        hint="We redesign existing websites, so we can't take a business that doesn't have one yet."
      />
      <TextAreaField label="Anything we should know? (optional)" name="about" rows={3} maxLength={ABOUT_LIMIT} error={errors.about} />
    </>
  );
}

/** Submitted from code rather than through the form's action, so the time spent on the form can go with it. */
export default function RequestForm() {
  const [state, action, pending] = useActionState(sendRequest, { state: "idle" } as RequestFormState);
  const form = useRef<HTMLFormElement>(null);
  const openedAt = useRef(0);
  const { errors, recheck } = useShownErrors(state);
  useFirstErrorFocus(form, state);
  const sent = useSentCard(form, state);
  useEffect(() => {
    openedAt.current = Date.now();
  }, []);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    data.set("elapsed", String(Date.now() - openedAt.current));
    startTransition(() => action(data));
  };

  return (
    <div className={LAYOUT}>
      <Steps current={sent.email === null ? 0 : 1} />
      {sent.email !== null && <Sent email={sent.email} onSendAgain={sent.sendAgain} />}
      <Card className="p-6 sm:p-8" hidden={sent.email !== null}>
        <form ref={form} onSubmit={submit} onInput={(event) => recheck(event.currentTarget)} noValidate className="relative flex flex-col gap-5">
          <SpamTrap />
          <RequestFields errors={errors} />
          {state.state === "busy" && <Notice tone="bad">We can&apos;t take your request here right now. Email us at hello@defect.tech.</Notice>}
          {state.state === "failed" && <SendFailed pending={pending} onRetry={() => form.current?.requestSubmit()} />}
          <div>
            <SubmitButton variant="solid" pending={pending} icon={<PaperPlaneTilt size={18} weight="bold" aria-hidden="true" />}>
              Send request
            </SubmitButton>
          </div>
        </form>
      </Card>
    </div>
  );
}
