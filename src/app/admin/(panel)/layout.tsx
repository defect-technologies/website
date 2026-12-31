import Link from "next/link";
import { SIDEBAR_LAYER } from "@/components/admin/layers";
import MovedNotice from "@/components/admin/shell/MovedNotice";
import Sidebar from "@/components/admin/shell/Sidebar";
import TabBar from "@/components/admin/shell/TabBar";
import { requireFounder } from "@/server/auth/session";
import { navCounts } from "@/server/today";

/**
 * The frame of every founder page: on a laptop a bar at the left side with search, the three tabs and Settings, on a
 * phone the three tabs at the bottom. Each page adds its own top.
 */
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  await requireFounder();
  const counts = await navCounts();

  return (
    <div className="mx-auto grid w-full max-w-[90rem] grid-cols-1 px-4 pt-4 sm:px-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10 lg:pt-8">
      <aside className={`flex flex-col gap-4 max-lg:hidden lg:sticky lg:top-8 ${SIDEBAR_LAYER} lg:h-[calc(100svh-4rem)]`}>
        <Link href="/" prefetch={false} className="font-script text-ink w-fit rounded-control px-3 text-3xl leading-[1.4] focus-visible:outline-2 focus-visible:outline-ink">
          defect.tech
        </Link>
        <Sidebar counts={counts} />
      </aside>
      {/* The bottom space belongs to the content: on a phone it clears the tab bar, on a laptop it would end the sticky sidebar's track early. */}
      <main className="group/main flex max-w-5xl min-w-0 flex-col gap-6 pb-28 has-data-wide:max-w-none lg:pb-16">
        <MovedNotice />
        {children}
      </main>
      <TabBar counts={counts} />
    </div>
  );
}
