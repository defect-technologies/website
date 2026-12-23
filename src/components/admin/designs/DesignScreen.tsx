import { ArrowLeft, ArrowSquareOut } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/Button";
import InspoPhotos from "@/components/admin/inspo/InspoPhotos";
import { Pager, type PagerLinks } from "@/components/admin/shell/PathBar";
import { PageHeader } from "@/components/admin/ui";
import { inspoFor } from "@/server/boards/inspo";
import { type BoardWithLead, revisionOf } from "@/server/boards/store";
import { claimNames } from "@/server/designers/claims";
import { deciders } from "@/server/designers/people";
import { businessById } from "@/server/leads/businesses";
import type { BoardActions } from "./boardActions";
import BoardChooser from "./BoardChooser";
import { Decided, RevisionNote } from "./DecidedBoard";
import MissedNotice from "./MissedNotice";
import PhoneChooser from "./PhoneChooser";

/** `pager` places these designs among all that wait for a founder, with the way to the ones before and after. */
type Props = { board: BoardWithLead; actions: BoardActions; close: { href: string; label: string }; pager?: PagerLinks | null; missed?: boolean };

type HeaderProps = Pick<Props, "close" | "pager"> & { title: string; website: string; claimedBy?: string };

function ScreenHeader({ title, website, claimedBy, close, pager }: HeaderProps) {
  return (
    <PageHeader title={title}>
      {claimedBy && <span className="text-ink-soft text-sm">{claimedBy}&rsquo;s to choose</span>}
      {pager && pager.of > 1 && <Pager pager={pager} noun="business" />}
      <ButtonLink href={close.href} variant="ghost">
        <ArrowLeft size={18} aria-hidden="true" />
        {close.label}
      </ButtonLink>
      {website && (
        <ButtonLink href={website} target="_blank" rel="noreferrer" variant="soft" icon={<ArrowSquareOut size={18} aria-hidden="true" />}>
          Their site today
        </ButtonLink>
      )}
    </PageHeader>
  );
}

/** What was decided, and for a founder who came too late, that theirs was not applied. */
async function DecidedScreen({ board, missed, header }: { board: BoardWithLead; missed: boolean; header: ReactNode }) {
  const decider = (await deciders())(board.chosenBy ?? "").name;
  return (
    <>
      {header}
      {missed && <MissedNotice by={decider} />}
      <Decided board={board} by={decider} />
    </>
  );
}

/** Where these designs are among all that wait, such as "3/20". */
const placeIn = (pager: PagerLinks | null) => (pager && pager.of > 1 ? `${pager.at}/${pager.of}` : undefined);

/** The designer a waiting business belongs to, when one took it. */
async function claimantOf(board: BoardWithLead): Promise<string | undefined> {
  return board.chosenAt ? undefined : (await claimNames([board.businessId])).get(board.businessId);
}

/**
 * Three designs for one lead, before its site is built: compare them, choose one and say what should change. Once
 * decided, what was decided. `missed` is a founder's decision that came after someone else's.
 */
export default async function DesignScreen({ board, actions, close, pager = null, missed = false }: Props) {
  const [lead, claimedBy] = await Promise.all([businessById(board.businessId), claimantOf(board)]);
  const website = lead?.website ?? "";
  const header = <ScreenHeader title={board.businessName} website={website} claimedBy={claimedBy} close={close} pager={pager} />;
  if (board.chosenAt) return <DecidedScreen board={board} missed={missed} header={header} />;
  const [revision, photos] = await Promise.all([revisionOf(board), inspoFor(board.businessId)]);
  const inspo = (heading: "h2" | "h3") => <InspoPhotos leadId={board.businessId} photos={photos.map(({ id, url, note }) => ({ id, url, note }))} heading={heading} />;
  // A phone gets the chooser made for a thumb; a wide screen gets the three options side by side.
  return (
    <>
      <PhoneChooser
        boardId={board.id}
        businessName={board.businessName}
        website={website}
        options={board.options}
        revision={revision ? { letter: revision.option.letter, name: revision.option.name, feedback: revision.feedback } : null}
        actions={actions}
        close={close}
        inspo={inspo("h3")}
        place={placeIn(pager)}
        claimedBy={claimedBy}
      />
      <div className="flex flex-col gap-8 max-lg:hidden">
        {header}
        <RevisionNote revision={revision} />
        <BoardChooser boardId={board.id} options={board.options} actions={actions} />
        {inspo("h2")}
      </div>
    </>
  );
}
