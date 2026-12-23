/** A field people never see. The name means nothing to a browser's autofill, which fills "company" by itself. */
export const TRAP_FIELD = "hp_check";

export const filledTrap = (form: FormData) => Boolean(form.get(TRAP_FIELD));
