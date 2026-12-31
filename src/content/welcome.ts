/**
 * The welcome page an interested owner gets: what happens after they sign up, what the plan
 * includes, and their questions. Every promise here has to match the Terms and the onboarding
 * docs in defect-tech/02-system.
 */

/** A step is explained by its detail, or ends the list with a few big words. */
export type Step = { title: string } & ({ detail: string } | { finish: string });

/** Where the website goes live: the owner's own domain, or a free defect.tech address when they have none they control. */
export type LaunchAddress = { domain: string | null; freeAddress: string };

function goingLive({ domain, freeAddress }: LaunchAddress): string {
  if (domain) return `We’ll put your website online. Your portal will help you connect ${domain} to it.`;
  return `Your website will be online at ${freeAddress}. You can connect your own domain later from your portal.`;
}

/** The website editor opens at launch, so changes before then come to us by email. */
const ASK_FOR_CHANGES: Step = { title: "Ask for changes", detail: "Email us any small changes you’d like, such as wording or photos, and we will make the changes." };
const GOES_LIVE = "Your website goes live";

/** For someone deciding whether to sign up. Where the website goes live can wait until they have. */
export const STEPS_BEFORE_PAYING: Step[] = [ASK_FOR_CHANGES, { title: GOES_LIVE, finish: "You’re done." }];

/** For someone who has just paid and may have a domain to connect. */
export function stepsAfterPaying(address: LaunchAddress): Step[] {
  return [ASK_FOR_CHANGES, { title: GOES_LIVE, detail: goingLive(address) }];
}

export const whatYouGetHeading = (monthlyPrice: number) => `What you get for $${monthlyPrice} a month`;

export type IncludedKind = "website" | "hosting" | "updates" | "editor" | "report";
export type Included = { kind: IncludedKind; title: string; detail: string };

export const INCLUDED: Included[] = [
  { kind: "website", title: "Your website", detail: "We design your new website for your business." },
  { kind: "hosting", title: "Hosting", detail: "We keep your website online at no extra cost." },
  { kind: "updates", title: "Updates by email", detail: "When you email us small changes like new hours or photos, we usually publish them the same business day." },
  { kind: "editor", title: "Website editor", detail: "You can change your wording, photos, hours or prices yourself, with the option to go back to an earlier version." },
  { kind: "report", title: "Monthly report", detail: "See how often visitors tapped to call, get directions, book or email you." },
];

export const CANCEL_ANYTIME = "There’s no setup fee, and you can cancel anytime from your portal. We’ll keep your website up for at least 30 days after you cancel so you have time to move.";

/** Terms §4.7: the first payment of a first subscription is refunded on request within seven days. A returning client has no guarantee. */
export const GUARANTEE = {
  question: "Not happy in your first week?",
  promise: "Email hello@defect.tech within 7 days of paying and we’ll refund 100% of your payment.",
  afterwards: "Later payments aren’t refunded unless our Terms or the law require it.",
};

export const RETURNING_REFUND_RULE = "Payments aren’t refunded unless our Terms or the law require it.";

/** firstSubscriptionOnly: about the money-back guarantee, which a returning client has already had. */
export type Question = { question: string; answer: string; firstSubscriptionOnly?: boolean };

/** Terms §13.5(b): the website's files are free after twelve months with us, or cost this one-time fee before then. */
export const FILES_BUYOUT_FEE = 948;

const QUESTIONS: Question[] = [
  {
    question: "What if I don’t like something on the new website?",
    answer: "Tell us after you sign up. Changes like that are part of setting up your website. We’ll make them before it goes live.",
  },
  {
    question: "Who owns the website?",
    answer: `Your domain stays registered to you. The words, photos and logo you give us stay yours too. Once you’ve been with us for twelve months, the website’s files are yours at no charge if you leave. If you leave before then, you can buy the files for a one-time fee of $${FILES_BUYOUT_FEE}.`,
  },
  {
    question: "Will connecting my domain affect my email?",
    answer: "No. We only change the domain settings that send visitors to your website. We never touch the ones that deliver your email. We also write down your settings before we change anything.",
  },
  {
    question: "Why not build it myself on Squarespace or Wix?",
    answer: "You could! With a website builder, you design the website and keep it up to date yourself. With us, you never have to open one. We design your website, host it and make the changes you email us.",
  },
  {
    question: "What if I want something bigger, like a new page or an online store?",
    answer: "Email us what you have in mind. Before we start anything, we’ll tell you whether it’s part of your plan.",
  },
  {
    question: "Can I get my money back?",
    answer:
      "Yes, if this is your first time subscribing. Email hello@defect.tech within 7 days of your first payment. We’ll refund that payment in full, then cancel your subscription. After that week, payments aren’t refunded unless our Terms or the law require it.",
    firstSubscriptionOnly: true,
  },
  {
    question: "Can I pay yearly instead?",
    answer: "Yes! Once you’ve signed up, you can switch between monthly and yearly billing from your portal. The price is the same either way.",
  },
  {
    question: "What happens if defect.tech shuts down?",
    answer: "We’d tell you at least 21 days ahead and send you your website’s files at no charge. If you’d paid for a year, we’d refund the full months you hadn’t used.",
  },
];

export function questionsFor({ returning }: { returning: boolean }): Question[] {
  return QUESTIONS.filter((item) => !(returning && item.firstSubscriptionOnly));
}

/** The explainer video, once it's made. The page leaves the section out until then. */
export type WelcomeVideo = { src: string; poster: string; captions: string };

export const WELCOME_VIDEO: WelcomeVideo | null = null;
