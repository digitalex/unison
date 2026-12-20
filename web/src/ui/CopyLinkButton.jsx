import { useEffect, useRef, useState } from "react";
import { Check, Link2 } from "lucide-react";
import Button from "./Button.jsx";
import { copyTextToClipboard } from "../clipboard.js";

const COPIED_FEEDBACK_MS = 1500;

export function resolveAbsoluteUrl(
  href,
  origin = typeof window !== "undefined" ? window.location?.origin : "http://localhost",
) {
  try {
    return new URL(href, origin || "http://localhost").href;
  } catch {
    return String(href ?? "");
  }
}

export { copyTextToClipboard };

export default function CopyLinkButton({
  href,
  label = "Copy link",
  title = "Copy link",
  className = "",
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const onCopy = async (e) => {
    e.stopPropagation();
    const url = resolveAbsoluteUrl(href);
    const ok = await copyTextToClipboard(url);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setCopied(false);
    }, COPIED_FEEDBACK_MS);
  };

  const classes = ["copy-link-btn", copied && "copied", className].filter(Boolean).join(" ");
  return (
    <Button
      type="button"
      iconOnly
      variant="ghost"
      className={classes}
      aria-label={copied ? "Copied link" : label}
      title={copied ? "Copied link" : title}
      data-copied={copied ? "true" : undefined}
      onClick={onCopy}
    >
      {copied ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
    </Button>
  );
}
