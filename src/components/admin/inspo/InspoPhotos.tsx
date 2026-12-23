"use client";

import { CircleNotch, Plus, Trash } from "@phosphor-icons/react";
import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { useId, useState, type ChangeEvent, type ClipboardEvent, type DragEvent } from "react";
import { noteInspoAction, removeInspoAction, saveInspoAction } from "@/app/inspoActions";
import { imageFilesIn, inspoFolder, INSPO_TYPE, MAX_INSPO_NOTE, MAX_INSPO_PHOTOS } from "@/lib/inspo";
import { Button } from "../../Button";
import { Notice } from "../ui";
import { shrinkPhoto } from "./shrink";

export type InspoTile = { id: string; url: string; note: string };

type Props = { leadId: string; photos: InspoTile[]; heading?: "h2" | "h3"; hint?: string };

type Progress = { done: number; total: number } | null;

const DEFAULT_HINT = "Photos of the look you want: another site, a poster, a shop front. The next designs and the build follow them. Paste, drop or pick them.";

async function uploadOne(leadId: string, file: File): Promise<string | null> {
  const photo = await shrinkPhoto(file).catch(() => null);
  if (!photo) return `${file.name || "That image"} couldn't be read. Try a PNG, JPG or WebP.`;
  const blob = await upload(`${inspoFolder(leadId)}photo.jpg`, photo, { access: "public", handleUploadUrl: "/api/inspo", contentType: INSPO_TYPE });
  const saved = await saveInspoAction({ leadId, url: blob.url, size: photo.size });
  return saved.ok ? null : saved.message;
}

function useUploads(leadId: string, room: number) {
  const router = useRouter();
  const [progress, setProgress] = useState<Progress>(null);
  const [problems, setProblems] = useState<string[]>([]);

  const send = async (files: File[]) => {
    const images = imageFilesIn(files);
    if (!images.length || progress) return;
    const found = images.length > room ? [`Only ${room} more fit, so the rest were left out. A lead can have ${MAX_INSPO_PHOTOS}.`] : [];
    const ready = images.slice(0, room);
    for (const [index, file] of ready.entries()) {
      setProgress({ done: index, total: ready.length });
      const problem = await uploadOne(leadId, file).catch((error: unknown) => `A photo didn't upload: ${error instanceof Error ? error.message : "try again"}.`);
      if (problem) found.push(problem);
    }
    setProgress(null);
    setProblems(found);
    router.refresh();
  };
  return { progress, problems, setProblems, send };
}

