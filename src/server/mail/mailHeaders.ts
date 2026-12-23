import { isAutoReply } from "@/lib/autoReply";

export type Header = { name: string; value: string };

/** What a program sent by itself: a delivery failure, or an automatic reply. "" is mail a person may have written. */
export type AutomaticKind = "bounce" | "auto" | "";

const valueOf = (headers: Header[], name: string) => headers.find((header) => header.name.toLowerCase() === name)?.value.trim().toLowerCase();

const isDelayNotice = (subject: string, from: string) => /delivery status notification \(delay\)|delayed/i.test(subject) && /^(mailer-daemon|postmaster)@/i.test(from);

function isDeliveryReport(headers: Header[]) {
  const type = valueOf(headers, "content-type") ?? "";
  return type.startsWith("multipart/report") && /report-type="?delivery-status/.test(type);
}

function isBounce(headers: Header[], from: string) {
  return valueOf(headers, "x-failed-recipients") !== undefined || isDeliveryReport(headers) || /^mailer-daemon@/i.test(from);
}

function saysAutomatic(headers: Header[]) {
  const submitted = valueOf(headers, "auto-submitted");
  if (submitted !== undefined && submitted !== "no") return true;
  if (/^(auto_reply|bulk|junk)$/.test(valueOf(headers, "precedence") ?? "")) return true;
  return ["x-autoreply", "x-autorespond"].some((name) => valueOf(headers, name) !== undefined);
}

export function automaticKind(headers: Header[], subject: string, from: string): AutomaticKind {
  if (isDelayNotice(subject, from)) return "auto";
  if (isBounce(headers, from)) return "bounce";
  return saysAutomatic(headers) || isAutoReply(subject) ? "auto" : "";
}
