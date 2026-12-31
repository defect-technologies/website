/**
 * Whether a lead's name can be the business's name, mirroring rejection() in core's engine/site_name.py: a place
 * ("Los Angeles, CA"), a page or site word ("Home", "website"), a builder's placeholder ("MySite"), an error page's
 * title, the website's address, a generic service ("Dog Grooming") or a slogan is not a name. Keep the two in step.
 */

const US_STATES = [
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia",
  "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland",
  "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire",
  "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania",
  "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington",
  "west virginia", "wisconsin", "wyoming",
];
const STATE_WORDS = new Set(US_STATES);
const STATE_CODES = new Set(
  "al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc".split(" "),
);
const byLength = (words: Iterable<string>) => [...words].sort((a, b) => b.length - a.length).join("|");
const PLACE_NAMED = new RegExp(`^(?:[a-z][a-z .'&-]*,\\s*){0,2}(?:[a-z][a-z .'-]*,?\\s+)?(?:${byLength(US_STATES)})(?:\\s+\\d{5})?$`);
// State codes count only in capitals ("Alhambra CA"), so "Plug In" or "A Go Go" aren't places.
const PLACE_CODED = new RegExp(`^(?:[A-Za-z][A-Za-z .'&-]*,\\s*){0,2}[A-Za-z][A-Za-z .'-]*,\\s*(?:${byLength([...STATE_CODES].map((code) => code.toUpperCase()))})(?:\\s+\\d{5})?$`);

const SERVICE_WORDS = new Set(`
pet pets dog dogs puppy cat cats grooming groom groomer groomers spa salon salons styling stylist boarding daycare
veterinary vet vets clinic clinics hospital animal animals mobile car cars auto autos automotive detailing detail
detailers wash carwash ceramic coating coatings tint tinting body collision shop shops repair repairs service services
hvac heating cooling air conditioning ac heat furnace furnaces plumbing plumber plumbers electric electrical
electrician electricians roofing roofer roofers landscaping landscaper landscapers lawn care tree trees cleaning
cleaners cleaner maid maids pest control moving movers painting painter painters construction contractor contractors
remodeling handyman restaurant restaurants cafe cafes café coffee tea teahouse bubble boba bakery bakeries bar bars
grill pizza pizzeria sushi ramen taco tacos burger burgers bbq barbecue deli kitchen food foods cuisine eats diner
bistro brewery pub tavern wine beer cocktails breakfast brunch lunch dinner dessert desserts catering gyro gyros
platter platters halal chinese mexican thai italian greek japanese korean indian vietnamese french mediterranean
taiwanese filipino american dental dentist dentists dentistry orthodontics orthodontist chiropractic chiropractor
massage nail nails hair barber barbers barbershop beauty tattoo tattoos piercing piercings studio studios gym fitness
yoga law lawyer lawyers attorney attorneys firm immigration injury accounting tax taxes bookkeeping insurance realty
realtor photography photographer florist flowers appliance appliances transmission transmissions windows doors glass
locksmith smoke vape wholesale distributor distributors store stores market markets boutique gifts jewelry center
supply supplies parts motors installation replacement emergency residential commercial cpa cpas company fire rated
class wedding vendor directory maintenance
`.split(/\s+/).filter(Boolean));
const FILLER_WORDS = new Set(`
the and of in near at for a an to by best top rated toprated local locally operated professional professionals
affordable quality expert experts trusted premium your our number one family owned nyc style authentic fresh modern
new official online order same day hour hours open now
`.split(/\s+/).filter(Boolean));
/** Page titles and the words for a site itself. site_name.py's list, plus the site words a lead was emailed under. */
const GENERIC_PARTS = new Set([
  "home", "main", "welcome", "homepage", "home page", "official site", "official website", "index", "about", "about us",
  "contact", "contact us", "menu", "menus", "order online", "order now", "shop", "shop now", "blog", "services",
  "book now", "book online", "gallery", "locations", "our story", "faq",
  "book appointments", "book appointment", "book an appointment", "appointments", "schedule now",
  "website", "web site", "site", "webpage", "web page", "page", "main page", "landing page", "new website", "test",
  "locally operated", "department",
]);
const PLACEHOLDERS = new Set([
  "my site", "my website", "site title", "my blog", "new site", "untitled", "null", "undefined", "none", "logo", "logos",
  "wix", "squarespace", "wordpress", "godaddy", "shopify", "weebly", "webflow", "lovable", "image", "picture", "photo",
  "brand logo", "just another wordpress site", "your business name", "business name", "company name", "wix.com",
  "squarespace.com", "godaddy.com", "shopify.com", "weebly.com", "wordpress.com", "namecheap", "yelp", "bbb",
  "better business bureau", "state bar of california", "music_artist", "california wedding vendor directory",
  "instagram", "facebook", "meta", "google", "sign in", "log in", "login", "nginx", "welcome to nginx", "apache", "it works",
]);
const ERROR_PAGE = new RegExp(
  "^(?:just a moment|attention required|access denied|checking your (?:request|browser)|sorry, something went wrong|page not found|not found|site not found|project not found|" +
    "403 forbidden|forbidden|error(?:\\s*\\d{3}\\b.*|\\s+page.*)?$|\\d{3}(?:\\s+(?:error|not found|forbidden).*)?$|under construction|coming soon|account suspended|index of\\b|" +
    "this site can.t be reached|the website is currently down|website is currently down|site is currently down|currently down|website expired|domain (?:is )?(?:for sale|parked)|invalid ssl|ssl handshake|cloudflare|" +
    "connectyourdomain|hugedomains|parked|web hosting|sorry, you have been blocked|you have been blocked)",
  "i",
);
const SLOGAN_START = /^(?:your|we|we're|our|welcome|discover|experience|get|let's|lets|where|because|making|bringing|serving|the best|proudly)\s+\S+\s+\S+/i;
const NAME_SUFFIX = /\b(?:inc|llc|ltd|co|corp|pllc|pc|lp)\.?$/i;
const HOSTNAME = /^(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,6}$/;
/** Hosts whose address names the business in its path, and booking or social hosts whose address doesn't name it at all. */
const PATH_NAMED_HOSTS = ["wixsite.com", "linktr.ee", "sites.google.com"];
const NAMELESS_HOSTS = ["squareup.com", "accounts.google.com", "vagaro.com", "booksy.com", "calendly.com", "facebook.com", "instagram.com", "setmore.com", "schedulicity.com", "styleseat.com", "glossgenius.com", "fresha.com"];

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const PLACEHOLDER_LETTERS = new Set([...PLACEHOLDERS].map(letters).filter((squeezed) => squeezed.length > 3));
const comparable = (text: string) => letters(text.replaceAll("&", " and ").replaceAll("+", " and ").trim().replace(/^[ .,]+|[ .,]+$/g, "").replace(NAME_SUFFIX, ""));
const onHost = (host: string, known: string) => host === known || host.endsWith(`.${known}`);

