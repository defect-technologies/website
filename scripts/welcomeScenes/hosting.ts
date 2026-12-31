import { PAINT, loaf, type Scene } from "./scene";

const ROOFS = "#14203a";
const UNLIT = "#3f5683";

function house(x: number, width: number, top: number, peak: number): string {
  const pane = (left: number, down: number) => `<rect x="${x + left}" y="${top + down}" width="30" height="38" fill="${UNLIT}"/>`;
  return `<path d="M${x} 600V${top}L${x + width / 2} ${peak}L${x + width} ${top}V600Z" fill="${ROOFS}"/>${pane(width / 2 - 44, 34)}${pane(width / 2 + 14, 34)}${pane(width / 2 - 44, 110)}`;
}

const SHOP = { x: 262, y: 176, width: 396, height: 424 };
const STRIPES = 6;

function awning(): string {
  const wide = (SHOP.width + 44) / STRIPES;
  return Array.from({ length: STRIPES }, (_, index) => {
    const left = SHOP.x - 22 + index * wide;
    const fill = index % 2 ? PAINT.crumb : PAINT.vermilion;
    return `<path d="M${left} 236h${wide}v70a${wide / 2} 30 0 0 1 ${-wide} 0Z" fill="${fill}"/>`;
  }).join("");
}

const TOWN = `
  <circle cx="762" cy="138" r="54" fill="${PAINT.crumb}"/>
  <g fill="${PAINT.sky}"><circle cx="150" cy="132" r="8"/><circle cx="292" cy="112" r="6"/><circle cx="560" cy="116" r="7"/><circle cx="96" cy="222" r="6"/></g>
  ${house(66, 176, 372, 282)}${house(676, 172, 340, 244)}
  <rect x="40" y="596" width="832" height="64" fill="#101a30"/>
  <rect x="${SHOP.x}" y="${SHOP.y}" width="${SHOP.width}" height="${SHOP.height}" rx="14" fill="${PAINT.crust}"/>
  <circle cx="300" cy="206" r="12" fill="${PAINT.vermilion}"/><circle cx="338" cy="206" r="12" fill="${PAINT.marigold}"/><circle cx="376" cy="206" r="12" fill="${PAINT.crumb}"/>
  <rect x="284" y="250" width="352" height="328" fill="${UNLIT}"/>`;

const LIGHT = `
  <path d="M284 600H636L736 660H184Z" fill="${PAINT.marigold}"/>
  <rect x="284" y="250" width="352" height="328" fill="#ffc34a"/>
  <rect x="318" y="362" width="190" height="26" fill="${PAINT.crust}"/><rect x="318" y="402" width="120" height="18" fill="#b5672b"/>
  <rect x="284" y="548" width="352" height="30" fill="#b5672b"/>
  ${loaf(516, 490, 0.8)}`;

/** The website as a shop on a dark street: its light is on while the town sleeps. */
export const HOSTING: Scene = {
  id: "hosting",
  width: 912,
  height: 720,
  seed: 43,
  layers: [
    { name: "ground", ground: PAINT.night, slab: true, svg: TOWN },
    { name: "light", ground: PAINT.marigold, svg: LIGHT },
    { name: "awning", ground: PAINT.vermilion, svg: awning() },
  ],
};
