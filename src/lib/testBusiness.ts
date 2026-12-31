/** A made-up business that a founder created to try the whole flow. Its `source` says so. Only a new row gets that mark, and no test loses it. */
export const TEST_SOURCE = "test";

const NAME_LABEL = "Test: ";

export const isTest = ({ source }: { source: string }) => source === TEST_SOURCE;

/** The label is part of the stored name, so every list, card and log that names the business says that it is a test. */
export const testName = (name: string) => `${NAME_LABEL}${name}`;

/** The business as its own website names it, for the builder. */
export function withoutTestLabel<T extends { source: string; businessName: string }>(business: T): T {
  if (!isTest(business) || !business.businessName.startsWith(NAME_LABEL)) return business;
  return { ...business, businessName: business.businessName.slice(NAME_LABEL.length) };
}
