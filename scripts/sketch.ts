/** A made-up bakery's homepage: the kind of site we build, painted for the landing page. */
export const SKETCH_SIZE = { width: 1200, height: 800 };

const CRUST = "#4a1f0c";
const CRUMB = "#fbe7bd";
const CRUMB_SHADOW = "#e3bd7c";
const MARIGOLD = "#f4a51c";
const PETAL = "#e2560f";

const LOAF = { left: 548, top: 262, width: 700, height: 530 };
const BAKE_BOARD = { left: 120, top: 112, right: 470, bottom: 360 };

const TODAYS_BAKE = [
  { time: "6:30", loaf: "Country sourdough" },
  { time: "7:15", loaf: "Morning buns" },
  { time: "8:00", loaf: "Seeded rye", next: true },
  { time: "11:00", loaf: "Olive focaccia" },
];

function seededRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

type Hole = { x: number; y: number; width: number; height: number; turn: number };

const overlapsBakeBoard = (hole: Hole) =>
  hole.x + hole.width > BAKE_BOARD.left - 20 && hole.x < BAKE_BOARD.right + 20 && hole.y + hole.height > BAKE_BOARD.top - 20 && hole.y < BAKE_BOARD.bottom + 20;

/** Open sourdough crumb: elongated holes, the biggest near the middle of the loaf, none under the bake times. */
function crumbHoles(count: number): Hole[] {
  const random = seededRandom(17);
  const holes: Hole[] = [];
  while (holes.length < count) {
    const x = random() * LOAF.width;
    const y = random() * LOAF.height;
    const centred = Math.max(0, 1 - 1.6 * Math.hypot(x / LOAF.width - 0.5, y / LOAF.height - 0.5));
    const width = 8 + random() ** 1.6 * 40 * (0.4 + centred);
    const hole = { x, y, width, height: width * (0.4 + random() * 0.45), turn: -35 + random() * 70 };
    if (!overlapsBakeBoard(hole)) holes.push(hole);
  }
  return holes;
}

const holeHtml = ({ x, y, width, height, turn }: Hole) =>
  `<i style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;width:${width.toFixed(0)}px;height:${height.toFixed(0)}px;transform:rotate(${turn.toFixed(0)}deg)"></i>`;

const marigoldHtml = (size: number) =>
  `<span class="marigold" style="width:${size}px;height:${size}px">${Array.from({ length: 12 }, (_, petal) => `<b style="transform:rotate(${petal * 30}deg)"></b>`).join("")}<em></em></span>`;

const bakeRowHtml = ({ time, loaf, next }: (typeof TODAYS_BAKE)[number]) =>
  `<li class="${next ? "next" : ""}"><span class="time">${time}</span><span>${loaf}</span>${next ? marigoldHtml(34) : ""}</li>`;

export const SKETCH_HTML = `<!doctype html><html><head>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bagel+Fat+One&family=Figtree:wght@500;700&display=block">
<style>
  body { margin: 0; background: #f4f1ea; }
  #sketch { width: 1200px; height: 800px; background: ${MARIGOLD}; font-family: Figtree; color: ${CRUST}; position: relative; overflow: hidden; }
  nav { position: relative; z-index: 2; display: flex; align-items: center; justify-content: space-between; padding: 34px 64px; }
  .logo { display: flex; align-items: center; gap: 14px; font-family: 'Bagel Fat One'; font-size: 44px; }
  .links { display: flex; gap: 40px; font-size: 22px; font-weight: 700; }
  .hero { position: relative; z-index: 2; padding: 40px 64px; width: 600px; }
  h1 { font-family: 'Bagel Fat One'; font-weight: 400; font-size: 88px; line-height: 0.96; margin: 0 0 30px; }
  p { font-size: 25px; font-weight: 500; line-height: 1.4; margin: 0 0 36px; max-width: 26ch; text-wrap: balance; }
  .button { display: inline-block; background: ${CRUST}; color: ${CRUMB}; font-size: 23px; font-weight: 700; padding: 20px 34px; border-radius: 6px; box-shadow: 0 6px 0 #2b1006; }
  .loaf { position: absolute; left: ${LOAF.left}px; top: ${LOAF.top}px; width: ${LOAF.width}px; height: ${LOAF.height}px; background: ${CRUST};
    border-radius: 50% 50% 42% 42% / 66% 66% 34% 34%; transform: rotate(-6deg); }
  .crumb { position: absolute; inset: 24px 24px 28px; background: ${CRUMB}; border-radius: inherit; overflow: hidden;
    box-shadow: inset 0 0 0 10px #b9662a, inset 0 0 50px 20px #f0cf8f; }
  .crumb i { position: absolute; display: block; border-radius: 50%; background: ${CRUMB_SHADOW}; box-shadow: inset 0 3px 1px rgba(120, 66, 22, 0.4); }
  .board { position: absolute; left: ${BAKE_BOARD.left}px; top: ${BAKE_BOARD.top}px; width: ${BAKE_BOARD.right - BAKE_BOARD.left}px; transform: rotate(6deg); }
  .board h2 { font-family: 'Bagel Fat One'; font-weight: 400; font-size: 38px; margin: 0 0 12px; }
  .board ul { list-style: none; margin: 0; padding: 0; font-size: 25px; font-weight: 500; }
  .board li { display: flex; align-items: center; gap: 18px; padding: 7px 0; }
  .board .time { width: 70px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .board .next { font-weight: 700; color: ${PETAL}; }
  .marigold { position: relative; display: inline-block; flex: none; }
  .marigold b { position: absolute; left: 36%; top: 0; width: 28%; height: 50%; border-radius: 50%; background: ${PETAL}; transform-origin: 50% 100%; }
  .marigold em { position: absolute; inset: 32%; border-radius: 50%; background: ${CRUST}; }
  nav .marigold b { background: #c4400a; }
  .cutting-board { position: absolute; left: 470px; top: 718px; width: 800px; height: 140px; border-radius: 22px; background: #b5672b;
    box-shadow: inset 0 10px 0 #cf8441, 0 -4px 0 rgba(74, 31, 12, 0.25); transform: rotate(-3deg); }
  .cutting-board i { position: absolute; left: 40px; right: 40px; height: 5px; border-radius: 3px; background: #9a521f; }
  .steam { position: absolute; left: 730px; top: 96px; z-index: 1; }
</style></head><body>
<div id="sketch">
  <nav><span class="logo">${marigoldHtml(46)}Marigold</span><span class="links"><span>Menu</span><span>Visit</span><span>Order</span></span></nav>
  <svg class="steam" width="300" height="200" viewBox="0 0 300 200" fill="none" stroke="${CRUMB}" stroke-width="12" stroke-linecap="round" opacity="0.85">
    <path d="M60 190 C30 150 90 120 60 80 S70 20 50 6" />
    <path d="M150 180 C120 140 180 110 150 70 S160 30 140 14" />
    <path d="M240 190 C210 150 270 120 240 84 S250 34 232 18" />
  </svg>
  <section class="hero">
    <h1>Bread worth waking up for</h1>
    <p>Sourdough, rye and morning buns, baked before sunrise on Elm Street.</p>
    <span class="button">Order for pickup</span>
  </section>
  <div class="cutting-board"><i style="top:46px"></i><i style="top:80px;left:120px"></i></div>
  <div class="loaf"><div class="crumb">
    ${crumbHoles(170).map(holeHtml).join("")}
    <div class="board"><h2>Out of the oven</h2><ul>${TODAYS_BAKE.map(bakeRowHtml).join("")}</ul></div>
  </div></div>
</div>
</body></html>`;
