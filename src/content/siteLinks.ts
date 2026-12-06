/** Where an owner who has signed up goes to see their website's progress and send changes. */
export const PORTAL_HREF = "/portal";

/** What the link to the portal says: an invitation to sign in, or the portal's name once they're in. */
export const PORTAL_LINK_LABEL = { signedOut: "Sign in", signedIn: "Portal" } as const;

/** Readable by the page, so static pages can tell a signed-in owner apart. It holds no identity; the session cookie does. */
export const PORTAL_SIGNED_IN_HINT = "defect_portal_signed_in";
