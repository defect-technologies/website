/**
 * What the builder is told about a test business with no website. The engine lets a site state only what the brief says and
 * fails a claim it can't find there, so the sample details are written out here instead of being left to the builder.
 */
import { slugify } from "./import";

const SERVES_FOOD = /\b(bakery|bakes?|bistro|brew\w*|burgers?|cafe|cantina|catering|coffee|deli|diner|donuts?|eatery|grill|kitchen|pizz\w+|ramen|restaurant|sushi|tacos?|taqueria|tea|tavern)\b/i;

const MENU = [
  "Menu: soup of the day $8, garden salad $11, roast chicken sandwich $14, roasted vegetable plate $15, chocolate chip cookie $4, coffee $4.",
  "Soup, salads and sandwiches are made fresh each morning. Customers can eat in or call ahead for pickup.",
];

const SERVICES = [
  "Services: first consultation, 30 minutes, free. Standard appointment, 60 minutes, $85. Extended appointment, 90 minutes, $120. Follow-up visit, 30 minutes, $45.",
  "Appointments are booked by phone or email. Customers can cancel free of charge up to 24 hours before.",
];

const PHONE = "(626) 555-0142";
const TYPED_PHONE = /\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;

/** Verify wants every phone number and email of the brief on the site, so a sample one is left out when the note gives its own. */
function sampleContacts(name: string, note: string): string[] {
  return [
    TYPED_PHONE.test(note) ? "" : `Phone: ${PHONE}.`,
    note.includes("@") ? "" : `Email: hello@${slugify(name)}.example.`,
  ].filter(Boolean);
}

export function testBrief(name: string, note: string): string {
  const intro = note
    ? `${note}\n\nThis is a made-up business for testing. The words above come first. Where they leave something out, use the sample details below.`
    : "This is a made-up business for testing.";
  return [
    `${intro} Build a complete, realistic website for a business called ${name}, as you would for a real one. The sample details are its facts, so state them plainly and don't call the business a test on the site.`,
    ...(SERVES_FOOD.test(slugify(name)) ? MENU : SERVICES),
    "Hours: Tuesday to Friday 8 am to 5 pm, Saturday 9 am to 3 pm, closed Sunday and Monday.",
    "Address: 4180 Alderbrook Lane, Pasadena, CA 91101.",
    ...sampleContacts(name, note),
  ].join("\n");
}
