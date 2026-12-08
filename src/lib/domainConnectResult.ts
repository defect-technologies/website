/** What came of sending an owner to their DNS provider to approve their records, as the portal tells them. */
export const CONNECT_RESULTS = ["sent", "partial", "denied", "wrong-account", "failed"] as const;
export type ConnectResult = (typeof CONNECT_RESULTS)[number];

const PORKBUN_STATUS: Record<string, ConnectResult> = { applied: "sent", partial: "partial", denied: "denied" };
const ERRORS: Record<string, ConnectResult> = { access_denied: "denied", domain_not_in_account: "wrong-account" };

/**
 * The callback's parameters as a result. Porkbun sends `status`; Domain Connect providers send only `error`, and
 * nothing at all when the owner approved.
 */
export function connectResultOf(params: { status?: string; error?: string }): ConnectResult {
  if (params.status && PORKBUN_STATUS[params.status]) return PORKBUN_STATUS[params.status];
  if (params.error) return ERRORS[params.error] ?? "failed";
  return params.status ? "failed" : "sent";
}

export const isConnectResult = (value: string | undefined): value is ConnectResult => (CONNECT_RESULTS as readonly string[]).includes(value ?? "");