function parsedUrl(website: string): URL | null {
  try {
    return new URL(website.includes("//") ? website : `https://${website}`);
  } catch {
    return null;
  }
}

/** The domain's name part: 'purrrfectpawsgrooming' for www.purrrfectpawsgrooming.com, the path's for a wixsite address. */
function domainLabel(website: string): string {
  const url = parsedUrl(website);
  const host = url?.hostname.toLowerCase() ?? "";
  if (!url || !host || NAMELESS_HOSTS.some((known) => onHost(host, known))) return "";
  if (PATH_NAMED_HOSTS.some((known) => onHost(host, known))) return letters(url.pathname.split("/").find((part) => part && part !== "view") ?? "");
  const parts = host.split(".").filter((part) => part !== "www" && part !== "m");
  if (parts.length === 0) return "";
  return parts[0].length < 4 && parts.length > 1 ? letters(parts.slice(0, 2).join("")) : letters(parts[0]);
}

/** The share of the name's words (3 letters or more) found in the domain label, 0 to 1. */
function domainMatch(name: string, label: string): number {
  if (label && comparable(name) === label) return 1;
  const words = name.split(/[\s&+/-]+/).map(letters).filter((word) => word.length >= 3);
  if (words.length === 0 || !label) return 0;
  return words.filter((word) => label.includes(word) || label.includes(word.replace(/s+$/, ""))).length / words.length;
}

/** 'petgrooming' -> ['pet', 'grooming'] when the word is service words run together, else []. */
function splitServiceWords(word: string): string[] {
  if (word.length < 6 || SERVICE_WORDS.has(word)) return [];
  const best: (string[] | null)[] = [[], ...Array<null>(word.length).fill(null)];
  for (let end = 1; end <= word.length; end += 1) {
    for (let start = Math.max(0, end - 14); start < end; start += 1) {
      const piece = word.slice(start, end);
      const before = best[start];
      if (before && (SERVICE_WORDS.has(piece) || FILLER_WORDS.has(piece))) {
        best[end] = [...before, piece];
        break;
      }
    }
  }
  return best[word.length] ?? [];
}

