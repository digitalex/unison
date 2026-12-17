import { useEffect, useState } from "react";
import Button from "../ui/Button.jsx";
import Field from "../ui/Field.jsx";
import { Input } from "../ui/Input.jsx";
import { REVIEW_POLICIES, reviewPolicyOf } from "../reviewPolicy.js";

// Settings → General: the workspace's name, canvas URL and product URL, and
// how agents land pull requests (review policy, #458).
export default function General({ workspace, call, onError }) {
  const saved = { name: workspace.name, canvas_url: workspace.canvas_url, product_url: workspace.product_url || "" };
  const [form, setForm] = useState(saved);
  const [status, setStatus] = useState("");
  const dirty = form.name !== saved.name || form.canvas_url !== saved.canvas_url || form.product_url !== saved.product_url;
  // Follow edits made elsewhere (live updates) while nothing is typed here.
  useEffect(() => {
    if (!dirty) setForm(saved);
  }, [workspace.name, workspace.canvas_url, workspace.product_url]);
  const save = async (e) => {
    e.preventDefault();
    try {
      await call("PATCH", "", form);
      setStatus("Saved");
    } catch (err) {
      onError(err.message);
    }
  };
  const field = (key) => ({
    value: form[key],
    onChange: (e) => {
      setStatus("");
      setForm({ ...form, [key]: e.target.value });
    },
  });
  return (
    <>
      <form className="form" onSubmit={save}>
        <Field label="Name">
          <Input required {...field("name")} />
        </Field>
        <Field label="Canvas URL">
          <Input placeholder="https://isocan.io/p/…" {...field("canvas_url")} />
        </Field>
        <Field label="Product URL">
          <Input type="url" placeholder="https://example.com" {...field("product_url")} />
        </Field>
        <div className="actions-row">
          <Button variant="primary" type="submit" disabled={!dirty}>
            Save
          </Button>
          {dirty && (
            <Button type="button" onClick={() => setForm(saved)}>
              Reset
            </Button>
          )}
          {status && !dirty && (
            <span className="muted" role="status">
              {status}
            </span>
          )}
        </div>
      </form>
      <ReviewPolicy workspace={workspace} call={call} onError={onError} />
    </>
  );
}

// ReviewPolicy picks how agents land PRs. It saves on click, apart from the
// form above, and only people may change it (the server answers 403 to agents).
function ReviewPolicy({ workspace, call, onError }) {
  const [busy, setBusy] = useState(false);
  const current = reviewPolicyOf(workspace);
  const choose = async (next) => {
    if (busy || next === current) return;
    setBusy(true);
    try {
      await call("PATCH", "", { review_policy: next });
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const selected = REVIEW_POLICIES.find((p) => p.id === current);
  return (
    <div className="field review-policy">
      <span className="field-label" id="review-policy-label">
        Review policy
      </span>
      <div className="review-policy-control">
        <div className="seg" role="group" aria-labelledby="review-policy-label">
          {REVIEW_POLICIES.map((p) => (
            <button key={p.id} type="button" aria-pressed={p.id === current} disabled={busy} onClick={() => choose(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
        <p className="field-description">{selected.description}</p>
      </div>
    </div>
  );
}
