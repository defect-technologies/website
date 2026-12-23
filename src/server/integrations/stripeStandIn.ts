/** Stands in for Stripe in tests: the two monthly prices, and one welcome checkout that a test can complete. */
type Session = { id: string; status: string; client_reference_id: string; customer: string; subscription: { id: string; created: number }; amount_total: number; customer_details: { email: string }; metadata: Record<string, string> };

export function stripeStandIn() {
  const sessionId = "cs_test_standin";
  const prices = [59, 79].map((dollars) => ({ id: `price_${dollars}`, unit_amount: dollars * 100, recurring: { interval: "month" } }));
  const sent: Record<string, string>[] = [];
  let session: Session | null = null;

  function createSession(form: Record<string, string>) {
    const dollars = prices.find((price) => price.id === form["line_items[0][price]"])!.unit_amount;
    session = { id: sessionId, status: "open", client_reference_id: form.client_reference_id, customer: "cus_1", subscription: { id: "sub_1", created: Math.floor(Date.now() / 1000) }, amount_total: dollars, customer_details: { email: "" }, metadata: {} };
    return Response.json({ client_secret: "secret" });
  }

  function update(form: Record<string, string>) {
    for (const [name, value] of Object.entries(form)) session!.metadata[name.slice("metadata[".length, -1)] = value;
    return Response.json({});
  }

  async function fetch(url: URL, init?: RequestInit): Promise<Response> {
    if (url.pathname.endsWith("/prices")) return Response.json({ data: prices });
    const form = Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));
    if (init?.method === "POST") sent.push(form);
    if (url.pathname.endsWith("/checkout/sessions")) return init?.method === "POST" ? createSession(form) : Response.json({ data: session?.status === "complete" ? [session] : [], has_more: false });
    if (url.pathname.endsWith(`/checkout/sessions/${sessionId}`) && session) return init?.method === "POST" ? update(form) : Response.json(session);
    return Response.json({ error: { message: "Not found" } }, { status: 404 });
  }

  return {
    sessionId,
    sent,
    fetch,
    session: () => session,
    completeCheckout(email: string) {
      session!.status = "complete";
      session!.customer_details.email = email;
    },
  };
}
