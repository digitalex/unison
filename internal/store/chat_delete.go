package store

import (
	"context"
	"fmt"
)

// MessageDeleted is the data of a message.deleted event: which message went,
// never what it said (#489). Removed is true when its row is gone; false when
// it stays as a tombstone (a thread root with replies, Deleted and with an
// empty body) so the thread keeps its root.
type MessageDeleted struct {
	ID          int64        `json:"id"`
	WorkspaceID string       `json:"workspace_id"`
	AuthorID    int64        `json:"author_id"`
	ParentID    *int64       `json:"parent_id,omitempty"`
	ItemID      *int64       `json:"item_id,omitempty"`
	Item        *MessageItem `json:"item,omitempty"`
	IdeaID      *int64       `json:"idea_id,omitempty"`
	Idea        *MessageIdea `json:"idea,omitempty"`
	CreatedAt   int64        `json:"created_at"`
	Deleted     bool         `json:"deleted"`
	Removed     bool         `json:"removed"`
}

func deletedEvent(m *Message, removed bool) MessageDeleted {
	return MessageDeleted{
		ID:          m.ID,
		WorkspaceID: m.WorkspaceID,
		AuthorID:    m.AuthorID,
		ParentID:    m.ParentID,
		ItemID:      m.ItemID,
		Item:        m.Item,
		IdeaID:      m.IdeaID,
		Idea:        m.Idea,
		CreatedAt:   m.CreatedAt,
		Deleted:     true,
		Removed:     removed,
	}
}

// DeleteMessage deletes a chat message or thread reply; only its author may
// (#489). Its reactions and action requests go with it. A thread root with
// replies stays as a tombstone (empty body and details, Deleted) so its
// replies keep their thread and none is promoted out of context; deleting
// the last reply under a tombstone removes the tombstone too. A missing or
// already deleted message is ErrNotFound. Records message.deleted, without
// the body, for each message affected.
func (s *Store) DeleteMessage(ctx context.Context, actor *Participant, messageID int64) ([]Event, error) {
	return s.tx(ctx, func(t *tx, log *eventLog) error {
		m, err := scanMessage(t.QueryRow(selectMessages+` WHERE m.id = ? AND m.workspace_id = ?`, messageID, actor.WorkspaceID))
		if err == nil && m.Deleted {
			err = ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("message %d: %w", messageID, err)
		}
		if m.AuthorID != actor.ID {
			return fmt.Errorf("%w: only the author can delete a message", ErrForbidden)
		}
		if _, err := t.Exec(`DELETE FROM reactions WHERE message_id = ?`, m.ID); err != nil {
			return err
		}
		if _, err := t.Exec(`DELETE FROM message_actions WHERE message_id = ?`, m.ID); err != nil {
			return err
		}
		replies, err := countReplies(t, actor.WorkspaceID, m.ID)
		if err != nil {
			return err
		}
		if replies > 0 {
			if _, err := t.Exec(`UPDATE messages SET body = '', details = '' WHERE id = ?`, m.ID); err != nil {
				return err
			}
			return log.add(actor.WorkspaceID, "message.deleted", actor.ID, deletedEvent(m, false))
		}
		if _, err := t.Exec(`DELETE FROM messages WHERE id = ?`, m.ID); err != nil {
			return err
		}
		if err := log.add(actor.WorkspaceID, "message.deleted", actor.ID, deletedEvent(m, true)); err != nil {
			return err
		}
		if m.ParentID == nil {
			return nil
		}
		// The last reply under a tombstone takes the tombstone with it.
		root, err := scanMessage(t.QueryRow(selectMessages+` WHERE m.id = ? AND m.workspace_id = ?`, *m.ParentID, actor.WorkspaceID))
		if err != nil || !root.Deleted {
			return nil
		}
		if left, err := countReplies(t, actor.WorkspaceID, root.ID); err != nil || left > 0 {
			return err
		}
		if _, err := t.Exec(`DELETE FROM messages WHERE id = ?`, root.ID); err != nil {
			return err
		}
		return log.add(actor.WorkspaceID, "message.deleted", actor.ID, deletedEvent(root, true))
	})
}

func countReplies(t *tx, wsID string, rootID int64) (int, error) {
	var n int
	err := t.QueryRow(`SELECT COUNT(*) FROM messages WHERE workspace_id = ? AND parent_id = ?`, wsID, rootID).Scan(&n)
	return n, err
}
