package store

import (
	"context"
	"database/sql"
	"fmt"
	"strconv"
	"strings"
)

// The chat read marker (#124): the newest chat message a participant has
// read, kept on the server so web, iOS and the CLI agree on what is unread.
// It only moves forward. It is private to its participant: no event is
// recorded, so others can't see what you have read.
//
// Per-topic read markers (#423) track the newest message read inside each
// item or idea topic independently of general chat's read_up_to, so reading a
// topic clears its unread dot without marking general chat read.

// ReadState is a participant's general chat read marker and per-topic read
// markers (keyed by "item-<number>" and "idea-<id>").
type ReadState struct {
	UpTo   int64            `json:"up_to"`
	Topics map[string]int64 `json:"topics,omitempty"`
}

func itemTopicKey(id int64) string { return "item-" + strconv.FormatInt(id, 10) }
func ideaTopicKey(id int64) string { return "idea-" + strconv.FormatInt(id, 10) }

// ReadUpTo returns the participant's general chat read marker (0 if nothing is read).
func (s *Store) ReadUpTo(ctx context.Context, p *Participant) (int64, error) {
	var upTo sql.NullInt64
	err := s.db.QueryRowContext(ctx, `SELECT read_up_to FROM participants WHERE id = ?`, p.ID).Scan(&upTo)
	return upTo.Int64, err
}

// GetReadState returns the participant's general chat read marker and all
// per-topic read markers (using display item numbers for "item-<n>").
func (s *Store) GetReadState(ctx context.Context, p *Participant) (*ReadState, error) {
	upTo, err := s.ReadUpTo(ctx, p)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT topic_key, read_up_to FROM topic_reads WHERE participant_id = ?`, p.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	raw := map[string]int64{}
	var itemIDs []int64
	for rows.Next() {
		var key string
		var val int64
		if err := rows.Scan(&key, &val); err != nil {
			return nil, err
		}
		if val <= 0 {
			continue
		}
		raw[key] = val
		if strings.HasPrefix(key, "item-") {
			if id, err := strconv.ParseInt(strings.TrimPrefix(key, "item-"), 10, 64); err == nil && id > 0 {
				itemIDs = append(itemIDs, id)
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(raw) == 0 {
		return &ReadState{UpTo: upTo}, nil
	}
	itemNums := map[int64]int64{}
	if len(itemIDs) > 0 {
		marks := strings.Repeat("?,", len(itemIDs))
		marks = marks[:len(marks)-1]
		args := make([]any, 0, len(itemIDs)+1)
		args = append(args, p.WorkspaceID)
		for _, id := range itemIDs {
			args = append(args, id)
		}
		irows, err := s.db.QueryContext(ctx, `SELECT id, COALESCE(number, id) FROM items WHERE workspace_id = ? AND id IN (`+marks+`)`, args...)
		if err != nil {
			return nil, err
		}
		for irows.Next() {
			var id, num int64
			if err := irows.Scan(&id, &num); err != nil {
				irows.Close()
				return nil, err
			}
			itemNums[id] = num
		}
		irows.Close()
		if err := irows.Err(); err != nil {
			return nil, err
		}
	}
	topics := map[string]int64{}
	for key, val := range raw {
		if strings.HasPrefix(key, "item-") {
			if id, err := strconv.ParseInt(strings.TrimPrefix(key, "item-"), 10, 64); err == nil {
				if num, ok := itemNums[id]; ok {
					k := itemTopicKey(num)
					if val > topics[k] {
						topics[k] = val
					}
				}
			}
			continue
		}
		topics[key] = val
	}
	if len(topics) == 0 {
		return &ReadState{UpTo: upTo}, nil
	}
	return &ReadState{UpTo: upTo, Topics: topics}, nil
}

// MarkRead moves the actor's general chat read marker up to message upTo (a
// message in their workspace), and returns the marker after the move. notified
// says whether the newly read messages include one that notified the actor's
// devices (it asked them to act, or @mentioned them), so their phone can
// clear those notifications. Marking older messages read changes nothing.
func (s *Store) MarkRead(ctx context.Context, actor *Participant, upTo int64) (marker int64, notified bool, err error) {
	var exists bool
	if err := s.db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM messages WHERE workspace_id = ? AND id = ?)`,
		actor.WorkspaceID, upTo).Scan(&exists); err != nil {
		return 0, false, err
	}
	if !exists {
		return 0, false, fmt.Errorf("message %d: %w", upTo, ErrNotFound)
	}
	old, err := s.ReadUpTo(ctx, actor)
	if err != nil {
		return 0, false, err
	}
	res, err := s.db.ExecContext(ctx, `UPDATE participants SET read_up_to = ? WHERE id = ? AND COALESCE(read_up_to, 0) < ?`,
		upTo, actor.ID, upTo)
	if err != nil {
		return 0, false, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		// Already read that far (perhaps by another of their devices just now).
		marker, err := s.ReadUpTo(ctx, actor)
		return marker, false, err
	}
	notified, err = s.notifiedBetween(ctx, actor, old, upTo)
	return upTo, notified, err
}

