package server

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

func TestSchedulesAPI(t *testing.T) {
	ts, st := newServer(t)
	u, _ := st.LoginWithProvider(t.Context(), "github", store.Profile{Subject: "ada", Name: "Ada"})
	userTok, _, _ := st.CreateSession(t.Context(), u.ID, store.SessionCLI, "")
	_, ws := call(t, "POST", ts.URL+"/api/workspaces", userTok, `{"name":"Recurring"}`)
	wsID := ws["id"].(string)
	_, token, _, _, _ := st.JoinAsUser(t.Context(), wsID, u.ID, "Ada", "")
	base := ts.URL + "/api/workspaces/" + wsID + "/schedules"

	if status, _ := call(t, "POST", base, "", `{"title":"Triage","cadence":"daily"}`); status != http.StatusUnauthorized {
		t.Errorf("unauthenticated add = %d, want 401", status)
	}
	if status, _ := call(t, "POST", base, token, `{"title":"Triage","cadence":"monthly"}`); status != http.StatusBadRequest {
		t.Errorf("monthly = %d, want 400", status)
	}
	status, sc := call(t, "POST", base, token, `{"title":"Deps","body":"Update dependencies","cadence":"weekly","weekday":"fri"}`)
	if status != http.StatusCreated || sc["weekday"] != "fri" || sc["next_due_at"] == nil {
		t.Fatalf("add = %d %v", status, sc)
	}
	one := base + "/" + strconv.Itoa(int(sc["id"].(float64)))
	if status, got := call(t, "PATCH", one, token, `{"cadence":"hourly"}`); status != http.StatusOK || got["cadence"] != "hourly" || got["weekday"] != nil {
		t.Errorf("edit to hourly = %d %v", status, got)
	}
	if status, got := call(t, "PATCH", one, token, `{"cadence":"daily"}`); status != http.StatusOK || got["cadence"] != "daily" || got["weekday"] != nil {
		t.Errorf("edit = %d %v", status, got)
	}
	if _, body := getAs(t, base, token); !strings.Contains(body, `"title":"Deps"`) {
		t.Errorf("list = %s", body)
	}
	if status, _ := call(t, "POST", one+"/run", "", ""); status != http.StatusUnauthorized {
		t.Errorf("unauthenticated run = %d, want 401", status)
	}
	status, run := call(t, "POST", one+"/run", token, "")
	if item, _ := run["item"].(map[string]any); status != http.StatusOK || run["added"] != true || item["title"] != "Deps" || item["position"] != float64(1) {
		t.Errorf("run = %d %v, want Deps added on top", status, run)
	}
	if status, run := call(t, "POST", one+"/run", token, ""); status != http.StatusOK || run["added"] != false {
		t.Errorf("run while open = %d %v, want added false", status, run)
	}
	if status, _ := call(t, "DELETE", one, token, ""); status != http.StatusOK {
		t.Errorf("remove = %d", status)
	}
	if status, _ := call(t, "POST", one+"/run", token, ""); status != http.StatusNotFound {
		t.Errorf("run removed = %d, want 404", status)
	}
	if status, _ := call(t, "DELETE", one, token, ""); status != http.StatusNotFound {
		t.Errorf("remove twice = %d, want 404", status)
	}

	// On-demand routines (#419): reject weekday, serialize next_due_at: 0, switch cadences, and run manually.
	if status, _ := call(t, "POST", base, token, `{"title":"Cut release","cadence":"on_demand","weekday":"mon"}`); status != http.StatusBadRequest {
		t.Errorf("on_demand with weekday = %d, want 400", status)
	}
	status, manual := call(t, "POST", base, token, `{"title":"Cut release","body":"Tag and publish","cadence":"on_demand"}`)
	if status != http.StatusCreated || manual["cadence"] != "on_demand" || manual["next_due_at"] != float64(0) || manual["weekday"] != nil {
		t.Fatalf("add on_demand = %d %v", status, manual)
	}
	manualURL := base + "/" + strconv.Itoa(int(manual["id"].(float64)))
	if status, got := call(t, "PATCH", manualURL, token, `{"cadence":"daily"}`); status != http.StatusOK || got["cadence"] != "daily" || got["next_due_at"].(float64) <= 0 {
		t.Errorf("on_demand → daily = %d %v", status, got)
	}
	if status, got := call(t, "PATCH", manualURL, token, `{"cadence":"on_demand"}`); status != http.StatusOK || got["cadence"] != "on_demand" || got["next_due_at"] != float64(0) {
		t.Errorf("daily → on_demand = %d %v", status, got)
	}
	if status, run := call(t, "POST", manualURL+"/run", token, ""); status != http.StatusOK || run["added"] != true {
		t.Errorf("run on_demand = %d %v, want added=true", status, run)
	}
}
