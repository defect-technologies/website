"use client";

import { ArrowCounterClockwise, CheckCircle, FloppyDisk, PaperPlaneTilt, Warning } from "@phosphor-icons/react";
import { useRef, useState, useTransition } from "react";
import { useFormAction } from "@/hooks/useFormAction";
import { useKeptDraft } from "@/hooks/useKeptDraft";
import { attempt } from "@/lib/attempt";
import { NOTHING_SAVED } from "@/lib/failures";
import { saveEmailsAction, sendTestEmailAction, type SettingResult } from "@/app/admin/(panel)/settings/actions";
import { fillTemplate, PLACEHOLDERS, templateProblems, type EmailTemplates, type OutreachSettings, type Placeholder, type TemplateValues } from "@/lib/emailTemplate";
import { Button } from "../../Button";
import { controlClass, TextField } from "../fields";
import Fold from "../Fold";
import Letter from "../Letter";
import Segmented from "../Segmented";
import SubmitButton from "../SubmitButton";
import { Notice } from "../ui";

type Which = "first" | "follow" | "asked";

const WHICH: { value: Which; label: string }[] = [
  { value: "first", label: "First email" },
  { value: "follow", label: "Follow-up" },
  { value: "asked", label: "Asked us" },
];

const OPT_OUT = /no thanks|unsubscribe|opt out/i;

/** What the law asks of every sales email, checked the way the send checks it: on the text with the address filled in. */
function missingFrom(body: string, address: string): string[] {
  const missing = [];
  const filled = fillTemplate(body, { address });
  if (address.trim() && !filled.includes(address.trim())) missing.push("The mailing address is not in this email. Put {address} in it.");
  if (!OPT_OUT.test(body)) missing.push('This email does not say how to stop the emails. Add a line such as: Reply "no thanks" and we won\'t email again.');
  return missing;
}

/** Everything that would stop the email in view: its variables, its link, and what the law asks. */
function SendCheck({ templates, body, address }: { templates: Partial<EmailTemplates>; body: string; address: string }) {
  const missing = [...templateProblems(templates), ...missingFrom(body, address)];
  if (missing.length === 0) {
    return (
      <p className="text-good flex items-center gap-1.5 text-sm font-medium">
        <CheckCircle size={16} weight="fill" aria-hidden="true" />
        Nothing is missing.
      </p>
    );
  }
  return (
    <ul className="text-warn flex flex-col gap-1 text-sm font-medium">
      {missing.map((problem) => (
        <li key={problem} className="flex items-start gap-1.5">
          <Warning size={16} weight="fill" className="mt-0.5 shrink-0" aria-hidden="true" />
          {problem}
        </li>
      ))}
    </ul>
  );
}

/** The email's text, with a button for each variable that drops it in where the cursor is. */
function Body({ id, value, onChange }: { id: string; value: string; onChange: (next: string) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const insert = (name: Placeholder) => {
    const element = area.current;
    const token = `{${name}}`;
    const start = element?.selectionStart ?? value.length;
    const end = element?.selectionEnd ?? value.length;
    onChange(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + token.length, start + token.length);
    });
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        Text
      </label>
      <textarea ref={area} id={id} value={value} onChange={(event) => onChange(event.target.value)} rows={10} className={`${controlClass} resize-y leading-relaxed`} />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Put a variable in the text">
        {(Object.keys(PLACEHOLDERS) as Placeholder[]).map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => insert(name)}
            aria-label={`Insert {${name}}: ${PLACEHOLDERS[name]}`}
            title={PLACEHOLDERS[name]}
            className="bg-paper-shade hover:bg-ink/10 focus-visible:outline-ink min-h-8 rounded-control px-2 font-mono text-sm focus-visible:outline-2"
          >
            {`{${name}}`}
          </button>
        ))}
      </div>
    </div>
  );
}

