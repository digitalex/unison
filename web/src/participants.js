// assignableParticipants filters workspace participants for backlog Assignee
// dropdowns: revoked participants are excluded unless one is already the
// item's current assignee (so an existing assignment still displays cleanly).
export function assignableParticipants(participants = [], currentAssigneeId = 0) {
  return participants.filter((p) => !p.revoked_at || (currentAssigneeId && p.id === currentAssigneeId));
}
