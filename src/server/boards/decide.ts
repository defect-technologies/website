import "server-only";
import { z } from "zod";
import { BOARD_LETTERS, verdictOf } from "@/lib/boards";
import { MAX_NOTE_TEXT } from "@/lib/review";
import { record } from "../activity";
import type { DesignBoard } from "../db/schema";
import { businessById } from "../leads/businesses";
import { requestPreview } from "../runner/jobs";
import { banFontsIn } from "./fontBans";
import { readNote } from "./noteReader";
import { boardById, chooseBoard, noteBehindBoards, redrawBoards, saveReading } from "./store";

const Id = z.string().uuid();
/** A long note is cut to length, never refused: a refusal would lose the decision and every word of it. */
const cut = (words: string) => words.slice(0, MAX_NOTE_TEXT);
const Feedback = z.string().trim().default("").transform(cut);

const Choice = z.object({ id: Id, letter: z.enum(BOARD_LETTERS), feedback: Feedback });
const Revise = z.object({ id: Id, letter: z.enum(BOARD_LETTERS), feedback: z.string().trim().min(1).transform(cut) });
const Redraw = z.object({ id: Id, feedback: Feedback, selected: z.enum(BOARD_LETTERS).nullable() });

/** The decision a Designs form sends: build an option, revise one with words, or draw three new ones. */
export type BoardDecisionKind = "choose" | "revise" | "redraw";

export function boardIdIn(formData: FormData): string {
  return Id.parse(formData.get("id"));
}

/**
 * Reads what the decision's note asks for and keeps it with the board, bans any font it banned, then queues the job that
 * acts on the decision, carrying any note the job that made the boards was given.
 */
async function actOn(board: DesignBoard, by: string) {
  const reading = await readNote(board.feedback, board.options, verdictOf(board.chosenLetter) ?? { verdict: "chose", letter: null });
  await saveReading(board.id, reading);
  const banned = await banFontsIn(reading, by, board.id);
  if (banned.length) await record(by, "banned a font", { businessId: board.businessId, detail: banned.join(", ") });
  const lead = await businessById(board.businessId);
  if (lead) await requestPreview(lead, by, await noteBehindBoards(board));
}

const optionName = (board: DesignBoard, letter: string) => board.options.find((option) => option.letter === letter)?.name ?? "";

/** A decision that came after someone else's was not applied. What it said is kept on the business all the same. */
export type Outcome = { missed: boolean };

async function missed(boardId: string, words: string, by: string): Promise<Outcome> {
  const board = words ? await boardById(boardId) : null;
  if (board) await record(by, "note", { businessId: board.businessId, detail: words });
  return { missed: true };
}

async function choose(formData: FormData, by: string): Promise<Outcome> {
  const choice = Choice.parse({ id: formData.get("id"), letter: formData.get("letter"), feedback: formData.get("feedback") ?? "" });
  const board = await chooseBoard(choice.id, choice.letter, choice.feedback, by);
  if (!board) return missed(choice.id, choice.feedback, by);
  await actOn(board, by);
  await record(by, "chose a design", { businessId: board.businessId, detail: `${choice.letter.toUpperCase()}: ${optionName(board, choice.letter)}${choice.feedback ? `. ${choice.feedback}` : ""}`.slice(0, 500) });
  return { missed: false };
}

async function revise(formData: FormData, by: string): Promise<Outcome> {
  const request = Revise.parse({ id: formData.get("id"), letter: formData.get("letter"), feedback: formData.get("feedback") ?? "" });
  const board = await redrawBoards(request.id, request.feedback, by, { base: request.letter });
  if (!board) return missed(request.id, request.feedback, by);
  await actOn(board, by);
  await record(by, "asked for a design to be revised", { businessId: board.businessId, detail: `${request.letter.toUpperCase()}: ${optionName(board, request.letter)}. ${request.feedback}`.slice(0, 500) });
  return { missed: false };
}

async function redraw(formData: FormData, by: string): Promise<Outcome> {
  const request = Redraw.parse({ id: formData.get("id"), feedback: formData.get("feedback") ?? "", selected: formData.get("letter") || null });
  const board = await redrawBoards(request.id, request.feedback, by, { selected: request.selected });
  if (!board) return missed(request.id, request.feedback, by);
  await actOn(board, by);
  await record(by, "asked for three new designs", { businessId: board.businessId, detail: request.feedback.slice(0, 500) });
  return { missed: false };
}

const DECIDE: Record<BoardDecisionKind, (formData: FormData, by: string) => Promise<Outcome>> = { choose, revise, redraw };

/**
 * Records a decision about a lead's three designs under the email of whoever made it, a founder or a designer. The
 * first decision stands (someone else may have the page open too), and each one queues the job that acts on it.
 */
export async function decideBoard(kind: BoardDecisionKind, formData: FormData, by: string): Promise<Outcome> {
  return DECIDE[kind](formData, by);
}
