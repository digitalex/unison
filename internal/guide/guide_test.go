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