function TestButton({ subject, body }: { subject: string; body: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<SettingResult | null>(null);
  const send = () => startTransition(async () => setResult(await attempt(() => sendTestEmailAction({ subject, body }), { ok: false, message: "The test didn't finish. Check your connection and try again." })));
  return (
    <>
      <Button variant="soft" onClick={send} disabled={pending} aria-busy={pending} icon={<PaperPlaneTilt size={18} aria-hidden="true" />}>
        Send me a test
      </Button>
      {result && (
        <Notice tone={result.ok ? "good" : "bad"} className="basis-full">
          {result.message}
        </Notice>
      )}
    </>
  );
}

/** The seven values the form saves, as they are stored. */
function storedEmails({ subject, firstEmail, followUp, requestSubject, requestEmail, senderName, mailingAddress }: OutreachSettings) {
  return { subject, firstEmail, followUp, requestSubject, requestEmail, senderName, mailingAddress };
}

type Field = keyof ReturnType<typeof storedEmails>;

/** The form's values, kept until they are saved. Spaces at either end are not a change, because saving drops them. */
function useEmailDraft(settings: OutreachSettings) {
  const stored = storedEmails(settings);
  const { value: draft, setValue: setDraft, markSent, discard } = useKeptDraft("emails", stored);
  const set = (field: Field) => (next: string) => setDraft({ ...draft, [field]: next });
  const changed = (Object.keys(stored) as Field[]).some((field) => draft[field].trim() !== stored[field].trim());
  return { draft, set, changed, markSent, discard };
}

function Unsaved({ onDiscard }: { onDiscard: () => void }) {
  return (
    <>
      <span className="text-warn text-sm font-medium">Not saved yet</span>
      <Button variant="ghost" onClick={onDiscard} icon={<ArrowCounterClockwise size={18} aria-hidden="true" />}>
        Use the saved text
      </Button>
    </>
  );
}

type Props = { settings: OutreachSettings; sample: TemplateValues; sampleName: string };

/**
 * The three emails the admin writes from a template: the first email, the follow-up, and the one to a business that
 * asked us. One of them shows at a time, and Save keeps all three with the sender's name and address.
 */
export default function EmailsEditor({ settings, sample, sampleName }: Props) {
  const [state, action] = useFormAction(saveEmailsAction, { ok: false, message: "" } as SettingResult, () => ({ ok: false, message: NOTHING_SAVED }));
  const [which, setWhich] = useState<Which>("first");
  const { draft, set, changed, markSent, discard } = useEmailDraft(settings);
  const { subject, firstEmail, followUp, requestSubject, requestEmail, senderName, mailingAddress: address } = draft;
  const values = { ...sample, sender: senderName, address: address || "{address}" };

  const EMAIL = {
    first: { when: "It goes out after a site is approved.", subject, setSubject: set("subject"), body: firstEmail, setBody: set("firstEmail"), templates: { subject, firstEmail } },
    follow: { when: `It goes out ${settings.followUpAfterDays} days after the first email, if they did not reply. Its subject is the first subject with "Re:".`, subject: `Re: ${subject}`, setSubject: null, body: followUp, setBody: set("followUp"), templates: { followUp } },
    asked: { when: "It goes out from hello@defect.tech to a business that asked us, after its site is approved.", subject: requestSubject, setSubject: set("requestSubject"), body: requestEmail, setBody: set("requestEmail"), templates: { requestSubject, requestEmail } },
  }[which];

  return (
    <form action={action} onSubmit={markSent} className="flex max-w-2xl flex-col gap-5">
      {/* Every email is saved together, so the two that don't show still go with the form. */}
      <input type="hidden" name="subject" value={subject} />
      <input type="hidden" name="firstEmail" value={firstEmail} />
      <input type="hidden" name="followUp" value={followUp} />
      <input type="hidden" name="requestSubject" value={requestSubject} />
      <input type="hidden" name="requestEmail" value={requestEmail} />

      <div className="flex flex-col gap-2">
        <Segmented label="Which email" options={WHICH} value={which} onChange={setWhich} />
        <p className="text-ink-soft text-sm text-pretty">{EMAIL.when}</p>
      </div>
      <TextField label="Subject" id="email-subject" value={EMAIL.subject} readOnly={!EMAIL.setSubject} onChange={(event) => EMAIL.setSubject?.(event.target.value)} className={EMAIL.setSubject ? "" : "text-ink-soft bg-paper-shade/50"} />
      <Body id="email-body" value={EMAIL.body} onChange={EMAIL.setBody} />
      <SendCheck templates={EMAIL.templates} body={EMAIL.body} address={address} />
      <Fold title={`Preview as ${sampleName} gets it`}>
        <Letter subject={fillTemplate(EMAIL.subject, values)} template={EMAIL.body} values={values} />
      </Fold>

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Sender name" name="senderName" value={senderName} onChange={(event) => set("senderName")(event.target.value)} required />
        <TextField label="Mailing address" name="mailingAddress" value={address} onChange={(event) => set("mailingAddress")(event.target.value)} />
      </div>
      {state.message && <Notice tone={state.ok ? "good" : "bad"}>{state.message}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton variant="solid" icon={<FloppyDisk size={18} aria-hidden="true" />}>
          Save
        </SubmitButton>
        <TestButton subject={EMAIL.subject} body={EMAIL.body} />
        {changed && <Unsaved onDiscard={discard} />}
      </div>
    </form>
  );
}
