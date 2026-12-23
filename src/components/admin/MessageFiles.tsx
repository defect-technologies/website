import { ArrowSquareOut, Paperclip } from "@phosphor-icons/react/dist/ssr";
import type { Attachment } from "@/lib/attachments";

/** The files an email came with. They are read in Gmail, which the link opens at that email. */
export default function MessageFiles({ files, gmailUrl }: { files: Attachment[]; gmailUrl: string | null }) {
  if (files.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <ul className="flex min-w-0 flex-wrap gap-x-4 gap-y-1" aria-label="Attached files">
        {files.map((file, index) => (
          <li key={`${file.name}-${index}`} className="flex min-w-0 items-center gap-1.5">
            <Paperclip size={16} aria-hidden="true" className="text-ink-faint shrink-0" />
            <span className="min-w-0 break-all">{file.name}</span>
          </li>
        ))}
      </ul>
      {gmailUrl && (
        <a href={gmailUrl} target="_blank" rel="noreferrer" className="focus-visible:outline-ink inline-flex min-h-9 items-center gap-1.5 rounded-control font-medium underline underline-offset-4 focus-visible:outline-2">
          Open in Gmail
          <ArrowSquareOut size={16} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}
