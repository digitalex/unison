package store

import (
	"context"
	"fmt"
	"testing"
)

func TestItemsNeedingYou(t *testing.T) {
	me, other := int64(1), int64(2)
	ptr := func(v int64) *int64 { return &v }
	items := []Item{
		{ID: 10, Status: StatusOpen},                        // open TODO for me
		{ID: 11, Status: StatusOpen},                        // my TODO, snoozed
		{ID: 12, Status: StatusInProgress, AssigneeID: &me}, // assigned to me
		{ID: 13, Status: StatusOpen},                        // TODO for someone else
		{ID: 14, Status: StatusDone, AssigneeID: &me},       // done: never
		{ID: 15, Status: StatusPaused},                      // my snooze has ended
		{ID: 16, Status: StatusOpen, AssigneeID: &other},    // nothing for me
		{ID: 17, Status: StatusOpen},                        // my TODO, already done
	}
	now := int64(1000)
	todos := []Todo{
		{ItemID: ptr(10), AssigneeID: me, Status: TodoStatusOpen},
		{ItemID: ptr(11), AssigneeID: me, Status: TodoStatusOpen, SnoozedUntil: ptr(now + 1)},
		{ItemID: ptr(13), AssigneeID: other, Status: TodoStatusOpen},
		{ItemID: ptr(15), AssigneeID: me, Status: TodoStatusOpen, SnoozedUntil: ptr(now)},
		{ItemID: ptr(17), AssigneeID: me, Status: TodoStatusDone},
		{AssigneeID: me, Status: TodoStatusOpen}, // not linked to an item
	}
	ids := func(list []Item) string {
		var out []int64
		for _, it := range list {
			out = append(out, it.ID)
		}
		return fmt.Sprint(out)
	}
	if got := ids(ItemsNeedingYou(items, todos, me, now)); got != "[10 12 15]" {
		t.Errorf("needs me = %s, want [10 12 15]", got)
	}
	// Once the snooze ends, the item comes back.
	if got := ids(ItemsNeedingYou(items, todos, me, now+1)); got != "[10 11 12 15]" {
		t.Errorf("after the snooze = %s, want [10 11 12 15]", got)
	}
	// Someone else's snooze is no business of mine; they see their own.
	if got := ids(ItemsNeedingYou(items, todos, other, now)); got != "[13 16]" {
		t.Errorf("needs other = %s, want [13 16]", got)
	}
}

func TestFilterItemsNeedingYou(t *testing.T) {
	f := newActionFixture(t)
	ctx := context.Background()
	asked, _, _ := f.s.AddItem(ctx, f.wren, "Asked", "", 0)
	mine, _, _ := f.s.AddItem(ctx, f.wren, "Mine", "", 0)
	f.s.AddItem(ctx, f.wren, "Unrelated", "", 0)
	id := asked.ID
	if _, _, err := f.s.CreateTodo(ctx, f.wren, TodoInput{Title: "OK?", AssigneeID: f.alex.ID, ItemID: &id}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := f.s.AssignItem(ctx, f.wren, mine.ID, f.alex.ID); err != nil {
		t.Fatal(err)
	}
	list, _, err := f.s.ListBacklogSection(ctx, f.ws.ID, "", "")
	if err != nil {
		t.Fatal(err)
	}
	got, err := f.s.FilterItemsNeedingYou(ctx, f.ws.ID, list, f.alex)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Title != "Asked" || got[1].Title != "Mine" {
		t.Errorf("alex needs %+v, want Asked and Mine", got)
	}
	if got, _ := f.s.FilterItemsNeedingYou(ctx, f.ws.ID, list, f.bob); len(got) != 0 {
		t.Errorf("bob needs %+v, want none", got)
	}
}
