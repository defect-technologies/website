/** Buttons that send mail or move money render no way to submit until a founder has been asked. */
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement, type ComponentType, type ReactElement } from "react";
import * as reactDom from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";

const action = async () => ({ ok: true });
let formPending = false;
mock.module("react-dom", { namedExports: { ...reactDom, useFormStatus: () => ({ pending: formPending }) } });
mock.module("next/link", { defaultExport: "a" });
mock.module("next/navigation", { namedExports: { useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => "", unstable_rethrow: () => {} } });
mock.module("../../app/admin/(panel)/money/actions", { namedExports: { settleMonthAction: action } });
mock.module("../../app/admin/(panel)/messages/actions", { namedExports: { replyAction: action } });
mock.module("../../app/admin/(panel)/pipeline/actions", { namedExports: { addNoteAction: action, confirmNameAction: action, passAction: action } });
mock.module("../../app/admin/(panel)/outreachActions", { namedExports: { discardDraft: action, saveDraft: action, sendFromQueue: action } });

const render = <Props extends object>(component: ComponentType<Props>, props: Props) => renderToStaticMarkup(createElement(component, props));
const submits = (markup: string) => markup.match(/type="submit"/g)?.length ?? 0;

test("a disabled submit button stays disabled while its own form is idle", async () => {
  const { default: SubmitButton } = await import("./SubmitButton");
  assert.match(render(SubmitButton, { pending: true, disabled: false }), /disabled=""/);
});

test("a confirm button first shows only its trigger", async () => {
  const { default: ConfirmSubmit } = await import("./ConfirmSubmit");
  const markup = render(ConfirmSubmit, { trigger: "Revoke", question: "Revoke it?", confirmLabel: "Revoke it" });
  assert.equal(submits(markup), 0);
  assert.doesNotMatch(markup, /Revoke it/);
});

test("marking a Zelle asks before it records", async () => {
  const { default: SettleCard } = await import("./SettleCard");
  const balance = { month: "2026-09", totalCents: 1000, paidCents: {}, sent: [], owed: { from: "boris.nezlobin@gmail.com", to: "brendan@g.studio", amountCents: 500 } };
  const markup = render(SettleCard, { balance, isDue: true });
  assert.match(markup, /Mark sent by Zelle/);
  assert.equal(submits(markup), 0);
});

test("the write box starts as a note, and an email is its own mode that asks first", async () => {
  const { default: WriteBox } = await import("./pipeline/WriteBox");
  const note = render(WriteBox, { businessId: "1", emailTo: "owner@shop.example", emailFrom: null });
  assert.match(note, /Save note/);
  assert.doesNotMatch(note, /Send email/);
  const email = render(WriteBox, { businessId: "1", emailTo: "owner@shop.example", emailFrom: null, startAs: "email" as const });
  assert.match(email, /To owner@shop\.example/);
  assert.equal(submits(email), 0);
});

test("an email card passes on a business, and offers to confirm its name", async () => {
  const { default: QueueCard } = await import("./QueueCard");
  const nameToConfirm = 'Check that "Shop" is the business\'s real name.';
  const business = { id: "1", businessName: "Shop", email: "owner@shop.example", priceArm: 59, emailProblem: "", problemSummary: "old", emailDraft: null, previewUrl: "" };
  const props = { business, kind: "first" as const, subject: "Hi", template: "Hi", values: {}, blockers: [nameToConfirm], editBlockers: [], nameToConfirm, limitReached: false, plain: true };
  const markup = render(QueueCard as unknown as ComponentType<typeof props>, props);
  assert.match(markup, /Pass on this business/);
  assert.match(markup, /This name is right/);
  assert.doesNotMatch(markup, />Skip</);
});

const question = async (props: object) => {
  const { ConfirmQuestion } = await import("./ConfirmSubmit");
  return render(ConfirmQuestion as ComponentType<object>, { trigger: "Delete and block", question: "Sure?", confirmLabel: "Block it", cancelLabel: "Keep", onCancel() {}, ...props });
};
const buttonsIn = (markup: string) => markup.match(/<button[^>]*>.*?<\/button>/g) ?? [];

test("the way out is as wide as the trigger it replaces", async () => {
  const [keep = ""] = buttonsIn(await question({}));
  assert.match(keep, /invisible[^>]*>Delete and block<\/span>/);
  assert.match(keep, />Keep<\/span>/);
});

test("at the end of a row the way out opens on the right and the two buttons never stack", async () => {
  const markup = await question({ align: "end" });
  assert.match(markup, /flex-row-reverse/);
  assert.doesNotMatch(markup, /flex-wrap/);
});

test("a row button asks with its way out at the end of the row", async () => {
  const { default: ConfirmRowButton } = await import("./ConfirmRowButton");
  const element = ConfirmRowButton({ action: async () => {}, id: "1", label: "Stop hosting", confirmLabel: "Stop" }) as ReactElement<{ align?: string }>;
  assert.equal(element.props.align, "end");
});

test("the way out is off while the confirmed submit runs", async () => {
  formPending = true;
  const [keep = ""] = buttonsIn(await question({}));
  formPending = false;
  assert.match(keep, /disabled=""/);
});
