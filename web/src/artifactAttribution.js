// Who an agent-made artifact is attributed to (#484): an agent shows the
// member who sponsors it (as chat does with "· agent of …") and, in the
// viewer, the model it says it runs on. Humans, and participants not in the
// loaded directory, get no attribution, so labels fall back to the plain
// name with no empty parentheses or dangling separators.
//
// The artifacts screen is for workspace members only. If artifacts are ever
// shown to non-members (#437), they must not see these names.

// agentAttribution returns { sponsor, model } for an agent participant, or
// null for a human or an unknown id.
export function agentAttribution(participants, id) {
  if (!id || !Array.isArray(participants)) return null;
  const p = participants.find((x) => x.id === id);
  const sponsor = p?.sponsor?.display_name?.trim();
  if (!sponsor) return null;
  return { sponsor, model: (p.model || "").trim() };
}

// rowAttribution is the list row's suffix: " · agent of Alex".
export function rowAttribution(attribution) {
  return attribution ? ` · agent of ${attribution.sponsor}` : "";
}

// viewerAttribution is the viewer's suffix: " (agent of Alex · <model>)", or
// " (agent of Alex)" when the agent reported no model.
export function viewerAttribution(attribution) {
  if (!attribution) return "";
  return ` (agent of ${attribution.sponsor}${attribution.model ? ` · ${attribution.model}` : ""})`;
}
