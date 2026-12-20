import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Maximize2 } from "lucide-react";
import Button from "./Button.jsx";
import Dialog from "./Dialog.jsx";
import { NO_OVERFLOW, sameEdges, stickyFirstColumn, tableEdges } from "../tableOverflow.js";

// TableFrame wraps a wide Markdown table in the artifact viewer (#475). The
// table scrolls inside its focusable region as before; when it overflows,
// fades on the hidden edges follow the scroll position, resizes and layout
// changes, and an Expand control opens the whole table in a near-fullscreen
// dialog with a sticky header row (and a sticky first column when it is
// narrow). Tables that fit get no extra chrome.
export default function TableFrame({ label, children }) {
  const wrap = useRef(null);
  const [edges, setEdges] = useState(NO_OVERFLOW);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const next = tableEdges(el);
      setEdges((prev) => (sameEdges(prev, next) ? prev : next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    el.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      el.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      ro?.disconnect();
    };
  }, []);

  const classes = ["md-table-frame", edges.fadeLeft && "fade-left", edges.fadeRight && "fade-right"].filter(Boolean).join(" ");
  return (
    <div className={classes}>
      <div className="md-table-viewport">
        <div ref={wrap} className="md-table-wrap" role="region" aria-label={label} tabIndex={0}>
          {children}
        </div>
      </div>
      {edges.overflows && (
        <div className="md-table-tools">
          <Button variant="ghost" size="small" className="md-table-expand" onClick={() => setExpanded(true)}>
            <Maximize2 aria-hidden="true" />
            Expand
          </Button>
        </div>
      )}
      {expanded && (
        <Dialog title={label} className="md-table-dialog" onClose={() => setExpanded(false)}>
          <ExpandedTable label={label}>{children}</ExpandedTable>
        </Dialog>
      )}
    </div>
  );
}

// ExpandedTable is the dialog's scroll box: both axes scroll, the header row
// sticks to the top, and the first column sticks to the left when narrow.
function ExpandedTable({ label, children }) {
  const box = useRef(null);
  const [stickyFirst, setStickyFirst] = useState(false);
  // Measured once the dialog is shown and laid out (its showModal runs in the
  // parent's effect, after this one), and again whenever the box resizes.
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => {
      const first = el.querySelector("tr > :first-child");
      setStickyFirst(stickyFirstColumn(first?.getBoundingClientRect().width ?? 0, el.clientWidth));
    };
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    const frame = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(frame);
      ro?.disconnect();
    };
  }, []);
  return (
    <div ref={box} className={stickyFirst ? "md-table-expanded sticky-first" : "md-table-expanded"} role="region" aria-label={`${label}, expanded`} tabIndex={0}>
      {children}
    </div>
  );
}
