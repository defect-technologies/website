import "server-only";
import { env } from "../env";
import { deleteIfThere, findJson, getJson, integration } from "./result";

const API = "https://api.vercel.com";
export const PREVIEW_LIFETIME_DAYS = 30;

type Deployment = { uid: string; url: string | null; created: number; readyState: string; target: string | null; meta?: Record<string, string> };
type Project = { id: string; name: string; updatedAt: number };

/** `site` groups versions of one business's preview: the lead slug the builder tags deployments with, or the page title for older ones. */
export type PreviewDeployment = { id: string; url: string; title: string; site: string; createdAt: Date; state: string };

function teamRequest(path: string): [string, Record<string, string>] {
  const { token, teamId } = env.vercel();
  const separator = path.includes("?") ? "&" : "?";
  return [`${API}${path}${separator}teamId=${encodeURIComponent(teamId)}`, { Authorization: `Bearer ${token}` }];
}

const vercel = <T>(path: string) => getJson<T>(...teamRequest(path));
const findInVercel = <T>(path: string) => findJson<T>(...teamRequest(path));

/** The project behind a deployment's own hostname, or null when our team has no such deployment. */
export async function deploymentAt(host: string): Promise<{ projectId: string; name: string } | null> {
  const found = await findInVercel<{ projectId?: string; name: string; project?: { id: string; name: string } }>(`/v13/deployments/${encodeURIComponent(host)}`);
  return found && { projectId: found.projectId ?? found.project?.id ?? "", name: found.project?.name ?? found.name };
}

/** A project's name and the addresses its production site answers on, or null when our team has no such project. */
export async function productionSite(projectId: string): Promise<{ name: string; hosts: string[] } | null> {
  const found = await findInVercel<{ name: string; targets?: { production?: { alias?: string[] } } }>(`/v9/projects/${encodeURIComponent(projectId)}`);
  return found && { name: found.name, hosts: found.targets?.production?.alias ?? [] };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole;
    const hex = code[1] === "x" || code[1] === "X";
    return String.fromCodePoint(parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10));
  });
}

/**
 * The preview's own <title>, or its hostname when the page can't be read. A
 * deployment never changes once built, so the answer is cached for good.
 */
async function pageTitle(url: string): Promise<string> {
  const fallback = new URL(url).host;
  try {
    const response = await fetch(url, { cache: "force-cache", signal: AbortSignal.timeout(4000) });
    if (!response.ok) return fallback;
    const title = (await response.text()).match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
    return title ? decodeEntities(title) : fallback;
  } catch {
    return fallback;
  }
}

/** Vercel hands deployments back 100 at a time. Five pages cover the 30 days a preview lives at 250 builds a month. */
const DEPLOYMENT_PAGES = 5;

/** A deletion reads far past what the lists show, so no old deployment of a lead is left behind. */
const DELETION_PAGES = 100;

async function allDeployments(previewProject: string, pages = DEPLOYMENT_PAGES): Promise<Deployment[]> {
  const all: Deployment[] = [];
  let until: number | null = null;
  for (let page = 0; page < pages; page++) {
    const before: string = until ? `&until=${until}` : "";
    const { deployments, pagination } = await vercel<{ deployments: Deployment[]; pagination?: { next: number | null } }>(
      `/v7/deployments?projectId=${encodeURIComponent(previewProject)}&limit=100${before}`,
    );
    all.push(...deployments);
    until = pagination?.next ?? null;
    if (!until) break;
  }
  return all;
}

/**
 * Every preview deployment in the previews project. Production there is the placeholder and is left out.
 * Deployments the builder tagged with a lead's slug skip reading the page's title.
 */
export function previewDeployments() {
  const { token, teamId, previewProject } = env.vercel();
  return integration({ VERCEL_TOKEN: token, VERCEL_TEAM_ID: teamId, VERCEL_PREVIEW_PROJECT: previewProject }, async () => {
    const previews = (await allDeployments(previewProject)).filter((deployment) => deployment.target !== "production" && deployment.url);
    return Promise.all(
      previews.map(async (deployment): Promise<PreviewDeployment> => {
        const url = `https://${deployment.url}`;
        const lead = deployment.meta?.lead ?? "";
        const title = lead || (await pageTitle(url));
        return {
          id: deployment.uid,
          url,
          title,
          site: lead || title,
          createdAt: new Date(deployment.created),
          state: deployment.readyState,
        };
      }),
    );
  });
}

type LinkedDeployment = { id: string; name?: string; projectId?: string; project?: { id: string; name: string }; target?: string | null };

/** The preview deployment that answers at this address, or null when it is gone, is production, or is not a preview of ours. */
async function previewIdAt(url: string, previewProject: string): Promise<string | null> {
  const host = URL.parse(url)?.host;
  const found = host ? await findInVercel<LinkedDeployment>(`/v13/deployments/${encodeURIComponent(host)}`) : null;
  if (!found || found.target === "production") return null;
  const projects = [found.projectId, found.name, found.project?.id, found.project?.name];
  return projects.includes(previewProject) ? found.id : null;
}

/** Every preview deployment tagged with the lead's slug, and the ones its preview addresses lead to. */
async function previewIdsOf(slug: string, urls: string[], previewProject: string): Promise<string[]> {
  const tagged = (await allDeployments(previewProject, DELETION_PAGES)).filter((deployment) => deployment.meta?.lead === slug && deployment.target !== "production");
  const linked = await Promise.all(urls.map((url) => previewIdAt(url, previewProject)));
  return [...new Set([...tagged.map((deployment) => deployment.uid), ...linked.filter((id) => id !== null)])];
}

/** Deletes one lead's previews from the previews project and says how many there were. Any refusal stops it. */
export function deletePreviewDeployments(slug: string, urls: string[]) {
  const { token, teamId, previewProject } = env.vercel();
  return integration({ VERCEL_TOKEN: token, VERCEL_TEAM_ID: teamId, VERCEL_PREVIEW_PROJECT: previewProject }, async () => {
    const ids = await previewIdsOf(slug, urls, previewProject);
    for (const id of ids) await deleteIfThere(...teamRequest(`/v13/deployments/${encodeURIComponent(id)}`));
    return ids.length;
  });
}

/** Deletes a whole project: its site, its addresses and its settings. Only takeDownTest calls it, once it knows the project is a test's own. */
export function deleteProject(projectId: string) {
  const { token, teamId } = env.vercel();
  return integration({ VERCEL_TOKEN: token, VERCEL_TEAM_ID: teamId }, () => deleteIfThere(...teamRequest(`/v9/projects/${encodeURIComponent(projectId)}`)));
}

export function teamProjects() {
  const { token, teamId } = env.vercel();
  return integration({ VERCEL_TOKEN: token, VERCEL_TEAM_ID: teamId }, async () => {
    const response = await vercel<Project[] | { projects: Project[] }>("/v10/projects?limit=100");
    const projects = Array.isArray(response) ? response : response.projects;
    return projects.map((project) => ({ id: project.id, name: project.name, updatedAt: new Date(project.updatedAt) }));
  });
}
