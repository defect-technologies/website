import { PAINT, flower, loaf, type Scene } from "./scene";

const SCREEN = { x: 224, y: 120, width: 832, height: 546 };

const LAPTOP = `
  <path d="M96 742H1184L1250 822Q1252 846 1226 846H54Q28 846 30 822Z" fill="#8d2208"/>
  <rect x="186" y="84" width="908" height="640" rx="30" fill="${PAINT.crust}"/>
  <rect x="${SCREEN.x}" y="${SCREEN.y}" width="${SCREEN.width}" height="${SCREEN.height}" fill="${PAINT.crumb}"/>
  <path d="M110 722H1170L1236 796H44Z" fill="${PAINT.steel}"/>
  <path d="M190 734H1090L1112 762H168Z" fill="#6d6560"/>
  <path d="M520 772H760L768 790H512Z" fill="#a39a8e"/>
  <path d="M44 796H1236Q1236 822 1206 822H74Q44 822 44 796Z" fill="#8a8178"/>`;

const steam = (x: number) => `<path d="M${x} 330c-26-34 24-52 0-88s10-42-6-62" />`;

const SITE = `
  <clipPath id="screen"><rect x="${SCREEN.x}" y="${SCREEN.y}" width="${SCREEN.width}" height="${SCREEN.height}"/></clipPath>
  <g clip-path="url(#screen)">
    <rect x="${SCREEN.x}" y="${SCREEN.y}" width="${SCREEN.width}" height="${SCREEN.height}" fill="${PAINT.marigold}"/>
    ${flower(288, 178, 30)}
    <g fill="${PAINT.crust}">
      <rect x="800" y="168" width="58" height="17"/><rect x="882" y="168" width="58" height="17"/><rect x="964" y="168" width="58" height="17"/>
      <g font-family="Bagel Fat One" font-size="80"><text x="260" y="322">Bread worth</text><text x="260" y="404">waking up for</text></g>
      <rect x="264" y="470" width="224" height="76" rx="8"/>
    </g>
    <rect x="302" y="499" width="148" height="18" fill="${PAINT.crumb}"/>
    <g fill="none" stroke="${PAINT.crumb}" stroke-width="15" stroke-linecap="round" transform="translate(16 66)">${steam(800)}${steam(872)}${steam(944)}</g>
    <path d="M520 640L1070 606V680H520Z" fill="#b5672b"/>
    ${loaf(884, 548, 1.6)}
  </g>`;

/** A laptop with a primed, empty screen. The knife paints the bakery's website onto it. */
export const WEBSITE: Scene = {
  id: "website",
  width: 1280,
  height: 960,
  seed: 31,
  layers: [
    { name: "ground", ground: PAINT.vermilion, slab: true, svg: LAPTOP },
    { name: "site", ground: PAINT.marigold, svg: SITE },
  ],
};
