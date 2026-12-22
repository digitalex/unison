package store

import (
	"cmp"
	"context"
	"slices"
)

// ChatTopic is an active backlog item or idea discussion thread that appears
// as a topic under Chat (#423).
type ChatTopic struct {
	Key             string `json:"key"`
	Kind            string `json:"kind"` // "item" or "idea"
	ID              int64  `json:"id"`   // item display number or idea ID
	Title           string `json:"title"`
	Status          string `json:"status"`
	MessageCount    int    `json:"message_count"`
	LatestMessageID int64  `json:"latest_message_id"`
	LatestAt        int64  `json:"latest_at"`
	UnreadCount     int    `json:"unread_count"`
}

// ListTopics returns the workspace's active chat topics for actor: open ideas
// and non-done backlog items that have at least one chat message, ordered by
// most recent message first (latest_at DESC, latest_message_id DESC), with
// per-topic unread counts computed from actor's general and topic read markers.
func (s *Store) ListTopics(ctx context.Context, actor *Participant) ([]ChatTopic, error) {
	readState, err := s.GetReadState(ctx, actor)
	if err != nil {
		return nil, err
	}
	generalSeen := readState.UpTo
	topicSeen := readState.Topics

	var out []ChatTopic
	err = s.readIdeas(ctx, func(t *tx) error {
		// Non-done backlog items with at least one message.
		irows, err := t.Query(`SELECT i.id, COALESCE(i.number, i.id), i.title, i.status,
				COUNT(m.id), MAX(m.id), MAX(m.created_at)
			FROM items i
			JOIN messages m ON m.workspace_id = i.workspace_id AND m.item_id = i.id
			WHERE i.workspace_id = ? AND i.status <> ?
			GROUP BY i.id, i.number, i.title, i.status`, actor.WorkspaceID, StatusDone)
		if err != nil {
			return err
		}
		type rawItemTopic struct {
			realID int64
			topic  ChatTopic
		}
		var itemTopics []rawItemTopic
		for irows.Next() {
			var realID, num, latestID, latestAt int64
			var title, status string
			var count int
			if err := irows.Scan(&realID, &num, &title, &status, &count, &latestID, &latestAt); err != nil {
				irows.Close()
				return err
			}
			key := itemTopicKey(num)
			itemTopics = append(itemTopics, rawItemTopic{
				realID: realID,
				topic: ChatTopic{
					Key:             key,
					Kind:            "item",
					ID:              num,
					Title:           title,
					Status:          status,
					MessageCount:    count,
					LatestMessageID: latestID,
					LatestAt:        latestAt,
				},
			})
		}
		irows.Close()
		if err := irows.Err(); err != nil {
			return err
		}
		for _, rt := range itemTopics {
			seen := generalSeen
			if topicSeen[rt.topic.Key] > seen {
				seen = topicSeen[rt.topic.Key]
			}
			var unread int
			if err := t.QueryRow(`SELECT COUNT(*) FROM messages WHERE workspace_id = ? AND item_id = ? AND id > ? AND author_id <> ?`,
				actor.WorkspaceID, rt.realID, seen, actor.ID).Scan(&unread); err != nil {
				return err
			}
			rt.topic.UnreadCount = unread
			out = append(out, rt.topic)
		}

		// Open ideas with at least one message.
		drows, err := t.Query(`SELECT d.id, d.title, d.status,
				COUNT(m.id), MAX(m.id), MAX(m.created_at)
			FROM ideas d
			JOIN messages m ON m.workspace_id = d.workspace_id AND m.idea_id = d.id
			WHERE d.workspace_id = ? AND d.status = ?
			GROUP BY d.id, d.title, d.status`, actor.WorkspaceID, IdeaOpen)
		if err != nil {
			return err
		}
		var ideaTopics []ChatTopic
		for drows.Next() {
			var id, latestID, latestAt int64
			var title, status string
			var count int
			if err := drows.Scan(&id, &title, &status, &count, &latestID, &latestAt); err != nil {
				drows.Close()
				return err
			}
			ideaTopics = append(ideaTopics, ChatTopic{
				Key:             ideaTopicKey(id),
				Kind:            "idea",
				ID:              id,
				Title:           title,
				Status:          status,
				MessageCount:    count,
				LatestMessageID: latestID,
				LatestAt:        latestAt,
			})
		}
		drows.Close()
		if err := drows.Err(); err != nil {
			return err
		}
		for _, dt := range ideaTopics {
			seen := generalSeen
			if topicSeen[dt.Key] > seen {
				seen = topicSeen[dt.Key]
			}
			var unread int
			if err := t.QueryRow(`SELECT COUNT(*) FROM messages WHERE workspace_id = ? AND idea_id = ? AND id > ? AND author_id <> ? AND body <> ''`,
				actor.WorkspaceID, dt.ID, seen, actor.ID).Scan(&unread); err != nil {
				return err
			}
			dt.UnreadCount = unread
			out = append(out, dt)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	slices.SortFunc(out, func(a, b ChatTopic) int {
		if c := cmp.Compare(b.LatestAt, a.LatestAt); c != 0 {
			return c
		}
		if c := cmp.Compare(b.LatestMessageID, a.LatestMessageID); c != 0 {
			return c
		}
		return cmp.Compare(a.Key, b.Key)
	})
	if out == nil {
		out = []ChatTopic{}
	}
	return out, nil
}
