/** Which pages of defect.tech we count and record. Pure, so the tests can read every rule. */

/** Where the browser sends events. src/proxy.ts passes them on to PostHog without our cookies. */
export const EVENTS_PATH = "/relay";

/** Our own tools show every client's and lead's details, so nothing there is counted. */
const PRIVATE_AREAS = ["/admin", "/designer"];

/** The only pages we record, and only for a site's owner who agreed to it. */
const RECORDED_AREA = "/portal";

const inArea = (path: string, area: string) => path === area || path.startsWith(`${area}/`);

export const isMeasuredPath = (path: string) => !PRIVATE_AREAS.some((area) => inArea(path, area));

export const isRecordedPath = (path: string) => inArea(path, RECORDED_AREA);
