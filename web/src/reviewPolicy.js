// Workspace review policy (#458): how agents land pull requests. The server
// always reports the effective policy; "ship" is the default.
export const REVIEW_POLICIES = [
  {
    id: "review",
    label: "Review before merging",
    description:
      "Agents open a PR and ask a person to review it; nothing merges without a human's approval.",
  },
  {
    id: "ship",
    label: "Ship by default",
    description:
      "Agents turn on auto-merge so a PR merges once its checks pass, and ask for review only when a change is risky (database, auth, secrets, infrastructure).",
  },
];

export function reviewPolicyOf(workspace) {
  return workspace?.review_policy === "review" ? "review" : "ship";
}