function wordsOf(text: string): string[] {
  const words = text.toLowerCase().replaceAll("'s", "").split(/[^a-z0-9#']+/).map((word) => word.replace(/^'+|'+$/g, "")).filter(Boolean);
  return words.flatMap((word) => {
    const split = splitServiceWords(word);
    return split.length ? split : [word];
  });
}

/** The places a lead's area names: "Pasadena, CA" gives "pasadena, ca" and "pasadena". */
function placesOf(area: string): Set<string> {
  const lowered = area.trim().toLowerCase();
  return new Set([lowered, lowered.split(",")[0].trim()].filter(Boolean));
}

function isPlace(text: string, places: Set<string>): boolean {
  const spaced = text.split(/\s+/).join(" ").trim().replace(/^[ .,]+|[ .,]+$/g, "");
  const lowered = spaced.toLowerCase();
  if (places.has(lowered)) return true;
  const coded = spaced.match(/^(.+?)\s+([A-Z]{2})$/);
  if (coded && STATE_CODES.has(coded[2].toLowerCase()) && coded[2] !== "MD" && places.has(coded[1].toLowerCase())) return true;
  const placeShaped = PLACE_NAMED.test(lowered) || PLACE_CODED.test(spaced);
  return placeShaped && !wordsOf(lowered).some((word) => SERVICE_WORDS.has(word));
}

/** Only service words, filler and places: 'Dog Grooming', 'Top-Rated HVAC Repair in Los Angeles'. */
function isGeneric(text: string, places: Set<string>): boolean {
  const placeWords = new Set([...places].filter((place) => !place.split(" ").some((word) => SERVICE_WORDS.has(word))).flatMap((place) => place.split(" ")));
  const known = (word: string) => SERVICE_WORDS.has(word) || FILLER_WORDS.has(word) || placeWords.has(word) || STATE_CODES.has(word) || STATE_WORDS.has(word);
  const words = wordsOf(text);
  return words.length > 0 && words.every(known);
}

/** A sentence, not a name: 'Protect. Enhance. Preserve.', 'Open early, leave late!', 'Your pet deserves...'. */
function isSlogan(text: string): boolean {
  const stripped = text.trim();
  const wordCount = stripped.split(/\s+/).length;
  if ((/[!?]$/.test(stripped) && wordCount >= 3) || /[a-z]{3,}\.\s+\S/i.test(stripped)) return true;
  return SLOGAN_START.test(stripped) || wordCount > 6;
}

export type NameProblem = "length" | "page word" | "placeholder" | "error page" | "address" | "place" | "generic service" | "slogan";

/** What a lead knows besides its name: its website, its address in the admin and the area the lead finder searched. */
export type NameContext = { website: string; slug?: string; area?: string };

type Rule = [NameProblem, (name: string, lowered: string, context: NameContext, label: string) => boolean];

const RULES: Rule[] = [
  ["length", (name) => letters(name).length < 2 || name.length > 60],
  ["page word", (_name, lowered) => GENERIC_PARTS.has(lowered)],
  ["placeholder", (_name, lowered) => PLACEHOLDERS.has(lowered) || PLACEHOLDER_LETTERS.has(letters(lowered)) || lowered.includes("website builder")],
  ["error page", (_name, lowered) => ERROR_PAGE.test(lowered)],
  ["address", (name, lowered, { slug }) => HOSTNAME.test(lowered) || (Boolean(slug) && name.trim() === slug)],
  ["place", (name, _lowered, { area = "" }) => isPlace(name, placesOf(area))],
  // A name made of service words can still be the name when it is the domain too (pasadenahvacrepairexpert.info).
  ["generic service", (name, _lowered, { area = "" }, label) => isGeneric(name, placesOf(area)) && domainMatch(name, label) < 0.67],
  ["slogan", (name, _lowered, _context, label) => isSlogan(name) && comparable(name) !== label],
];

/** Why this can't be the business's name, or null when it can. */
export function nameProblem(name: string, context: NameContext): NameProblem | null {
  const lowered = name.toLowerCase().split(/\s+/).join(" ").trim();
  const label = domainLabel(context.website);
  return RULES.find(([, fails]) => fails(name, lowered, context, label))?.[0] ?? null;
}

const SAYS: Record<NameProblem, string> = {
  length: "is too short or too long to be a business's name",
  "page word": "is a page or site word, not the business's name",
  placeholder: "is a website builder's placeholder",
  "error page": "is an error page's title",
  address: "is a web address, not the business's name",
  place: "is a place, not the business",
  "generic service": "only says what the business does",
  slogan: "reads like a slogan",
};

/** What a founder reads when the name stops a send. */
export function nameProblemFix(name: string, problem: NameProblem): string {
  return `"${name}" ${SAYS[problem]}. Write the business's real name in Details.`;
}
