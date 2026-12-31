import { PAINT, browserWindow, loaf, type Scene } from "./scene";

const FRAME = { x: 158, y: 316, width: 640, height: 168 };
const HANDLE = 26;

const handles = [
  [FRAME.x, FRAME.y],
  [FRAME.x + FRAME.width, FRAME.y],
  [FRAME.x, FRAME.y + FRAME.height],
  [FRAME.x + FRAME.width, FRAME.y + FRAME.height],
]
  .map(([x, y]) => `<rect x="${x - HANDLE / 2}" y="${y - HANDLE / 2}" width="${HANDLE}" height="${HANDLE}"/>`)
  .join("");

const PAGE = `
  <rect x="124" y="84" width="1000" height="574" rx="16" fill="#b8690a"/>
  ${browserWindow(106, 62, 1000, 574)}
  <clipPath id="page"><rect x="106" y="62" width="1000" height="574" rx="16"/></clipPath>
  <g clip-path="url(#page)">${loaf(950, 610, 1.35)}</g>
  <text x="180" y="272" font-family="Bagel Fat One" font-size="136" fill="${PAINT.crust}">Now open</text>
  <rect x="${FRAME.x}" y="${FRAME.y}" width="${FRAME.width}" height="${FRAME.height}" fill="#f8ebd6" stroke="${PAINT.dusk}" stroke-width="9"/>
  <g fill="${PAINT.dusk}">${handles}</g>
  <g fill="${PAINT.crumbShade}"><rect x="180" y="530" width="500" height="20"/><rect x="180" y="570" width="400" height="20"/></g>`;

const WORDS = `<text x="184" y="444" font-family="Bagel Fat One" font-size="136" fill="${PAINT.vermilion}">Sundays!</text>`;

/** Drawn point down at the origin, then leaned over to the right. */
const PENCIL = `
  <g transform="translate(786 452) rotate(42)">
    <path d="M0 0L-36 -92H36Z" fill="#dca25c"/>
    <path d="M0 0L-14 -36H14Z" fill="${PAINT.crust}"/>
    <rect x="-36" y="-390" width="72" height="300" fill="${PAINT.vermilion}"/>
    <rect x="-36" y="-390" width="24" height="300" fill="#f28a2e"/>
    <rect x="14" y="-390" width="22" height="300" fill="#a32a0c"/>
    <rect x="-38" y="-424" width="76" height="38" fill="${PAINT.steel}"/>
    <path d="M-36 -424V-452Q-36 -476 0 -476T36 -452V-424Z" fill="${PAINT.dusk}"/>
  </g>`;

/** The owner writes a new line on their own page. */
export const EDITOR: Scene = {
  id: "editor",
  width: 1280,
  height: 720,
  seed: 71,
  layers: [
    { name: "ground", ground: PAINT.marigold, slab: true, svg: PAGE },
    { name: "words", ground: PAINT.vermilion, svg: WORDS },
    { name: "pencil", ground: PAINT.vermilion, svg: PENCIL },
  ],
};
