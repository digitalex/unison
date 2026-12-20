import { useSyncExternalStore } from "react";
import Button from "./ui/Button.jsx";
import { versionWatch } from "./updatePrompt.js";

// A floating prompt for a newer frontend build (#451). It is fixed to the
// viewport, so it neither shifts the layout nor takes the place of an error
// banner, and it reloads only when asked.
export default function UpdateBar({ watch = versionWatch }) {
  const { available } = useSyncExternalStore(watch.subscribe, watch.getSnapshot, watch.getSnapshot);
  if (!available) return null;
  return (
    <div role="status" className="update-bar">
      <span>A new version of Unison is available.</span>
      <Button variant="primary" size="small" onClick={() => window.location.reload()}>
        Reload
      </Button>
      <Button variant="ghost" size="small" onClick={() => watch.dismiss()}>
        Later
      </Button>
    </div>
  );
}
