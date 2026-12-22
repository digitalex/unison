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

func TestDeleteMessageAPI(t *testing.T) {
	ts, st := newServer(t)
	ws, _, _ := st.CreateWorkspace(t.Context(), "W", "", "")
	_, ada, _, _ := joinMember(t, st, ws.ID, "Ada", "")
	_, bob, _, _ := joinMember(t, st, ws.ID, "Bob", "")
	base := ts.URL + "/api/workspaces/" + ws.ID

	_, root := call(t, "POST", base+"/messages", ada, `{"body":"Root"}`)
	rootID := strconv.Itoa(int(root["id"].(float64)))
	_, reply := call(t, "POST", base+"/messages", bob, `{"body":"Reply","parent_id":`+rootID+`}`)
	replyID := strconv.Itoa(int(reply["id"].(float64)))

	if status, _ := call(t, "DELETE", base+"/messages/"+rootID, "", ""); status != http.StatusUnauthorized {
		t.Errorf("unauthenticated delete = %d, want 401", status)
	}
	if status, _ := call(t, "DELETE", base+"/messages/"+rootID, bob, ""); status != http.StatusForbidden {
		t.Errorf("delete by non-author = %d, want 403", status)
	}
	if status, got := call(t, "DELETE", base+"/messages/"+rootID, ada, ""); status != http.StatusOK || got["deleted"] != root["id"] {
		t.Fatalf("delete root = %d %v", status, got)
	}
	if status, got := call(t, "GET", base+"/messages/"+rootID, ada, ""); status != http.StatusOK || got["deleted"] != true || got["body"] != "" {
		t.Errorf("tombstone = %d %v", status, got)
	}
	if status, _ := call(t, "PUT", base+"/messages/"+rootID+"/reactions/+1", bob, ""); status != http.StatusNotFound {
		t.Errorf("react on tombstone = %d, want 404", status)
	}
	if status, _ := call(t, "DELETE", base+"/messages/"+rootID, ada, ""); status != http.StatusNotFound {
		t.Errorf("delete tombstone again = %d, want 404", status)
	}
	if status, _ := call(t, "DELETE", base+"/messages/"+replyID, bob, ""); status != http.StatusOK {
		t.Errorf("delete reply = %d", status)
	}
	if status, _ := call(t, "GET", base+"/messages/"+rootID, ada, ""); status != http.StatusNotFound {
		t.Errorf("tombstone after its last reply went = %d, want 404", status)
	}
}
