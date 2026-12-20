import { waitingLabel } from "./needsMe.js";

// The chip on backlog rows and Kanban cards for an item's open TODOs
// (#478): "Waiting on @Name", or in the accent tone "Needs you…" when the
// viewer is among the people it waits on.
export default function WaitingChip({ todos, participants, meId = 0 }) {
  const nameOf = (td) => td.assignee_name || participants.find((p) => p.id === td.assignee_id)?.name || `participant ${td.assignee_id}`;
  const { mine, text, title } = waitingLabel(todos, meId, nameOf);
  return (
    <span className={mine ? "chip waiting-chip waiting-chip-mine" : "chip waiting-chip"} title={title}>
      {text}
    </span>
  );
}
