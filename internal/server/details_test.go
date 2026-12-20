package server

import (
	"net/http"
	"strconv"
	"testing"
)

func TestMessageDetailsAPI(t *testing.T) {
	ts, st := newServer(t)
	ws, _, _ := st.CreateWorkspace(t.Context(), "W", "", "")
	_, token, _, _ := joinMember(t, st, ws.ID, "Ada", "")
	base := ts.URL + "/api/workspaces/" + ws.ID

	status, m := call(t, "POST", base+"/messages", token, `{"body":"Deploy done","details":"step 1\nstep 2"}`)
	if status != http.StatusCreated || m["details"] != "step 1\nstep 2" {
		t.Fatalf("post message = %d %v", status, m)
	}
	id := strconv.Itoa(int(m["id"].(float64)))
	if status, got := call(t, "GET", base+"/messages/"+id, token, ""); status != http.StatusOK || got["details"] != "step 1\nstep 2" {
		t.Errorf("get message = %d %v", status, got)
	}
	if status, got := call(t, "POST", base+"/messages", token, `{"body":"plain"}`); status != http.StatusCreated || got["details"] != nil {
		t.Errorf("plain message = %d %v (details should be omitted)", status, got)
	}

	_, item := call(t, "POST", base+"/backlog", token, `{"title":"Billing"}`)
	num := strconv.Itoa(int(item["number"].(float64)))
	if status, got := call(t, "POST", base+"/backlog/"+num+"/comments", token, `{"body":"Found it","details":"trace"}`); status != http.StatusCreated || got["details"] != "trace" {
		t.Errorf("item comment = %d %v", status, got)
	}

	_, idea := call(t, "POST", base+"/ideas", token, `{"title":"Dark mode"}`)
	ideaID := strconv.Itoa(int(idea["id"].(float64)))
	if status, got := call(t, "POST", base+"/ideas/"+ideaID+"/comments", token, `{"body":"Sketch","details":"| a |"}`); status != http.StatusCreated || got["details"] != "| a |" {
		t.Errorf("idea comment = %d %v", status, got)
	}
}
