import { GUARANTEE, RETURNING_REFUND_RULE } from "@/content/welcome";
import LinkedText from "./LinkedText";

/** The refund rule has to be on the page before anyone pays. This is the one place the welcome page states it by the price. */
export function Guarantee() {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="heading-card text-ink">{GUARANTEE.question}</h3>
      <p className="text-ink text-lg text-pretty">
        <LinkedText>{GUARANTEE.promise}</LinkedText>
      </p>
      <p className="text-ink-soft text-sm text-pretty">
        <LinkedText>{GUARANTEE.afterwards}</LinkedText>
      </p>
    </div>
  );
}

export function ReturningRefundRule() {
  return (
    <p className="text-ink-soft text-sm text-pretty">
      <LinkedText>{RETURNING_REFUND_RULE}</LinkedText>
    </p>
  );
}
