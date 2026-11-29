import { ListChecks, Steps, Tray, type Icon } from "@phosphor-icons/react";

export type TabId = "today" | "pipeline" | "inbox" | "settings";

export type Tab = { id: TabId; href: string; label: string; icon: Icon };

/** The three places a founder works in. Settings is a button apart from them. */
export const TABS: Tab[] = [
  { id: "today", href: "/admin", label: "Today", icon: ListChecks },
  { id: "pipeline", href: "/admin/pipeline", label: "Pipeline", icon: Steps },
  { id: "inbox", href: "/admin/inbox", label: "Inbox", icon: Tray },
];

export const SETTINGS_HREF = "/admin/settings";

/** Pages below a tab, by the start of their path. Everything else below /admin belongs to Today. */
const REACHES: [TabId, string[]][] = [
  ["pipeline", ["/admin/pipeline", "/admin/sites", "/admin/builds"]],
  ["inbox", ["/admin/inbox", "/admin/messages"]],
  ["settings", ["/admin/settings", "/admin/setup", "/admin/money"]],
];

export function tabOf(pathname: string): TabId {
  return REACHES.find(([, paths]) => paths.some((path) => pathname === path || pathname.startsWith(`${path}/`)))?.[0] ?? "today";
}

export type TabCounts = { today: number; inbox: number; building: boolean };
