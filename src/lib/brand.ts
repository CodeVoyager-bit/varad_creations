/**
 * The Varad mark: a script "V" in a ring of leaves, the small form of the round logo. Drawn in a 64x64 box;
 * the header, app icons and bills use these shapes. The files in public/brand, public/icons, public/offline.html
 * and src/app are copies: `npx tsx scripts/brand-files.ts` writes them again (then raise CACHE in public/sw.js).
 */
export const BLUE = "#2f52a0";

const f = (n: number) => +n.toFixed(1);

/** Leafy sprigs up both sides of a circle, from the bottom to the top. */
export function wreath({ c, r, sprigs, pairs, len, wid, stem }: { c: number; r: number; sprigs: number; pairs: number; len: number; wid: number; stem: number }, colour: string) {
  let leaves = "";
  let stems = "";
  const leaf = (x: number, y: number, a: number, l: number, w: number) => {
    const [dx, dy] = [Math.cos(a) * l, Math.sin(a) * l];
    const [nx, ny] = [-Math.sin(a) * w, Math.cos(a) * w];
    leaves += `M${f(x)} ${f(y)}Q${f(x + dx * 0.5 + nx)} ${f(y + dy * 0.5 + ny)} ${f(x + dx)} ${f(y + dy)}Q${f(x + dx * 0.4 - nx * 0.3)} ${f(y + dy * 0.4 - ny * 0.3)} ${f(x)} ${f(y)}Z`;
  };
  for (const side of [-1, 1])
    for (let s = 0; s < sprigs; s++) {
      const at = (t: number) => {
        const a = ((90 - (side * (s + 0.03 + t * 0.8) * 180) / sprigs) * Math.PI) / 180;
        return [c + r * Math.cos(a), c + r * Math.sin(a)];
      };
      for (let i = 0; i <= pairs; i++) {
        const t = i / pairs;
        const [[x, y], [u, v]] = [at(t), at(t + 0.01)];
        const a = Math.atan2(v - y, u - x);
        const l = len * (0.62 + 0.55 * Math.sin(Math.PI * (t * 0.85 + 0.1)));
        const open = ((40 - 14 * t) * Math.PI) / 180;
        stems += `${i ? "L" : "M"}${f(x)} ${f(y)}`;
        if (i === pairs) leaf(x, y, a, l * 0.8, wid * 0.5);
        else {
          leaf(x, y, a - open, l, -wid);
          leaf(x, y, a + open, l, wid);
        }
      }
    }
  return `<path fill="${colour}" d="${leaves}"/><path fill="none" stroke="${colour}" stroke-width="${stem}" stroke-linecap="round" d="${stems}"/>`;
}

/** The V (Lobster, as a shape), `h` tall and centred in the 64x64 box. */
const v = (h: number, colour: string) => `<path transform="translate(${f(32 - 0.461 * h)} ${f(32 + h / 2)}) scale(${h / 75})" fill="${colour}" d="M26.4 0L24.8-68.3Q17.7-65.6 13.8-60Q9.9-54.3 9.9-46.1Q9.9-42.4 10.6-41Q11.3-39.5 11.3-39.3Q5.9-39.3 3.3-41.6Q0.6-43.8 0.6-49Q0.6-55.4 5.9-61.5Q11.1-67.5 19.3-71.2Q27.5-75 35.7-75Q37.1-75 39.7-74.8L40.6-13.3L61.6-74.5L68.6-74.5L40.8 0"/>`;

export const markShapes = (colour = BLUE) => wreath({ c: 32, r: 26.5, sprigs: 3, pairs: 4, len: 7.6, wid: 2.2, stem: 0.9 }, colour) + v(28, colour);

const tile = (inner: string, radius: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${radius}" fill="${BLUE}"/>${inner}</svg>`;
/** App icon: the mark in white on blue. `radius` 0 and a smaller `scale` for icons the phone crops itself. */
export const tileSvg = ({ radius = 15, scale = 0.84 } = {}) => tile(`<g transform="translate(${f(32 - 32 * scale)} ${f(32 - 32 * scale)}) scale(${scale})">${markShapes("#fff")}</g>`, radius);
/** Browser tab: leaves would be a blur at 16px, so only the V. */
export const tabSvg = () => tile(v(42, "#fff"), 15);
/** One colour on transparent: Android shows notification badges as a silhouette. */
export const badgeSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${v(56, "#fff")}</svg>`;
