import type { Appearance, CssFontSource } from "@stripe/stripe-js";

/**
 * Stripe's card fields sit in frames that can't read our stylesheet, so they get the theme's values here. Each one
 * copies a token in globals.css (Stripe takes no var() or rgba() for its colors) and the CONTROL style in
 * admin/fields.tsx, so the card fields look like the email field above them.
 */
const INK = "#17161a";
const INK_SOFT = "#4b4852";
const INK_FAINT = "#65616b";
const SURFACE = "#fbfaf6";
const BAD = "#b42318";
const HAIRLINE = "rgba(23, 22, 26, 0.15)";
const FOCUS_RING = "rgba(23, 22, 26, 0.2)";

export const CHECKOUT_FONTS: CssFontSource[] = [{ cssSrc: "https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" }];

export const CHECKOUT_APPEARANCE: Appearance = {
  theme: "stripe",
  labels: "above",
  disableAnimations: true,
  variables: {
    fontFamily: "Geist, system-ui, sans-serif",
    fontSizeBase: "16px",
    fontWeightNormal: "400",
    fontWeightMedium: "500",
    colorPrimary: INK,
    colorBackground: SURFACE,
    colorText: INK,
    colorTextSecondary: INK_SOFT,
    colorTextPlaceholder: INK_FAINT,
    colorDanger: BAD,
    // --radius-control
    borderRadius: "6px",
    spacingUnit: "4px",
    gridRowSpacing: "20px",
    gridColumnSpacing: "12px",
    iconColor: INK_SOFT,
  },
  rules: {
    ".Label": { fontSize: "14px", fontWeight: "500", color: INK, marginBottom: "6px" },
    ".Input": { border: `1px solid ${HAIRLINE}`, boxShadow: "none", padding: "8px 12px", fontSize: "16px" },
    ".Input:focus": { border: `1px solid ${INK}`, boxShadow: `0 0 0 2px ${FOCUS_RING}`, outline: "none" },
    ".Input--invalid": { border: `1px solid ${BAD}`, boxShadow: "none", color: INK },
    ".Error": { fontSize: "14px", fontWeight: "500" },
    ".Tab": { border: "none", boxShadow: `0 0 0 1px ${HAIRLINE}`, backgroundColor: SURFACE },
    ".Tab:hover": { boxShadow: `0 0 0 1px ${INK_FAINT}` },
    ".Tab--selected": { border: "none", boxShadow: `0 0 0 2px ${INK}`, backgroundColor: SURFACE },
    ".Tab:focus": { boxShadow: `0 0 0 2px ${INK}, 0 0 0 5px ${FOCUS_RING}` },
    ".TabLabel": { fontWeight: "500" },
  },
};
