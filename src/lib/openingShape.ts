export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

type Corner = [x: number, y: number];

/** Points along each side of the coat. Enough for its edge to look torn while it moves. */
const POINTS_PER_SIDE = 60;
const POINTS_PER_CORNER = 6;

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

const mix = (from: number, to: number, t: number) => from + (to - from) * t;

/** How far through a stretch of the opening `now` is, from 0 to 1. */
export function progressOf(now: number, starts: number, lasts: number): number {
  return clamp01((now - starts) / lasts);
}

/** Slow to leave, quick across, and soft to land. */
export function settleEase(t: number): number {
  return t < 0.5 ? 8 * t ** 4 : 1 - (2 - 2 * t) ** 4 / 2;
}

export function boxBetween(from: Box, to: Box, t: number): Box {
  return {
    left: mix(from.left, to.left, t),
    top: mix(from.top, to.top, t),
    width: mix(from.width, to.width, t),
    height: mix(from.height, to.height, t),
  };
}

/** The transform that takes something laid out at `from` to `to`, about its top left corner. */
export function transformBetween(from: Box, to: Box): string {
  return `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`;
}

/** Where a picture of `picture`'s shape sits to cover `box`, centred, like object-fit: cover. */
export function coverBox(picture: Box, box: Box): Box {
  const scale = Math.max(box.width / picture.width, box.height / picture.height);
  const width = picture.width * scale;
  const height = picture.height * scale;
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height };
}

/** `box` as seen from inside `picture`, which has been moved and scaled to sit at `placed`. */
export function boxWithin(picture: Box, placed: Box, box: Box): Box {
  const scale = picture.width / placed.width;
  return { left: (box.left - placed.left) * scale, top: (box.top - placed.top) * scale, width: box.width * scale, height: box.height * scale };
}

/** The large headline: as wide as the screen comfortably holds, less on a low one, a little above the middle. */
export function largeWordsBox(screen: Box, aspect: number): Box {
  const width = Math.min(screen.width * 0.94, screen.height * 0.78 * aspect);
  const height = width / aspect;
  return { left: (screen.width - width) / 2, top: (screen.height - height) / 2, width, height };
}

/** The coat is soft paint, so a large or dense screen does not need every pixel of it. */
const WIDEST_COAT = 1800;
const MOST_COAT_PIXELS = 4_000_000;

/** Canvas pixels per screen pixel for the coat, limited so that every screen can redraw it each frame. */
export function coatDensity(screen: Box, devicePixelRatio: number): number {
  return Math.min(devicePixelRatio, 2, Math.max(1, WIDEST_COAT / screen.width), Math.sqrt(MOST_COAT_PIXELS / (screen.width * screen.height)));
}

/** A fixed, uneven sequence from -1 to 1, so the torn edge keeps its shape from frame to frame. */
function tear(index: number): number {
  return Math.sin(index * 0.31) * 0.45 + Math.sin(index * 0.83 + 2) * 0.3 + Math.sin(index * 2.3 + 1) * 0.25;
}

/** The knife runs along the top and bottom, so they stay smoother than the ends of the strokes. */
const ALONG_THE_STROKE = 0.3;

function side(from: Corner, to: Corner, outward: Corner, roughness: number, salt: number): Corner[] {
  return Array.from({ length: POINTS_PER_SIDE }, (_, i) => {
    const t = (i + 0.5) / POINTS_PER_SIDE;
    const out = tear(i + salt) * roughness;
    return [mix(from[0], to[0], t) + outward[0] * out, mix(from[1], to[1], t) + outward[1] * out];
  });
}

function roundCorner(centre: Corner, radius: number, startAngle: number): Corner[] {
  return Array.from({ length: POINTS_PER_CORNER }, (_, i) => {
    const angle = startAngle + (i / (POINTS_PER_CORNER - 1)) * (Math.PI / 2);
    return [centre[0] + Math.cos(angle) * radius, centre[1] + Math.sin(angle) * radius];
  });
}

/**
 * The coat's outline as a clip-path: `box` with rounded bottom corners, like the browser window's page, and edges torn
 * by up to `roughness` pixels. With no roughness it fits the box exactly.
 */
export function coatOutline(box: Box, bottomRadius: number, roughness: number): string {
  const right = box.left + box.width;
  const bottom = box.top + box.height;
  const points: Corner[] = [
    [box.left, box.top],
    ...side([box.left, box.top], [right, box.top], [0, -1], roughness * ALONG_THE_STROKE, 0),
    [right, box.top],
    ...side([right, box.top], [right, bottom - bottomRadius], [1, 0], roughness, 40),
    ...roundCorner([right - bottomRadius, bottom - bottomRadius], bottomRadius, 0),
    ...side([right - bottomRadius, bottom], [box.left + bottomRadius, bottom], [0, 1], roughness * ALONG_THE_STROKE, 80),
    ...roundCorner([box.left + bottomRadius, bottom - bottomRadius], bottomRadius, Math.PI / 2),
    ...side([box.left, bottom - bottomRadius], [box.left, box.top], [-1, 0], roughness, 120),
  ];
  return `polygon(${points.map(([x, y]) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(", ")})`;
}
