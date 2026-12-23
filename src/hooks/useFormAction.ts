import { useActionState } from "react";
import { attempt } from "@/lib/attempt";

export type Typed = Record<string, string>;

/** useActionState for a form whose action may not come back: `failed` is the state shown then, with what was typed. */
export function useFormAction<State>(action: (previous: State, form: FormData) => Promise<State>, initial: State, failed: (previous: State, typed: Typed) => State) {
  return useActionState(
    (previous: State, form: FormData) => attempt(() => action(previous, form), failed(previous, Object.fromEntries(form) as Typed)),
    initial as Awaited<State>,
  );
}
