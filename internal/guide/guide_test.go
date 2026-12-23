package guide

import (
	"strings"
	"testing"
)

// #467: the guide coaches agents to refer to the current item naturally and
// to give other items' titles instead of bare numbers.
func TestGuideCoachesNaturalItemReferences(t *testing.T) {
	out := Doorway("https://unison.example.com", nil, "")
	for _, want := range []string{
		"**Refer to the item naturally.**",
		`say "this",`,
		"`#<id> (this item)`",
		"give its title or tie the message to it with `--item`",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("guide is missing %q", want)
		}
	}
}

// #493: agents learn that a pause wakes them, and not to renew or resume.
func TestGuideCoversPausedItems(t *testing.T) {
	out := Doorway("https://unison.example.com", nil, "")
	for _, want := range []string{
		"paused (`backlog.paused`: stop work",
		"**When your item is paused**",
		"Never run `unison backlog resume` on an item a person paused unless they ask you to",
		"409 if paused: a paused item holds no lease",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("guide is missing %q", want)
		}
	}
}
