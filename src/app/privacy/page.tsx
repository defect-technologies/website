import type { Metadata } from "next";
import { pageAddress } from "@/lib/seo";
import LegalPage, { Items, Term, type LegalSection } from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How Defect Technologies handles personal information.",
  ...pageAddress("/privacy"),
};

const EFFECTIVE = "January 2, 2027";

const EMAIL = <a href="mailto:hello@defect.tech">hello@defect.tech</a>;

const PREAMBLE = (
  <p>
    This Privacy Policy explains how Defect Technologies, a California general partnership (<Term>we</Term> or <Term>us</Term>),
    handles personal information when we run defect.tech, the websites we build for clients (<Term>Client Sites</Term>) and our related
    services (together, the <Term>Services</Term>).
  </p>
);

const SECTIONS: LegalSection[] = [
  {
    id: "collection",
    title: "Information we collect",
    body: (
      <>
        <p>We collect:</p>
        <Items>
          {[
            "contact and business details, including from public sources such as map listings and business websites;",
            "messages you send us;",
            "account, domain and billing details, except card details, which go straight to our payment processor;",
            "how you use defect.tech, our emails, the client portal and the site editor, including pages viewed, clicks, errors, and your browser, device, IP address and approximate location; and",
            "visits to Client Sites and clicks on them.",
          ]}
        </Items>
      </>
    ),
  },
  {
    id: "recordings",
    title: "Recordings",
    body: (
      <p>
        If you own a Client Site, by accepting this Privacy Policy you agree that we may record your visits to the
        client portal and the site editor, including how you use our pages and forms.
      </p>
    ),
  },
  {
    id: "use",
    title: "How we use information",
    body: (
      <p>
        We use information to find and contact potential clients, to provide, bill for, secure and improve our Services,
        to fix problems, and to comply with the law. We use artificial intelligence for some of this work.
      </p>
    ),
  },
  {
    id: "disclosure",
    title: "Who we share it with",
    body: (
      <p>
        We share information with the companies that help us run our Services, such as hosting, analytics, email,
        payment and artificial intelligence providers. We may also share it when the law requires it, to protect our
        rights, or as part of a sale or reorganization of our business. We do not sell personal information.
      </p>
    ),
  },
  {
    id: "cookies",
    title: "Cookies and tracking",
    body: (
      <p>
        We use cookies to keep you signed in, and we use PostHog to measure visits and report errors. Our websites do
        not respond to Do Not Track signals.
      </p>
    ),
  },
  {
    id: "client-sites",
    title: "Client Sites",
    body: (
      <p>
        Each client is responsible for the information it collects through its Client Site, and for the third-party
        services it adds, such as booking or payment. Those services have their own privacy policies and may collect
        information about you across websites.
      </p>
    ),
  },
  {
    id: "choices",
    title: "Your choices",
    body: (
      <p>
        You can ask us to show you, correct or delete your information, to delete a preview of your website, or to stop
        emailing you, by writing to {EMAIL}. We may ask you to confirm who you are, and we may keep information that we
        need for our business or that the law requires.
      </p>
    ),
  },
  {
    id: "retention",
    title: "Retention and security",
    body: (
      <p>
        We keep information for as long as we need it for our business. No system is completely secure, and we cannot
        guarantee the security of your information.
      </p>
    ),
  },
  {
    id: "audience",
    title: "Who our Services are for",
    body: (
      <p>
        Our Services are for businesses in the United States, and are not directed to children. We store information in
        the United States.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes",
    body: (
      <p>
        We may change this Privacy Policy by posting a new version on this page with a new date.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return <LegalPage title="Privacy policy" effective={EFFECTIVE} preamble={PREAMBLE} sections={SECTIONS} />;
}
