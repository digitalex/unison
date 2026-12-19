// The Kanban board's Backlog column keeps paused items apart from the open
// ones (#468): a collapsible Paused sub-section at the top of the column,
// collapsed by default so claimable items stay in front, and opened while
// searching so matches inside it show (as Done (routines) does, #415).

// partitionPaused splits the column's queued items, keeping their order, into
// the open ones and the paused ones.
export function partitionPaused(items = []) {
  const open = [];
  const paused = [];
  for (const it of items) (it.status === "paused" ? paused : open).push(it);
  return { open, paused };
}

// isPausedExpanded: open while filtering, otherwise as the user left it. The
// user's own choice is not changed by a search.
export function isPausedExpanded(expanded, isFiltering = false) {
  return isFiltering ? true : Boolean(expanded);
}