function NoteField({ leadId, photo, number, onProblem }: { leadId: string; photo: InspoTile; number: number; onProblem: (problem: string) => void }) {
  const id = useId();
  const [note, setNote] = useState(photo.note);
  const save = async () => {
    if (note.trim() === photo.note) return;
    const saved = await noteInspoAction({ leadId, id: photo.id, note });
    if (!saved.ok) onProblem(saved.message);
  };
  return (
    <>
      <label htmlFor={id} className="sr-only">
        What to take from photo {number}
      </label>
      <input
        id={id}
        value={note}
        maxLength={MAX_INSPO_NOTE}
        placeholder="What to take from it"
        onChange={(event) => setNote(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => event.key === "Enter" && (event.preventDefault(), event.currentTarget.blur())}
        className="bg-surface border-ink/15 focus-visible:border-ink focus-visible:outline-ink/20 h-10 min-w-0 flex-1 rounded-control border px-2.5 text-base focus-visible:outline-2 focus-visible:outline-offset-0 sm:text-sm"
      />
    </>
  );
}

function RemoveButton({ leadId, photo, number, onProblem }: { leadId: string; photo: InspoTile; number: number; onProblem: (problem: string) => void }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const remove = async () => {
    setPending(true);
    const removed = await removeInspoAction({ leadId, id: photo.id });
    setPending(false);
    if (!removed.ok) onProblem(removed.message);
    router.refresh();
  };
  if (!confirming) {
    return (
      <Button variant="ghost" size="icon" aria-label={`Remove photo ${number}`} onClick={() => setConfirming(true)}>
        <Trash size={18} aria-hidden="true" />
      </Button>
    );
  }
  return (
    <span className="bg-surface absolute inset-0 flex items-center justify-end gap-1">
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
        Keep
      </Button>
      <Button variant="danger" size="sm" autoFocus disabled={pending} onClick={remove} onKeyDown={(event) => event.key === "Escape" && setConfirming(false)}>
        Remove
      </Button>
    </span>
  );
}

function Tile({ leadId, photo, number, onProblem }: { leadId: string; photo: InspoTile; number: number; onProblem: (problem: string) => void }) {
  return (
    <li className="flex min-w-0 flex-col gap-1.5">
      <a href={photo.url} target="_blank" rel="noreferrer" className="bg-paper-shade/60 relative block aspect-[4/3] overflow-hidden rounded-xl">
        {/* eslint-disable-next-line @next/next/no-img-element -- Blob photos are already shrunk; the optimizer would need the store's host allowed. */}
        <img src={photo.url} alt={photo.note ? `Inspo photo ${number}: ${photo.note}` : `Inspo photo ${number}`} loading="lazy" className="size-full rounded-xl object-cover outline-1 -outline-offset-1 outline-black/10" />
        <span aria-hidden="true" className="bg-ink text-paper absolute top-1.5 left-1.5 grid size-6 place-items-center rounded-full text-xs font-semibold tabular-nums">
          {number}
        </span>
      </a>
      <div className="relative flex items-center gap-1">
        <NoteField leadId={leadId} photo={photo} number={number} onProblem={onProblem} />
        <RemoveButton leadId={leadId} photo={photo} number={number} onProblem={onProblem} />
      </div>
    </li>
  );
}

function AddTile({ progress, onPick }: { progress: Progress; onPick: (event: ChangeEvent<HTMLInputElement>) => void }) {
  const inputId = useId();
  return (
    <li>
      <label
        htmlFor={inputId}
        className="bg-paper-shade/60 text-ink-soft hover:bg-paper-shade hover:text-ink has-[:focus-visible]:outline-ink flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl text-sm font-medium transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2"
      >
        {progress ? <CircleNotch size={24} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Plus size={24} aria-hidden="true" />}
        <span aria-live="polite">{progress ? `Uploading ${progress.done + 1} of ${progress.total}` : "Add photos"}</span>
        <input id={inputId} type="file" multiple accept="image/*" onChange={onPick} disabled={Boolean(progress)} className="sr-only" />
      </label>
    </li>
  );
}

/**
 * Photos a founder or designer gives as references for a lead's look, each with what to take from it. They go up as
 * they are added, not with a decision: every later draw of the lead's designs and every build of its site gets them.
 */
export default function InspoPhotos({ leadId, photos, heading: Heading = "h2", hint = DEFAULT_HINT }: Props) {
  const headingId = useId();
  const room = MAX_INSPO_PHOTOS - photos.length;
  const { progress, problems, setProblems, send } = useUploads(leadId, room);
  const [dragging, setDragging] = useState(false);
  const onProblem = (problem: string) => setProblems([problem]);

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    void send(files);
  };
  const onPaste = (event: ClipboardEvent) => {
    const files = imageFilesIn(event.clipboardData.files);
    if (!files.length) return;
    event.preventDefault();
    void send(files);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void send([...event.dataTransfer.files]);
  };

  return (
    <section
      aria-labelledby={headingId}
      onPaste={onPaste}
      onDragOver={(event) => (event.preventDefault(), setDragging(true))}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node) && setDragging(false)}
      onDrop={onDrop}
      className={`-m-2 flex flex-col gap-3 rounded-2xl p-2 transition-shadow duration-150 ${dragging ? "ring-ink/40 ring-2" : ""}`}
    >
      <div className="flex flex-col gap-1">
        <Heading id={headingId} className="flex items-baseline gap-2 text-lg font-semibold">
          Inspo photos
          {photos.length > 0 && <span className="text-ink-faint font-normal tabular-nums">{photos.length}</span>}
        </Heading>
        <p className="text-ink-soft max-w-prose text-sm text-pretty">{hint}</p>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
        {photos.map((photo, index) => (
          <Tile key={photo.id} leadId={leadId} photo={photo} number={index + 1} onProblem={onProblem} />
        ))}
        {room > 0 && <AddTile progress={progress} onPick={onPick} />}
      </ul>
      {problems.length > 0 && (
        <Notice tone="bad">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </Notice>
      )}
    </section>
  );
}
