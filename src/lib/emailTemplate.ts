/** Shared by the server, which sends with it, and the template editor, which previews with it. */

export const PLACEHOLDERS = {
  first_name: "The owner's first name, or \"there\" when we don't know it",
  business: "The business name",
  problem: "The problem on their current site, as the preview builder wrote it",
  link: "The link to their preview",
  price: "The lead's monthly price, 59 or 79",
  offer: "For a lead at $59, the sentence saying our usual price is $79 and they keep $59. Empty at $79",
  builders: "Site builders to name: \"WordPress, Wix and Squarespace\" with theirs first, or \"Wix and Squarespace\" when we don't know theirs",
  sender: "Who the email is from",
  address: "The mailing address CAN-SPAM requires",
} as const;

export type Placeholder = keyof typeof PLACEHOLDERS;

/** Our price. $59 is a limited-time offer some leads get; they keep it for as long as they stay. A $79 lead never hears about it. */
export const REGULAR_MONTHLY_PRICE = 79;

/** Follows the price for a lead on the offer, and is empty for everyone else. */
export function offerSentence(priceArm: number | null): string {
  if (!priceArm || priceArm >= REGULAR_MONTHLY_PRICE) return "";
  return ` Our usual price is $${REGULAR_MONTHLY_PRICE}, but you'll keep $${priceArm} for as long as you stay with us.`;
}
const NAMED_BUILDERS = ["WordPress", "Wix", "Squarespace"];
/** Without their builder, the email names the two that most small-business sites we see are on. */
const UNKNOWN_BUILDERS = "Wix and Squarespace";
const NO_BUILDER = /^(|custom|unknown|custom or unknown|none|no website)$/i;
const AI_BUILDER_PREFIX = /^AI builder:\s*/;
/** "GoDaddy" or "Square Online". The site audit's other labels describe a site instead: "AI-written (chatbot)", "Directory listing (yelp.com)". */
const PRODUCT_NAME = /^[A-Z][\w.]*( [A-Z][\w.]*)*$/;

function ownBuilder(platform: string): string {
  const name = platform.trim().replace(AI_BUILDER_PREFIX, "");
  const known = NAMED_BUILDERS.find((builder) => builder.toLowerCase() === name.toLowerCase());
  if (known) return known;
  return NO_BUILDER.test(name) || !PRODUCT_NAME.test(name) ? "" : name;
}

