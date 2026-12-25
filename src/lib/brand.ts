/**
 * The Varad mark: a "V" that is also a paper cone full of namkeen, with a curry leaf. Drawn in a 64x64 box;
 * everything that shows it (header, app icons, share picture) uses these shapes. The files in public/brand,
 * public/offline.html and src/app/icon.svg are copies: `npx tsx scripts/brand-files.ts` writes them again.
 */
export const BURGUNDY = "#861c30";
export const CREAM = "#fff6e5";

export const markShapes = (v: string = BURGUNDY) =>
  `<path d="M14 21.5C10.5 15 16 10 20.5 11.5 21 5.5 28 3 32 6.7 36 3 43 5.5 43.5 11.5 48 10 53.5 15 50 21.5L32 56Z" fill="#f7ab2b"/>` +
  `<g fill="#e4830f"><circle cx="24.3" cy="17.5" r="2.7"/><circle cx="32.7" cy="13" r="2.7"/><circle cx="40.2" cy="18.5" r="2.7"/><circle cx="31.3" cy="24" r="2.7"/><circle cx="33.5" cy="33.5" r="2.7"/></g>` +
  `<g transform="translate(48.3 13.5) rotate(40) scale(.9)"><path d="M0 0C-5.4-4-5.4-11.5 0-17 5.4-11.5 5.4-4 0 0Z" fill="#2f9e4f"/><path d="M0-1.5V-11" stroke="#fff" stroke-opacity=".6" stroke-width="1.2" stroke-linecap="round"/></g>` +
  `<path d="M6.6 21h8.6c1.5 0 2.8.9 3.4 2.2L32 50.7l13.4-27.5c.6-1.3 1.9-2.2 3.4-2.2h8.6c2.4 0 4 2.5 2.9 4.7L37.7 58.9c-2.3 4.7-9.1 4.7-11.4 0L3.7 25.7c-1.1-2.2.5-4.7 2.9-4.7Z" fill="${v}"/>`;

/** App icon: the mark in cream on burgundy. `radius` 0 and a smaller `scale` for icons the phone crops itself. */
export const tileSvg = ({ radius = 15, scale = 0.72 } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${radius}" fill="${BURGUNDY}"/><g transform="translate(${(32 - 32 * scale).toFixed(2)} ${(32 - 32.5 * scale).toFixed(2)}) scale(${scale})">${markShapes(CREAM)}</g></svg>`;

/** One colour on transparent: Android shows notification badges as a silhouette. */
export const badgeSvg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff"><path d="M14 17.5C10.5 12 16 7 20.5 8.5 21 2.5 28 0 32 3.7 36 0 43 2.5 43.5 8.5 48 7 53.5 12 50 17.5Z"/><path d="M6.6 21h8.6c1.5 0 2.8.9 3.4 2.2L32 50.7l13.4-27.5c.6-1.3 1.9-2.2 3.4-2.2h8.6c2.4 0 4 2.5 2.9 4.7L37.7 58.9c-2.3 4.7-9.1 4.7-11.4 0L3.7 25.7c-1.1-2.2.5-4.7 2.9-4.7Z"/></svg>`;
