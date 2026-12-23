/** What a business's current website does that the new one doesn't yet, as sentences its owner and a founder read. */
export type OldSiteLoss = { kind: string; name: string };

/** The kinds the builder reports. A booking or ordering page on the old site itself is named by the builder in full. */
const SENTENCES: Record<string, (name: string) => string> = {
  booking: (name) => serviceSentence(name),
  ordering: (name) => serviceSentence(name),
  "email-signup": (name) => (name === "Email signup" ? "The email signup box on your current website." : `The ${name} email signup isn't on your new website yet.`),
  "contact-form": () => "The message form on your current website. Visitors will call or email you instead.",
  "reviews-widget": (name) => `The ${name} reviews box isn't on your new website.`,
  map: (name) => `The ${name} map isn't on your new website.`,
  video: (name) => `Your ${name} video isn't on your new website.`,
  chat: (name) => `The ${name} chat box isn't on your new website.`,
  tracking: (name) => `${name} tracking stops counting when your new website goes live.`,
  document: (name) => `The document called "${name}" isn't on your new website.`,
};

function serviceSentence(name: string) {
  return name.endsWith("on your current website") ? `${name}. It stops working when your domain moves.` : `${name} isn't linked on your new website yet.`;
}

export function lossSentence({ kind, name }: OldSiteLoss): string {
  return Object.hasOwn(SENTENCES, kind) ? SENTENCES[kind](name) : name;
}
