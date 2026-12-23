"use client";

import { Key } from "@phosphor-icons/react";
import { useFormAction } from "@/hooks/useFormAction";
import { createBotKeyAction, type CreateKeyState } from "@/app/admin/(panel)/setup/bots/actions";
import { keyHome, type Bot } from "@/lib/bots";
import CopyCommand from "./CopyCommand";
import { TextField } from "./fields";
import SubmitButton from "./SubmitButton";
import { Notice } from "./ui";

function NewKey({ value, bot }: { value: string; bot: Bot }) {
  const home = keyHome(bot);
  return (
    <div className="flex flex-col gap-3">
      <Notice tone="warn">
        Add this to {home.where} now, named <code className="font-mono">{home.env}</code>. It won&apos;t be shown again.
      </Notice>
      <CopyCommand command={value} label="Copy key" />
    </div>
  );
}

export default function CreateBotKeyForm({ bot }: { bot: Bot }) {
  const [state, action] = useFormAction(createBotKeyAction, { key: "", bot, error: "" } as CreateKeyState, (previous) => ({ ...previous, error: "The key wasn't made. Check your connection and try again." }));
  if (state.key) return <NewKey value={state.key} bot={bot} />;
  return (
    <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <input type="hidden" name="bot" value={bot} />
      <div className="flex-1">
        <TextField label="Key name" name="name" defaultValue={bot === "runner" ? "Ubuntu runner" : "Grok Bot"} required maxLength={60} id={`key-name-${bot}`} />
      </div>
      <SubmitButton icon={<Key size={18} aria-hidden="true" />}>Create key</SubmitButton>
      {state.error && <Notice tone="bad">{state.error}</Notice>}
    </form>
  );
}
