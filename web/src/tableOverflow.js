// Overflow cues for wide Markdown tables in the artifact viewer (#475). Pure
// geometry, no DOM, so the rules are testable with `node --test`.

// A sub-pixel slack: browsers report fractional widths and scroll offsets
// that can leave a "fitting" table 0.5px wider than its box.
const SLACK = 1;

export const NO_OVERFLOW = Object.freeze({ overflows: false, fadeLeft: false, fadeRight: false });

// tableEdges says whether a scroll box overflows horizontally and which edges
// hide columns: fadeLeft once it is scrolled away from the start, fadeRight
// until it reaches the end.
export function tableEdges({ scrollLeft = 0, scrollWidth = 0, clientWidth = 0 } = {}) {
  const hidden = scrollWidth - clientWidth;
  if (!(hidden > SLACK)) return NO_OVERFLOW;
  const left = Math.max(0, Math.abs(scrollLeft)); // RTL boxes report negative offsets
  return { overflows: true, fadeLeft: left > SLACK, fadeRight: left < hidden - SLACK };
}

// sameEdges lets a listener skip a state update when nothing changed.
export function sameEdges(a, b) {
  return a.overflows === b.overflows && a.fadeLeft === b.fadeLeft && a.fadeRight === b.fadeRight;
}

// stickyFirstColumn says whether the expanded view should pin the first
// column: only when it is narrow enough (a third of the box or less) to leave
// room for the rest to scroll past it.
export function stickyFirstColumn(firstColumnWidth, boxWidth) {
  return firstColumnWidth > 0 && boxWidth > 0 && firstColumnWidth <= boxWidth / 3;
}
