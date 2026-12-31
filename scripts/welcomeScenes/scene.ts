/** One sheet of paint. A slab is laid under the first layer; the others are cut out so they can move over it. */
export type SceneLayer = { name: string; ground: string; slab?: boolean; svg: string };

export type Scene = { id: string; width: number; height: number; seed: number; layers: SceneLayer[] };

export const PAINT = {
  crust: "#4a1f0c",
  crumb: "#f3dcb8",
  crumbShade: "#e3bd7c",
  marigold: "#f4a51c",
  petal: "#e2560f",
  vermilion: "#e2421b",
  night: "#2b4675",
  dusk: "#3d5a80",
  sky: "#98a6b8",
  steel: "#c9c2b6",
};

/** The bakery's logo, from the website painted on the home page. */
export function flower(x: number, y: number, radius: number, petals = PAINT.petal): string {
  const petal = (index: number) => `<ellipse cx="0" cy="${-radius * 0.6}" rx="${radius * 0.27}" ry="${radius * 0.44}" transform="rotate(${index * 36})"/>`;
  return `<g transform="translate(${x} ${y})"><g fill="${petals}">${Array.from({ length: 10 }, (_, index) => petal(index)).join("")}</g><circle r="${radius * 0.34}" fill="${PAINT.crust}"/></g>`;
}

const CRUMB_HOLES = [
  [-60, -34, 17, 9, -20],
  [-14, -48, 12, 7, 10],
  [36, -36, 20, 10, 24],
  [70, -4, 11, 7, 40],
  [-78, 4, 12, 7, -40],
  [-34, -6, 15, 9, 8],
  [16, 2, 22, 11, -14],
  [-8, 30, 13, 7, 20],
  [50, 28, 15, 8, -8],
  [-56, 32, 14, 7, 0],
];

/** The bakery's cut loaf, 260 wide and 180 high at a scale of one. */
export function loaf(x: number, y: number, scale: number, turn = -6): string {
  const outline = (inset: number) => {
    const half = 130 - inset;
    return `M${-half} ${26 - inset * 0.3} C${-half} ${-60 + inset} ${-half * 0.5} ${-94 + inset} 0 ${-94 + inset} S${half} ${-60 + inset} ${half} ${26 - inset * 0.3} S${half * 0.8} ${84 - inset} 0 ${84 - inset} S${-half} ${76 - inset} ${-half} ${26 - inset * 0.3}Z`;
  };
  const holes = CRUMB_HOLES.map(([cx, cy, rx, ry, tilt]) => `<ellipse rx="${rx}" ry="${ry}" transform="translate(${cx} ${cy}) rotate(${tilt})"/>`).join("");
  return `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${scale})"><path d="${outline(0)}" fill="${PAINT.crust}"/><path d="${outline(11)}" fill="#b9662a"/><path d="${outline(18)}" fill="${PAINT.crumb}"/><g fill="${PAINT.crumbShade}">${holes}</g></g>`;
}

/** A browser window: its bar with three dots, over a blank page. */
export function browserWindow(x: number, y: number, width: number, height: number, bar = 52, page = PAINT.crumb): string {
  const dots = [PAINT.vermilion, PAINT.marigold, PAINT.crumb].map((fill, index) => `<circle cx="${x + 34 + index * 36}" cy="${y + bar / 2}" r="11" fill="${fill}"/>`).join("");
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="16" fill="${page}"/><path d="M${x} ${y + bar}V${y + 16}q0-16 16-16h${width - 32}q16 0 16 16v${bar - 16}Z" fill="${PAINT.crust}"/>${dots}`;
}
