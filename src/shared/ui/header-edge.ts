/** The rows of the app's header: its name and buttons and, from tablets up, the sections. */
export const headerRows = () => [...document.querySelectorAll<HTMLElement>('.app-header > *')]

/**
 * Where the header ends now: its height is that of its letters, and it leaves with the page. By its
 * rows: in the DM's fight the first one stays in sight and the header has no box of its own (RYT-268).
 */
export const headerEdge = () =>
  Math.max(0, ...headerRows().map((row) => row.getBoundingClientRect().bottom))
