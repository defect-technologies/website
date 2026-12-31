/**
 * How an owner changes their domain's settings at each company that holds more than 1% of our leads' domains
 * (counted 2026-12-31: these twelve hold 78% of them). The steps follow each company's own help pages.
 */

export type DnsGuide = {
  /** Where they sign in. */
  signIn: string;
  /** From signing in to the domain's settings. */
  open: string;
  remove: string;
  add: string;
  /** What to type as the name of the bare domain's setting, where it isn't @. */
  rootName?: string;
  /** Cloudflare answers for a website with its own addresses, so the old settings we can look up aren't the ones listed there. */
  hidesOldValues?: boolean;
  note?: string;
};

const LEAVE_BLANK = "leave blank";

const squarespace: DnsGuide = {
  signIn: "https://account.squarespace.com/domains",
  open: "Choose {domain}, then DNS, then DNS settings.",
  remove: "If there's a Squarespace Defaults section, click its trash can. Then delete any of these you see under Custom Records.",
  add: "Under Custom Records, click Add record for each of these, then Save.",
};

const GUIDES: Record<string, DnsGuide> = {
  GoDaddy: {
    signIn: "https://dcc.godaddy.com/control/portfolio",
    open: "Choose {domain}, then the DNS tab.",
    remove: "Click Delete beside each of these. An A setting may say WebsiteBuilder Site where you'd expect a number. Delete that too.",
    add: "Click Add New Record for each of these, then Save.",
    note: "GoDaddy may send you a code to confirm it's you. If it won't let you delete a setting, turn off forwarding for the domain and try again.",
  },
  Cloudflare: {
    signIn: "https://dash.cloudflare.com",
    open: "Choose {domain}, then DNS, then Records.",
    remove: "Find every A, AAAA or CNAME setting named {domain} or www. Click Edit on each one, then Delete.",
    add: "Click Add record for each of these. Turn off the orange cloud so it says DNS only, then Save.",
    hidesOldValues: true,
  },
  Wix: {
    signIn: "https://manage.wix.com/account/domains",
    open: "Click the menu beside {domain}, then Manage DNS Records.",
    remove: "Click the menu beside each of these, then Delete.",
    add: "Find the section for each type and click Add Record. Then click Save, and Save Changes.",
    rootName: LEAVE_BLANK,
  },
  Squarespace: squarespace,
  "Squarespace (formerly Google Domains)": { ...squarespace, note: "Google moved its domains to Squarespace. Sign in with the Google account you bought the domain with." },
  "Network Solutions": {
    signIn: "https://www.networksolutions.com/my-account/login",
    open: "Click Domains, then Manage beside {domain}, then the DNS tab.",
    remove: "Click the three dots beside each of these, then Delete.",
    add: "Click Add Record for each of these, choose its type, then click Add.",
  },
  "Register.com": {
    signIn: "https://www.register.com",
    open: "Click Domains, then Settings beside {domain}. Under Advanced Tools, click Manage beside Advanced DNS Records.",
    remove: "Click the three dots beside each of these, then Delete.",
    add: "Click Add Record for each of these, choose its type, then click Add.",
  },
  SiteGround: {
    signIn: "https://my.siteground.com",
    open: "Click Websites, then Site Tools. Under Domain, open DNS Zone Editor and choose {domain}.",
    remove: "Click the trash can beside each of these.",
    add: "Under Create New Record, choose the type of each of these, fill it in and click Create.",
    rootName: LEAVE_BLANK,
  },
  Bluehost: {
    signIn: "https://www.bluehost.com/my-account/login",
    open: "Click Domains, then {domain}, then the DNS tab.",
    remove: "Click the three dots beside each of these, then Delete.",
    add: "Click Add record, then Single record. Choose the type, fill it in and click Add. Do this for each one.",
  },
  Hostinger: {
    signIn: "https://hpanel.hostinger.com",
    open: "Click Domains, then DNS, then choose {domain}.",
    remove: "Click the trash can beside each of these, then Delete.",
    add: "Under Manage DNS records, choose the type of each of these, fill it in and add it.",
  },
  HostGator: {
    signIn: "https://portal.hostgator.com",
    open: "Open cPanel. Under Domains, click Zone Editor, then Manage beside {domain}.",
    remove: "Click Delete beside each of these, then Continue.",
    add: "Click Add Record for each of these, then Save Record.",
    rootName: "{domain}",
  },
  "Amazon Route 53": {
    signIn: "https://console.aws.amazon.com/route53/",
    open: "Click Hosted zones, then {domain}.",
    remove: "Select each of these, then click Delete.",
    add: "Click Create record for each of these.",
    rootName: LEAVE_BLANK,
    note: "Whoever built your old website may have this account. If so, email us and we'll help you reach them.",
  },
  Namecheap: {
    signIn: "https://ap.www.namecheap.com/domains/list/",
    open: "Click Manage beside {domain}, then the Advanced DNS tab.",
    remove: "Click the trash can beside each of these. If you see a URL Redirect named @ or www, delete that too.",
    add: "Click Add New Record for each of these, then the green check mark.",
  },
  IONOS: {
    signIn: "https://my.ionos.com",
    open: "Open Domains & SSL. Click the three dots beside {domain}, then DNS.",
    remove: "Click the trash can beside each of these, then Delete record.",
    add: "Click Add record for each of these, choose its type, then Save.",
  },
};

export const GUIDED_HOSTS = Object.keys(GUIDES);

/** The company's steps with the owner's domain filled in, or null where we have none written. */
export function dnsGuideFor(dnsHost: string | null, domain: string): DnsGuide | null {
  const guide = dnsHost ? GUIDES[dnsHost] : undefined;
  if (!guide) return null;
  const fill = (text: string) => text.replaceAll("{domain}", domain);
  return { ...guide, open: fill(guide.open), remove: fill(guide.remove), add: fill(guide.add), rootName: guide.rootName && fill(guide.rootName) };
}
