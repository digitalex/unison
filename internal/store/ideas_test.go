package store

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

// TestIdeas (#917): add, list, edit and discuss ideas, with events;
// validation; only the author deletes a comment; ideas go with their
// workspace.
func TestIdeas(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()
	if _, _, err := s.AddIdea(ctx, a, "  ", "body"); !errors.Is(err, ErrInvalid) {
		t.Errorf("AddIdea without a title err = %v, want ErrInvalid", err)
	}
	d, evs, err := s.AddIdea(ctx, a, "  Dark mode  ", " Maybe **later** ")
	if err != nil {
		t.Fatal(err)
	}
	if d.Title != "Dark mode" || d.Body != "Maybe **later**" || d.Status != IdeaOpen || d.CreatedBy != a.ID || d.PromotedItemID != nil {
		t.Errorf("added = %+v", d)
	}
	if len(evs) != 1 || evs[0].Type != "idea.added" || evs[0].ActorID != a.ID {
		t.Errorf("add events = %+v", evs)
	}
	second, _, err := s.AddIdea(ctx, b, "Offline sync", "")
	if err != nil {
		t.Fatal(err)
	}
	list, err := s.ListIdeas(ctx, a.WorkspaceID, "")
	if err != nil || len(list) != 2 || list[0].ID != second.ID || list[1].ID != d.ID {
		t.Fatalf("list = %+v, %v (want newest first)", list, err)
	}
	if _, err := s.ListIdeas(ctx, a.WorkspaceID, "bogus"); !errors.Is(err, ErrInvalid) {
		t.Errorf("list bogus status err = %v, want ErrInvalid", err)
	}
	// Ideas don't show up in the backlog.
	if items, _, _ := s.ListBacklog(ctx, a.WorkspaceID, "all"); len(items) != 0 {
		t.Errorf("backlog = %+v, want empty", items)
	}

	title := "Dark theme"
	got, evs, err := s.UpdateIdea(ctx, b, d.ID, IdeaPatch{Title: &title})
	if err != nil || got.Title != title || got.Body != d.Body || len(evs) != 1 || evs[0].Type != "idea.updated" {
		t.Fatalf("edit = %+v, %+v, %v", got, evs, err)
	}
	empty := " "
	if _, _, err := s.UpdateIdea(ctx, b, d.ID, IdeaPatch{Title: &empty}); !errors.Is(err, ErrInvalid) {
		t.Errorf("edit to empty title err = %v, want ErrInvalid", err)
	}

	if _, _, err := s.AddIdeaComment(ctx, b, d.ID, " "); !errors.Is(err, ErrInvalid) {
		t.Errorf("empty comment err = %v, want ErrInvalid", err)
	}
	c, evs, err := s.AddIdeaComment(ctx, b, d.ID, "Yes please, @Alex")
	if err != nil {
		t.Fatal(err)
	}
	if len(evs) != 1 || evs[0].Type != "message.created" {
		t.Fatalf("comment events = %+v", evs)
	}
	var cm Message
	if err := json.Unmarshal(evs[0].Data, &cm); err != nil || cm.ID != c.ID || cm.IdeaID == nil || *cm.IdeaID != d.ID || cm.Idea == nil || cm.Idea.ID != d.ID {
		t.Errorf("comment event data = %+v, %v", cm, err)
	}
	if got, err := s.GetIdea(ctx, a.WorkspaceID, d.ID); err != nil || got.CommentCount != 1 {
		t.Errorf("idea comment count = %+v, %v", got, err)
	}
	if _, err := s.DeleteIdeaComment(ctx, a, d.ID, c.ID); !errors.Is(err, ErrForbidden) {
		t.Errorf("deleting another's comment err = %v, want ErrForbidden", err)
	}
	if evs, err := s.DeleteIdeaComment(ctx, b, d.ID, c.ID); err != nil || len(evs) != 1 || evs[0].Type != "message.deleted" {
		t.Errorf("delete comment = %+v, %v", evs, err)
	}
	if comments, err := s.ListIdeaComments(ctx, a.WorkspaceID, d.ID); err != nil || len(comments) != 0 {
		t.Errorf("comments after delete = %+v, %v", comments, err)
	}
	s.AddIdeaComment(ctx, a, second.ID, "Needs a design first")

	// Another workspace's participant can't see or touch them.
	other, _, _ := s.CreateWorkspace(ctx, "Other", "", "")
	stranger, _, _, err := s.Join(ctx, other.ID, "Eve", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.AddIdeaComment(ctx, stranger, d.ID, "hi"); !errors.Is(err, ErrNotFound) {
		t.Errorf("comment from another workspace err = %v, want ErrNotFound", err)
	}
	if _, _, err := s.PromoteIdea(ctx, stranger, d.ID, 0); !errors.Is(err, ErrNotFound) {
		t.Errorf("promote from another workspace err = %v, want ErrNotFound", err)
	}

	evs, err = s.DeleteIdea(ctx, a, d.ID)
	if err != nil || len(evs) != 1 || evs[0].Type != "idea.deleted" {
		t.Fatalf("delete = %+v, %v", evs, err)
	}
	if _, err := s.GetIdea(ctx, a.WorkspaceID, d.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("get deleted err = %v, want ErrNotFound", err)
	}

	if err := s.DeleteWorkspace(ctx, a.WorkspaceID, 0); err != nil {
		t.Fatal(err)
	}
	var n int
	s.db.QueryRow(`SELECT (SELECT COUNT(*) FROM ideas) + (SELECT COUNT(*) FROM idea_comments)`).Scan(&n)
	if n != 0 {
		t.Errorf("%d ideas and comments left after deleting the workspace", n)
	}
}

// TestPromoteIdea (#917, #423): "Move to backlog" adds an item carrying the
// idea's title and body, attaches the idea's chat thread to the new item so
// the conversation stays one thread, marks the idea promoted to it, and
// records all events in one transaction; promoting twice is a conflict.
func TestPromoteIdea(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()
	s.AddItem(ctx, a, "Existing", "", 0)
	d, _, err := s.AddIdea(ctx, a, "Dark mode", "Users keep asking for it.")
	if err != nil {
		t.Fatal(err)
	}
	m1, _, err := s.AddIdeaComment(ctx, b, d.ID, "Start with the sidebar")
	if err != nil {
		t.Fatal(err)
	}
	m2, _, err := s.AddIdeaComment(ctx, a, d.ID, "Agreed.\nThen the chat.")
	if err != nil {
		t.Fatal(err)
	}
	if m2.ParentID == nil || *m2.ParentID != m1.ID {
		t.Fatalf("second idea comment parent = %v, want %d", m2.ParentID, m1.ID)
	}

	out, evs, err := s.PromoteIdea(ctx, b, d.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	it := out.Item
	if it.Title != "Dark mode" || it.Position != 1 || it.Status != StatusOpen || it.CreatedBy != b.ID {
		t.Errorf("item = %+v", it)
	}
	for _, want := range []string{"Users keep asking for it.", "idea 1", "unison idea show 1"} {
		if !strings.Contains(it.Body, want) {
			t.Errorf("item body lacks %q:\n%s", want, it.Body)
		}
	}
	// The idea's chat thread is now the backlog item's thread.
	itemComments, err := s.ListComments(ctx, a.WorkspaceID, it.ID)
	if err != nil || len(itemComments) != 2 || itemComments[0].ID != m1.ID || itemComments[1].ID != m2.ID {
		t.Fatalf("item comments after promote = %+v, %v", itemComments, err)
	}
	if itemComments[0].ItemID == nil || *itemComments[0].ItemID != it.ID {
		t.Errorf("migrated message item_id = %v, want %d", itemComments[0].ItemID, it.ID)
	}
	// Posting a follow-up on the backlog item stays in the same thread and is visible on the idea too.
	m3, _, err := s.AddComment(ctx, b, it.ID, "On it now")
	if err != nil {
		t.Fatal(err)
	}
	if m3.ParentID == nil || *m3.ParentID != m1.ID {
		t.Errorf("follow-up item comment parent = %v, want %d", m3.ParentID, m1.ID)
	}
	ideaComments, err := s.ListIdeaComments(ctx, a.WorkspaceID, d.ID)
	if err != nil || len(ideaComments) != 3 || ideaComments[2].ID != m3.ID {
		t.Errorf("idea comments after item follow-up = %+v, %v", ideaComments, err)
	}

	if out.Idea.Status != IdeaPromoted || out.Idea.PromotedItemID == nil || *out.Idea.PromotedItemID != it.ID || *out.Idea.PromotedBy != b.ID || out.Idea.PromotedAt == nil {
		t.Errorf("idea = %+v", out.Idea)
	}
	var types []string
	for _, e := range evs {
		types = append(types, e.Type)
	}
	if strings.Join(types, ",") != "backlog.added,message.updated,message.updated,idea.promoted" {
		t.Errorf("events = %v", types)
	}
	if titles := titles(t, s, a.WorkspaceID); strings.Join(titles, ",") != "Dark mode,Existing" {
		t.Errorf("backlog = %v, want the promoted idea on top", titles)
	}
	if _, _, err := s.PromoteIdea(ctx, a, d.ID, 0); !errors.Is(err, ErrConflict) {
		t.Errorf("second promote err = %v, want ErrConflict", err)
	}
	if open, _ := s.ListIdeas(ctx, a.WorkspaceID, ""); len(open) != 0 {
		t.Errorf("open ideas = %+v, want none", open)
	}
	if promoted, _ := s.ListIdeas(ctx, a.WorkspaceID, IdeaPromoted); len(promoted) != 1 || promoted[0].CommentCount != 3 {
		t.Errorf("promoted ideas = %+v", promoted)
	}
	// The item outlives the idea, and the idea its item.
	if _, err := s.DeleteItem(ctx, a, it.ID); err != nil {
		t.Fatalf("deleting the promoted item: %v", err)
	}
	if got, err := s.GetIdea(ctx, a.WorkspaceID, d.ID); err != nil || got.Status != IdeaPromoted {
		t.Errorf("idea after its item was deleted = %+v, %v", got, err)
	}

	// An idea without body or discussion still says where it came from.
	bare, _, _ := s.AddIdea(ctx, a, "Bare", "")
	out, _, err = s.PromoteIdea(ctx, a, bare.ID, 0)
	if err != nil || !strings.HasPrefix(out.Item.Body, "_Moved here from idea") || strings.Contains(out.Item.Body, "Discussion") {
		t.Errorf("bare promote = %+v, %v", out, err)
	}
}

// TestIdeaLegacyCommentsAndChatPost (#423): legacy idea_comments rows stay
// visible alongside chat messages posted via Post(IdeaID) and AddIdeaComment.
func TestIdeaLegacyCommentsAndChatPost(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()
	d, _, err := s.AddIdea(ctx, a, "Legacy idea", "Body")
	if err != nil {
		t.Fatal(err)
	}
	// Insert a legacy row directly into idea_comments.
	_, err = s.db.ExecContext(ctx, `INSERT INTO idea_comments (idea_id, workspace_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)`,
		d.ID, a.WorkspaceID, a.ID, "Old legacy comment", 1000)
	if err != nil {
		t.Fatal(err)
	}
	// Post into the idea thread via chat Post(IdeaID) and via AddIdeaComment.
	idCopy := d.ID
	m1, _, err := s.Post(ctx, b, NewMessage{Body: "Posted from chat", IdeaID: &idCopy})
	if err != nil {
		t.Fatal(err)
	}
	m2, _, err := s.AddIdeaComment(ctx, a, d.ID, "Reply from idea view")
	if err != nil {
		t.Fatal(err)
	}
	if m2.ParentID == nil || *m2.ParentID != m1.ID {
		t.Errorf("m2 parent = %v, want %d", m2.ParentID, m1.ID)
	}
	list, err := s.ListIdeaComments(ctx, a.WorkspaceID, d.ID)
	if err != nil || len(list) != 3 {
		t.Fatalf("ListIdeaComments = %+v, %v", list, err)
	}
	if !list[0].Legacy || list[0].Body != "Old legacy comment" {
		t.Errorf("first entry = %+v, want legacy comment", list[0])
	}
	if list[1].Legacy || list[1].ID != m1.ID || list[2].Legacy || list[2].ID != m2.ID {
		t.Errorf("chat entries = %+v, %+v", list[1], list[2])
	}
	// Also appears in general chat stream with Idea metadata.
	allMsgs, err := s.ListMessages(ctx, a.WorkspaceID, 50)
	if err != nil || len(allMsgs) != 2 || allMsgs[0].Idea == nil || allMsgs[0].Idea.ID != d.ID {
		t.Errorf("ListMessages = %+v, %v", allMsgs, err)
	}
	// Cannot link a message to both item and idea.
	it, _, _ := s.AddItem(ctx, a, "Some item", "", 0)
	if _, _, err := s.Post(ctx, a, NewMessage{Body: "both", ItemID: &it.ID, IdeaID: &idCopy}); !errors.Is(err, ErrInvalid) {
		t.Errorf("both item_id and idea_id err = %v, want ErrInvalid", err)
	}
}

// TestChatTopicsAndPerTopicRead (#423): active topics, ordering, unread counts,
// and per-topic read state independent of general chat read_up_to.
func TestChatTopicsAndPerTopicRead(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()

	openItem, _, _ := s.AddItem(ctx, a, "Open item", "", 0)
	doneItem, _, _ := s.AddItem(ctx, a, "Done item", "", 0)
	emptyItem, _, _ := s.AddItem(ctx, a, "Empty item", "", 0)
	_ = emptyItem
	s.CloseItem(ctx, a, doneItem.ID, "finished")

	openIdea, _, _ := s.AddIdea(ctx, a, "Open idea", "")
	emptyIdea, _, _ := s.AddIdea(ctx, a, "Empty idea", "")
	_ = emptyIdea

	// General chat message, done item message, open item message, open idea message.
	genMsg, _, _ := s.Post(ctx, b, NewMessage{Body: "General hello"})
	s.AddComment(ctx, b, doneItem.ID, "Closed item chat")
	itemMsg, _, _ := s.AddComment(ctx, b, openItem.ID, "Item discussion")
	ideaMsg, _, _ := s.AddIdeaComment(ctx, b, openIdea.ID, "Idea discussion")

	topics, err := s.ListTopics(ctx, a)
	if err != nil {
		t.Fatal(err)
	}
	if len(topics) != 2 {
		t.Fatalf("topics = %+v, want 2 (open idea + open item)", topics)
	}
	// Ordered by most recent message: openIdea (latest) then openItem.
	if topics[0].Key != "idea-1" || topics[0].UnreadCount != 1 {
		t.Errorf("topics[0] = %+v, want idea-1 with 1 unread", topics[0])
	}
	if topics[1].Key != "item-1" || topics[1].UnreadCount != 1 {
		t.Errorf("topics[1] = %+v, want item-1 with 1 unread", topics[1])
	}

	// Mark idea-1 read: clears idea-1's unread without advancing general read_up_to!
	if _, _, err := s.MarkTopicRead(ctx, a, "idea-1", ideaMsg.ID); err != nil {
		t.Fatal(err)
	}
	state, err := s.GetReadState(ctx, a)
	if err != nil {
		t.Fatal(err)
	}
	if state.UpTo != 0 {
		t.Errorf("general read_up_to = %d, want 0 (unchanged)", state.UpTo)
	}
	if state.Topics["idea-1"] != ideaMsg.ID {
		t.Errorf("topic read state = %+v, want idea-1=%d", state.Topics, ideaMsg.ID)
	}
	topics, _ = s.ListTopics(ctx, a)
	if topics[0].UnreadCount != 0 || topics[1].UnreadCount != 1 {
		t.Errorf("after marking idea-1 read: topics = %+v", topics)
	}

	// Marking general chat read up to itemMsg clears item-1 too, while genMsg was earlier.
	_ = genMsg
	if _, _, err := s.MarkRead(ctx, a, itemMsg.ID); err != nil {
		t.Fatal(err)
	}
	topics, _ = s.ListTopics(ctx, a)
	if topics[0].UnreadCount != 0 || topics[1].UnreadCount != 0 {
		t.Errorf("after general MarkRead: topics = %+v", topics)
	}
}