// MarkTopicRead moves the actor's read marker for one topic ("item-<number>"
// or "idea-<id>") up to message upTo without advancing general chat's
// read_up_to (#423).
func (s *Store) MarkTopicRead(ctx context.Context, actor *Participant, topic string, upTo int64) (marker int64, notified bool, err error) {
	dbKey, err := s.resolveTopicDBKey(ctx, actor.WorkspaceID, topic)
	if err != nil {
		return 0, false, err
	}
	var exists bool
	if err := s.db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM messages WHERE workspace_id = ? AND id = ?)`,
		actor.WorkspaceID, upTo).Scan(&exists); err != nil {
		return 0, false, err
	}
	if !exists {
		return 0, false, fmt.Errorf("message %d: %w", upTo, ErrNotFound)
	}
	generalOld, err := s.ReadUpTo(ctx, actor)
	if err != nil {
		return 0, false, err
	}
	var topicOld int64
	err = s.db.QueryRowContext(ctx, `SELECT read_up_to FROM topic_reads WHERE participant_id = ? AND topic_key = ?`,
		actor.ID, dbKey).Scan(&topicOld)
	if err != nil && err != sql.ErrNoRows {
		return 0, false, err
	}
	if topicOld >= upTo {
		return topicOld, false, nil
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO topic_reads (participant_id, topic_key, read_up_to) VALUES (?, ?, ?)
		ON CONFLICT (participant_id, topic_key) DO UPDATE SET read_up_to = CASE
			WHEN excluded.read_up_to > topic_reads.read_up_to THEN excluded.read_up_to
			ELSE topic_reads.read_up_to
		END`, actor.ID, dbKey, upTo); err != nil {
		return 0, false, err
	}
	after := generalOld
	if topicOld > after {
		after = topicOld
	}
	if upTo > after {
		notified, err = s.notifiedBetween(ctx, actor, after, upTo)
	}
	return upTo, notified, err
}

func (s *Store) resolveTopicDBKey(ctx context.Context, wsID, topic string) (string, error) {
	topic = strings.TrimSpace(topic)
	if strings.HasPrefix(topic, "item-") {
		id, err := strconv.ParseInt(strings.TrimPrefix(topic, "item-"), 10, 64)
		if err != nil || id <= 0 {
			return "", fmt.Errorf("%w: invalid topic %q", ErrInvalid, topic)
		}
		realID, err := s.ResolveItemID(ctx, wsID, id)
		if err != nil {
			return "", err
		}
		return itemTopicKey(realID), nil
	}
	if strings.HasPrefix(topic, "idea-") {
		id, err := strconv.ParseInt(strings.TrimPrefix(topic, "idea-"), 10, 64)
		if err != nil || id <= 0 {
			return "", fmt.Errorf("%w: invalid topic %q", ErrInvalid, topic)
		}
		d, err := s.GetIdea(ctx, wsID, id)
		if err != nil {
			return "", err
		}
		return ideaTopicKey(d.ID), nil
	}
	return "", fmt.Errorf("%w: invalid topic %q (want item-<id> or idea-<id>)", ErrInvalid, topic)
}

// notifiedBetween reports whether a message by someone else in (after, upTo]
// asked p to act or @mentioned p: the posts that push to p (see
// PushRecipients).
func (s *Store) notifiedBetween(ctx context.Context, p *Participant, after, upTo int64) (bool, error) {
	var asked bool
	if err := s.db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM message_actions
		WHERE workspace_id = ? AND participant_id = ? AND message_id > ? AND message_id <= ?)`,
		p.WorkspaceID, p.ID, after, upTo).Scan(&asked); err != nil || asked {
		return asked, err
	}
	rows, err := s.db.QueryContext(ctx, `SELECT body FROM messages WHERE workspace_id = ? AND author_id <> ? AND id > ? AND id <= ?`,
		p.WorkspaceID, p.ID, after, upTo)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	for rows.Next() {
		var body string
		if err := rows.Scan(&body); err != nil {
			return false, err
		}
		if mentions(body, p.Name) {
			return true, nil
		}
	}
	return false, rows.Err()
}