function listed(names: string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The builders a cold email names, theirs first: a Wix site reads "Wix, WordPress and Squarespace". */
export function buildersPhrase(platform: string): string {
  const own = ownBuilder(platform);
  if (!own) return UNKNOWN_BUILDERS;
  return listed([own, ...NAMED_BUILDERS.filter((name) => name !== own)]);
}

export type TemplateValues = Record<Placeholder, string>;

export type OutreachSettings = {
  subject: string;
  firstEmail: string;
  followUp: string;
  /** To a business that asked us for a website. Sent from hello@defect.tech as the team, so it has no {sender}; it still needs {address} and a way to opt out. */
  requestSubject: string;
  requestEmail: string;
  senderName: string;
  mailingAddress: string;
  dailyLimit: number;
  followUpAfterDays: number;
  /** First emails and follow-ups go out on their own once a founder approves the site on Review. */
  autoSend: boolean;
  /** The booking page defect.tech/call forwards to, where an owner books a call. */
  callLink: string;
};

export const DEFAULT_SETTINGS: OutreachSettings = {
  subject: "A new website for {business}",
  firstEmail: [
    "Hi {first_name},",
    "",
    "I was looking at {business}'s website and noticed {problem}. I made you a new version to show what it could look like: {link}",
    "",
    "If you like it, it's ${price} a month to keep it live, with no setup fee. That covers hosting and everyday updates.{offer} When your hours or prices change, reply to one of our emails and we'll usually have it updated the same business day.",
    "",
    "What do you think?",
    "",
    "Warmly,",
    "{sender}",
    "This is a sales email from Defect Technologies, {address}.",
    "Not interested? Reply \"no thanks\" and we won't email again.",
  ].join("\n"),
  followUp: [
    "Hi {first_name}, just wanted to bump this to the top of your inbox in case it got lost :)",
    "",
    "Here's the new version of {business}'s website again: {link}",
    "",
    "If you'd like anything changed, just tell me. We'll make your changes before it goes live.",
    "",
    "Warmly,",
    "{sender}",
    "This is a sales email from Defect Technologies, {address}.",
    "Not interested? Reply \"no thanks\" and we won't email again.",
  ].join("\n"),
  requestSubject: "The new website for {business}",
  requestEmail: [
    "Hi {first_name}, thanks for asking us to build a website for {business}. Here it is: {link}",
    "",
    "If you like it, it's ${price} a month to keep it live, with no setup fee. That covers hosting and everyday updates.{offer} When your hours or prices change, reply to one of our emails and we'll usually have it updated the same business day.",
    "",
    "Warmly,",
    "The Defect Technologies team",
    "hello@defect.tech",
    "Defect Technologies, {address}",
    "Don't want emails about this? Reply \"no thanks\" and we'll stop.",
  ].join("\n"),
  senderName: "Brendan Giang",
  mailingAddress: "",
  dailyLimit: 10,
  followUpAfterDays: 4,
  autoSend: false,
  callLink: "",
};

export function fillTemplate(template: string, values: Partial<TemplateValues>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name as Placeholder] ?? match);
}

/** Every variable or lone brace in a text. After an email is filled, there should be none. */
export const bracesIn = (text: string): string[] => text.match(/\{[^{}]*\}?|\}/g) ?? [];

/** Braces that are not one of our variables: a misspelt name, a space inside, or one brace alone. */
export const strayBraces = (text: string) => bracesIn(text.replace(/\{(\w+)\}/g, (match, name: string) => (Object.hasOwn(PLACEHOLDERS, name) ? "" : match)));

export type EmailTemplates = Pick<OutreachSettings, "subject" | "firstEmail" | "followUp" | "requestSubject" | "requestEmail">;

const TEMPLATE_NAMES: Record<keyof EmailTemplates, string> = {
  subject: "first subject",
  firstEmail: "first email",
  followUp: "follow-up",
  requestSubject: "subject for a business that asked us",
  requestEmail: "email to a business that asked us",
};

const NEEDS_LINK: (keyof EmailTemplates)[] = ["firstEmail", "followUp", "requestEmail"];

function problemsIn(field: keyof EmailTemplates, text: string): string[] {
  const name = TEMPLATE_NAMES[field];
  const stray = strayBraces(text);
  const problems = stray.length > 0 ? [`The ${name} has a variable that we can't fill: ${stray.join(", ")}`] : [];
  if (NEEDS_LINK.includes(field) && !text.includes("{link}")) problems.push(`Put {link} in the ${name}.`);
  return problems;
}

/** Why these templates, or the ones given of them, can't be saved or sent. */
export function templateProblems(emails: Partial<EmailTemplates>): string[] {
  return (Object.keys(TEMPLATE_NAMES) as (keyof EmailTemplates)[]).flatMap((field) => {
    const text = emails[field];
    return text === undefined ? [] : problemsIn(field, text);
  });
}

/**
 * The preview builder writes the problem as a sentence ("Your site still says
 * © 2019."). The email drops it in after "Hi Maria, ", so it becomes a clause.
 */
export function asClause(problem: string): string {
  const trimmed = problem.trim().replace(/[.!]+$/, "");
  const startsWithAcronymOrI = /^(I\b|[A-Z]{2,})/.test(trimmed);
  return startsWithAcronymOrI ? trimmed : trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

export function templateLines(text: string): string[] {
  return text.split("\n");
}
