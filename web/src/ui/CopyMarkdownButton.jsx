import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import Button from "./Button.jsx";
import { copyTextToClipboard } from "../clipboard.js";
import { createCopyFeedback } from "../copyFeedback.js";

// Copies a chat message's raw Markdown source (#485): selecting the rendered
// message loses links, emphasis and code fences. Only the body is copied,
// not the folded details. createCopyFeedback shows "Copied" only once the
// clipboard write succeeds and drops a result that arrives after the body
// changed or the message unmounted.
export default function CopyMarkdownButton({ text, className = "" }) {
  const [copied, setCopied] = useState(false);
  const feedback = useRef(null);

  useEffect(() => {
    const f = createCopyFeedback({ copy: copyTextToClipboard, onChange: setCopied });
    feedback.current = f;
    return () => {
      f.dispose();
      if (feedback.current === f) feedback.current = null;
    };
  }, []);
  useEffect(() => () => feedback.current?.reset(), [text]);

  if (!text) return null;
  return (
    <Button
      type="button"
      iconOnly
      variant="ghost"
      className={["copy-markdown-btn", copied && "copied", className].filter(Boolean).join(" ")}
      aria-label={copied ? "Copied Markdown" : "Copy message as Markdown"}
      title={copied ? "Copied" : "Copy Markdown"}
      data-copied={copied ? "true" : undefined}
      onClick={(e) => {
        e.stopPropagation();
        feedback.current?.copy(text);
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </Button>
  );
}
