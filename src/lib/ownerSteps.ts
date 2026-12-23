/** The steps between an owner's click and their payment, as the activity log names them. The funnel counts them. */
export const OWNER_STEPS = { welcomed: "opened the welcome page", triedToPay: "pressed pay" } as const;
export type OwnerStep = keyof typeof OWNER_STEPS;
