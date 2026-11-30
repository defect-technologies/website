import { and, asc, eq, not } from "drizzle-orm";
import { buildersPhrase, offerSentence, type TemplateValues } from "@/lib/emailTemplate";
import { db } from "@/server/db/client";
import { businesses } from "@/server/db/schema";
import { previewExpired } from "@/server/leads/previewExpiry";
import { templateValues } from "@/server/outreach/compose";
import { outreachSettingsOnce } from "@/server/requestCache";
import Fold from "../Fold";
import EmailsEditor from "./EmailsEditor";

const MADE_UP: TemplateValues = {
  first_name: "Maria",
  business: "Marigold Bakery",
  problem: "your site still says © 2021 and gets cut off on phones",
  link: "https://defect.tech/p/k3m9q2xa",
  price: "59",
  offer: offerSentence(59),
  builders: buildersPhrase("Wix"),
  sender: "",
  address: "",
};

/** Every other email that goes out, with who writes it. None of them has a template here. */
const OTHER_MESSAGES: [string, string][] = [
  ["Answers to an owner's emails", "The Outreach bot writes them"],
  ["Call invitation", "Google Calendar sends it when an owner books at defect.tech/call"],
  ["Welcome after the first payment", "Fixed text"],
  ["Emails that set a client up", "The Onboarding bot writes them"],
  ["Answers to clients", "The Client care bot writes them"],
  ["Monthly report to clients", "Fixed text"],
  ["Sign-in links for the portal and the editor", "Fixed text"],
  ["Emails to the founders", "Fixed text"],
];

/** The emails the admin writes from a template, previewed with the business that is next to be emailed. */
export default async function Emails() {
  const settings = await outreachSettingsOnce();
  const [next] = await (await db()).select().from(businesses).where(and(eq(businesses.stage, "preview_built"), not(previewExpired()))).orderBy(asc(businesses.previewBuiltAt)).limit(1);
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <EmailsEditor settings={settings} sample={next ? templateValues(next, settings) : MADE_UP} sampleName={next ? next.businessName : "a made-up bakery"} />
      <Fold title={`${OTHER_MESSAGES.length} other messages that go out`}>
        <ul className="divide-ink/8 divide-y">
          {OTHER_MESSAGES.map(([message, writer]) => (
            <li key={message} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 py-2">
              <span>{message}</span>
              <span className="text-ink-faint text-sm">{writer}</span>
            </li>
          ))}
        </ul>
      </Fold>
    </div>
  );
}
