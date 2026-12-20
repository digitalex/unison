import { ChevronRight } from "lucide-react";
import { MemoMarkdown } from "./Markdown.jsx";

// MessageDetails (#473) shows a message's or comment's supporting material
// (logs, diffs, long tables) folded under its short body. It is a native
// <details>, so the closed content stays in the DOM and the browser's
// find-in-page can open it on a match. It sits outside MessageFold: the
// long-message fold applies to the body only.
export function detailsLineCount(details = "") {
  const text = details.trim();
  return text ? text.split("\n").length : 0;
}

export default function MessageDetails({ details, currentItemNumber }) {
  const lines = detailsLineCount(details || "");
  if (!lines) return null;
  return (
    <details className="msg-details">
      <summary className="msg-details-summary">
        <ChevronRight className="msg-details-chevron" aria-hidden="true" />
        Details
        <span className="msg-details-count">
          {lines} line{lines === 1 ? "" : "s"}
        </span>
      </summary>
      <div className="msg-details-body">
        <MemoMarkdown text={details} currentItemNumber={currentItemNumber} />
      </div>
    </details>
  );
}
