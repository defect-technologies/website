import { PAINT, flower, type Scene } from "./scene";

const BASELINE = 502;
const BARS = [
  { x: 194, height: 190, fill: PAINT.vermilion },
  { x: 332, height: 276, fill: PAINT.marigold },
  { x: 470, height: 226, fill: PAINT.dusk },
  { x: 608, height: 300, fill: "#f0782a" },
];
const BAR_WIDTH = 110;

const PHONE = `<path d="M-26 -36L-8 -40L2 -14L-9 -5Q-2 12 14 20L23 9L46 22L40 40Q28 50 8 42Q-34 24 -42 -14Q-44 -30 -26 -36Z"/>`;
const PIN = `<path fill-rule="evenodd" d="M0 -44C-26 -44 -36 -24 -34 -8C-31 14 -10 30 0 48C10 30 31 14 34 -8C36 -24 26 -44 0 -44ZM0 -24A15 15 0 1 1 0 6A15 15 0 1 1 0 -24Z"/>`;
const CALENDAR = `<path fill-rule="evenodd" d="M-40 -32H-26V-44H-13V-32H13V-44H26V-32H40V42H-40ZM-28 -8V30H28V-8Z"/><path d="M-16 8L-5 18L18 -4L24 4L-5 30L-23 15Z"/>`;
const LETTER = `<path d="M-46 -32H46L0 6Z"/><path d="M-46 -18L0 20L46 -18V34H-46Z"/>`;

const symbols = [PHONE, PIN, CALENDAR, LETTER].map((shape, index) => `<g transform="translate(${BARS[index].x + BAR_WIDTH / 2} 570)">${shape}</g>`).join("");

const SHEET = `
  <rect x="160" y="92" width="622" height="564" fill="#22385a"/>
  <rect x="142" y="72" width="628" height="566" fill="#f5e3c6"/>
  ${flower(212, 130, 34)}
  <rect x="268" y="115" width="230" height="30" fill="${PAINT.crust}"/>
  <rect x="176" y="${BASELINE}" width="560" height="13" fill="${PAINT.crust}"/>
  <g fill="${PAINT.crust}">${symbols}</g>`;

const bars = BARS.map(({ x, height, fill }) => `<rect x="${x}" y="${BASELINE - height}" width="${BAR_WIDTH}" height="${height}" fill="${fill}"/>`).join("");

/** Calls, directions, bookings and emails, each with a bar. The picture has no figures, because nobody's results are ours to invent. */
export const REPORT: Scene = {
  id: "report",
  width: 912,
  height: 720,
  seed: 83,
  layers: [
    { name: "ground", ground: PAINT.dusk, slab: true, svg: SHEET },
    { name: "bars", ground: PAINT.marigold, svg: bars },
  ],
};
