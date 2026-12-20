package store

import "context"

// "Needs me" (#478): the backlog items waiting on one person. An item
// needs participant pid when it is not done and either is assigned to them
// or has an open TODO for them that is not snoozed. A snoozed TODO stops
// counting for its assignee until the snooze ends; to everyone else it is
// still a blocker, which is why this is per person. web/src/needsMe.js
// implements the same rule for the live view.

// TodoNeedsYou reports whether td is an open, unsnoozed, item-linked TODO
// for pid at time now (Unix milliseconds).
func TodoNeedsYou(td *Todo, pid, now int64) bool {
	return td.Kind != "section_item" && td.Status == TodoStatusOpen && td.ItemID != nil &&
		td.AssigneeID == pid && (td.SnoozedUntil == nil || *td.SnoozedUntil <= now)
}

// ItemsNeedingYou returns the items of list that need pid, in their order.
func ItemsNeedingYou(list []Item, todos []Todo, pid, now int64) []Item {
	asked := map[int64]bool{}
	for i := range todos {
		if TodoNeedsYou(&todos[i], pid, now) {
			asked[*todos[i].ItemID] = true
		}
	}
	out := make([]Item, 0, len(list))
	for _, it := range list {
		if it.Status == StatusDone {
			continue
		}
		if asked[it.ID] || (it.AssigneeID != nil && *it.AssigneeID == pid) {
			out = append(out, it)
		}
	}
	return out
}

// FilterItemsNeedingYou narrows list to the items that need actor now.
func (s *Store) FilterItemsNeedingYou(ctx context.Context, wsID string, list []Item, actor *Participant) ([]Item, error) {
	todos, err := s.ListTodos(ctx, wsID, TodoFilterOpen, actor.ID)
	if err != nil {
		return nil, err
	}
	return ItemsNeedingYou(list, todos, actor.ID, s.nowMillis()), nil
}
