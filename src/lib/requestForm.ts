/** The website request form on /start. The browser and the server check it against the same rules. */
import { z } from "zod";
import { ABOUT_LIMIT } from "./inbound";

export type RequestField = "businessName" | "name" | "email" | "website" | "about";

export type RequestErrors = Partial<Record<RequestField, string>>;

/** "sunrisebakery.com" is how people type their address, so the scheme is added for them. */
export function withScheme(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const address = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return address.replace(/^(https?:\/\/[^/?#]*?)\.+(?=$|[/?#:])/i, "$1");
}

/** Words and dots ending in letters, so "none", "joes,com" and a bare IP address are not taken for a website. */
const DOMAIN_NAME = /^([a-z0-9_-]+\.)+([a-z]{2,}|xn--[a-z0-9-]+)$/;

const looksLikeWebsite = (value: string) => {
  try {
    const { username, password, hostname } = new URL(value);
    return !username && !password && DOMAIN_NAME.test(hostname);
  } catch {
    return false;
  }
};

export const RequestInput = z.object({
  businessName: z.string().trim().min(1, "Enter the business's name.").max(200),
  name: z.string().trim().min(1, "Enter your name so we know who to write to.").max(200),
  email: z.string().trim().toLowerCase().max(200).pipe(z.email("Enter an email address like name@example.com.")),
  website: z.string().max(500).transform(withScheme).refine(looksLikeWebsite, "Enter your website's address, like sunrisebakery.com."),
  about: z.string().trim().max(ABOUT_LIMIT, `Keep it under ${ABOUT_LIMIT} characters.`).default(""),
});

export type RequestValues = z.infer<typeof RequestInput>;

/** The form's text fields, without the hidden ones that only the server reads. */
export function requestFields(form: FormData) {
  const text = (field: RequestField) => String(form.get(field) ?? "");
  return { businessName: text("businessName"), name: text("name"), email: text("email"), website: text("website"), about: text("about") };
}

function firstErrorPerField(error: z.ZodError): RequestErrors {
  const errors: RequestErrors = {};
  for (const issue of error.issues) {
    const field = issue.path[0] as RequestField;
    errors[field] ??= issue.message;
  }
  return errors;
}

export type RequestCheck = { ok: true; values: RequestValues } | { ok: false; errors: RequestErrors };

export function checkRequest(form: FormData): RequestCheck {
  const parsed = RequestInput.safeParse(requestFields(form));
  return parsed.success ? { ok: true, values: parsed.data } : { ok: false, errors: firstErrorPerField(parsed.error) };
}
