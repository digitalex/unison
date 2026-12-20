import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import Button from "./Button.jsx";
import { copyTextToClipboard } from "../clipboard.js";
import { createCopyFeedback } from "../copyFeedback.js";

// The copy button of a fenced code block (Markdown.jsx, #463). It is a
// sibling of the <pre>, in its own column, so it never becomes part of the
// code's text and stays put while the code scrolls beside it. A polite live region announces
// the copy to screen readers.
// The theme styles buttons inline, so the per-state look (shown on hover or
// focus, the copied colour, the touch size) comes from custom properties that
// theme.css sets on .md-codeblock-copy, read here.
const STYLE = {
  width: "var(--md-codeblock-copy-size)",
  height: "var(--md-codeblock-copy-size)",
  minHeight: 0,
  padding: 0,
  color: "var(--md-codeblock-copy-color)",
};

export default function CodeCopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  const feedback = useRef(null);

  // One controller per mount (StrictMode's remount gets a fresh one); an
  // unmount drops any copy still in flight.
  useEffect(() => {
    const f = createCopyFeedback({ copy: copyTextToClipboard, onChange: setCopied });
    feedback.current = f;
    return () => {
      f.dispose();
      if (feedback.current === f) feedback.current = null;
    };
  }, []);
  // A new text invalidates a copy still in flight for the old one.
  useEffect(() => () => feedback.current?.reset(), [text]);

  const label = copied ? "Copied code" : "Copy code";
  return (
    <>
      <Button
        type="button"
        iconOnly
        variant="ghost"
        className={["md-codeblock-copy", copied && "copied"].filter(Boolean).join(" ")}
        style={STYLE}
        aria-label={label}
        title={label}
        data-copied={copied ? "true" : undefined}
        onClick={(e) => {
          e.stopPropagation();
          feedback.current?.copy(text);
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? "Code copied to clipboard" : ""}
      </span>
    </>
  );
}
