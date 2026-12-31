import Link from "next/link";
import { EMAIL } from "@/lib/seo";

const LINK = "text-ink decoration-ink/30 hover:decoration-ink underline underline-offset-4";
const TERMS = "our Terms";

/** Copy from content/welcome.ts, with our email address and "our Terms" as links wherever they appear. */
export default function LinkedText({ children }: { children: string }) {
  return children.split(new RegExp(`(${EMAIL}|${TERMS})`)).map((part, index) => {
    if (part === EMAIL) {
      return (
        <a key={index} href={`mailto:${EMAIL}`} className={LINK}>
          {part}
        </a>
      );
    }
    if (part === TERMS) {
      return (
        <Link key={index} href="/terms#fees-7" className={LINK}>
          {part}
        </Link>
      );
    }
    return part;
  });
}
