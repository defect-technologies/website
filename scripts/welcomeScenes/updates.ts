import { PAINT, browserWindow, flower, type Scene } from "./scene";

const SHADOW = "#66788f";
const ENVELOPE = "translate(330 420) rotate(-7)";

/** Where the photo belongs on the page. The envelope's photo flies here. */
const SLOT = { x: 726, y: 212, width: 420, height: 268 };

const DESK = `
  <rect x="694" y="104" width="512" height="544" rx="16" fill="${SHADOW}"/>
  <g transform="${ENVELOPE}">
    <path d="M-216 -118H250V190H-216Z" fill="${SHADOW}"/>
    <path d="M-236 -136L0 -322L236 -136Z" fill="#d6a865"/>
    <rect x="-236" y="-138" width="472" height="300" fill="#b98546"/>
  </g>
  ${browserWindow(680, 84, 512, 544)}
  ${flower(752, 174, 24)}
  <g fill="${PAINT.crust}"><rect x="790" y="164" width="150" height="20"/><rect x="726" y="506" width="300" height="30"/></g>
  <g fill="${PAINT.crumbShade}"><rect x="${SLOT.x}" y="${SLOT.y}" width="${SLOT.width}" height="${SLOT.height}"/><rect x="726" y="554" width="400" height="16"/><rect x="726" y="584" width="330" height="16"/></g>`;

const CAKE = `
  <rect x="${SLOT.x}" y="${SLOT.y}" width="${SLOT.width}" height="${SLOT.height}" fill="#fffaf0"/>
  <rect x="${SLOT.x + 16}" y="${SLOT.y + 16}" width="${SLOT.width - 32}" height="${SLOT.height - 32}" fill="${PAINT.dusk}"/>
  <g transform="translate(936 0)">
    <ellipse cx="0" cy="436" rx="150" ry="17" fill="${PAINT.crumb}"/>
    <rect x="-112" y="326" width="224" height="106" fill="${PAINT.crust}"/>
    <rect x="-112" y="370" width="224" height="20" fill="${PAINT.crumb}"/>
    <path d="M-120 334V304Q-120 284 -96 284H96Q120 284 120 304V334q-14 26-30 4q-14 34-34 2q-16 22-32-2q-18 38-40 0q-16 24-34 0q-18 30-36-2q-18 18-34-2Z" fill="${PAINT.marigold}"/>
    <circle cx="-56" cy="268" r="19" fill="#e2421b"/><circle cx="0" cy="264" r="19" fill="#e2421b"/><circle cx="56" cy="268" r="19" fill="#e2421b"/>
  </g>`;

const POCKET = `
  <g transform="${ENVELOPE}">
    <path d="M-236 -138L0 26L236 -138V162H-236Z" fill="${PAINT.crumb}"/>
    <path d="M-236 162L-28 6Q0 -14 28 6L236 162Z" fill="#e9c78f"/>
    <text x="0" y="132" text-anchor="middle" font-family="Big Shoulders" font-weight="900" font-size="150" fill="${PAINT.vermilion}">@</text>
  </g>`;

/** A new photo arrives in an email and ends up on the website. */
export const UPDATES: Scene = {
  id: "updates",
  width: 1280,
  height: 720,
  seed: 59,
  layers: [
    { name: "ground", ground: PAINT.sky, slab: true, svg: DESK },
    { name: "photo", ground: PAINT.vermilion, svg: CAKE },
    { name: "pocket", ground: PAINT.crumb, svg: POCKET },
  ],
};
