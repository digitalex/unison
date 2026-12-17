package guide

import (
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// The landing bullet and the workspace table follow review_policy (#458).
func TestDoorwayReviewPolicy(t *testing.T) {
	ws := func(policy string) *store.Workspace {
		return &store.Workspace{ID: "ws_1", Name: "W", ReviewPolicy: policy}
	}
	ship := Doorway("https://u.test", ws(store.ReviewPolicyShip), "")
	review := Doorway("https://u.test", ws(store.ReviewPolicyReview), "")
	generic := Doorway("https://u.test", nil, "")

	for name, doc := range map[string]string{"ship": ship, "no workspace": generic} {
		if !strings.Contains(doc, "* **Turn on auto-merge** (`gh pr merge --auto --squash <url>`)") || strings.Contains(doc, "Don't turn on auto-merge") {
			t.Errorf("%s guide lacks the auto-merge bullet", name)
		}
		if !strings.Contains(doc, "the `close --note`.\n* **Turn on auto-merge**") {
			t.Errorf("%s guide: landing bullet not on its own line", name)
		}
	}
	if !strings.Contains(ship, "| Landing policy | **ship** — turn on auto-merge unless the PR is risky |") {
		t.Error("ship guide lacks the Landing policy row")
	}
	if strings.Contains(generic, "| Landing policy |") {
		t.Error("guide without a workspace shows a Landing policy row")
	}

	if strings.Contains(review, "**Turn on auto-merge**") || strings.Contains(review, "gh pr merge --auto") {
		t.Error("review guide still tells agents to turn on auto-merge")
	}
	for _, want := range []string{
		"| Landing policy | **review** — a human approves every PR before it merges; don't turn on auto-merge |",
		"the `close --note`.\n* **Don't turn on auto-merge, and don't merge yourself**",
		"--action",
	} {
		if !strings.Contains(review, want) {
			t.Errorf("review guide lacks %q", want)
		}
	}
}
