package server

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// If-Match on artifact PUT/PATCH (#456), and ETag on create/update responses.
func TestArtifactIfMatchAPI(t *testing.T) {
	ts, st := newServer(t)
	ctx := t.Context()
	u, _ := st.LoginWithProvider(ctx, "github", store.Profile{Subject: "ada", Name: "Ada"})
	userTok, _, _ := st.CreateSession(ctx, u.ID, store.SessionCLI, "")
	_, ws := call(t, "POST", ts.URL+"/api/workspaces", userTok, `{"name":"Artifacts"}`)
	wsID := ws["id"].(string)
	_, token, _, _, _ := st.JoinAsUser(ctx, wsID, u.ID, "Ada", "🦊")
	base := ts.URL + "/api/workspaces/" + wsID + "/artifacts"

	// send makes a request with If-Match set to ifMatch (each one a separate
	// header line; nil sends none) and returns status, ETag header and body.
	send := func(method, url, contentType, body string, ifMatch ...string) (int, string, map[string]any) {
		t.Helper()
		req, err := http.NewRequest(method, url, bytes.NewReader([]byte(body)))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", contentType)
		if ifMatch != nil {
			req.Header["If-Match"] = ifMatch
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		raw, _ := io.ReadAll(resp.Body)
		var out map[string]any
		_ = json.Unmarshal(raw, &out)
		return resp.StatusCode, resp.Header.Get("ETag"), out
	}
	put := func(body string, ifMatch ...string) (int, string, map[string]any) {
		return send("PUT", base+"/doc.md", "application/octet-stream", body, ifMatch...)
	}
	patch := func(body string, ifMatch ...string) (int, string, map[string]any) {
		return send("PATCH", base+"/doc.md", "application/json", body, ifMatch...)
	}

	code, etag, art := send("POST", base+"?name=doc.md", "application/octet-stream", "v1")
	if code != 201 || etag == "" || art["etag"] != etag || etag != `"`+art["sha256"].(string)+`"` {
		t.Fatalf("create: %d ETag %q body %v", code, etag, art)
	}
	v1 := etag

	code, v2, art := put("v2", v1)
	if code != 200 || v2 == "" || v2 == v1 || art["etag"] != v2 {
		t.Fatalf("PUT with current ETag: %d ETag %q body %v", code, v2, art)
	}

	// Each of these leaves the artifact alone with 412.
	for name, h := range map[string][]string{
		"stale":                {v1},
		"weak current":         {"W/" + v2},
		"blank":                {""},
		"whitespace":           {"   "},
		"stale list":           {v1 + `, "deadbeef"`},
		"only commas":          {" , ,"},
		"unterminated quote":   {`"` + strings.Trim(v2, `"`)},
		"repeated, none match": {v1, `"deadbeef"`},
	} {
		if code, _, out := put("clobber", h...); code != 412 || !strings.Contains(out["error"].(string), v2) {
			t.Errorf("PUT If-Match %s %q = %d %v, want 412 naming current ETag", name, h, code, out)
		}
		if code, _, _ := patch(`{"title":"Clobbered"}`, h...); code != 412 {
			t.Errorf("PATCH If-Match %s %q = %d, want 412", name, h, code)
		}
	}
	if _, _, meta := send("GET", base+"/doc.md?meta=1", "", ""); meta["etag"] != v2 || meta["version"] != float64(2) || meta["title"] != "doc.md" {
		t.Fatalf("412s changed the artifact: %v", meta)
	}

	// Lists, repeated headers, bare SHA-256 and * all match.
	bare := strings.Trim(v2, `"`)
	for name, h := range map[string][]string{
		"list":     {`"deadbeef", ` + v2},
		"repeated": {`"deadbeef"`, v2},
		"bare":     {bare},
		"wildcard": {"*"},
	} {
		code, got, out := patch(`{"title":"`+name+`"}`, h...)
		if code != 200 || got != v2 || out["title"] != name {
			t.Errorf("PATCH If-Match %s %q = %d ETag %q %v", name, h, code, got, out)
		}
	}

	// PATCH content with the current tag returns the new one; no header
	// stays an unconditional overwrite.
	code, v3, _ := patch(`{"content":"v3"}`, v2)
	if code != 200 || v3 == v2 {
		t.Fatalf("PATCH content with current ETag: %d ETag %q", code, v3)
	}
	if code, v4, _ := put("v4"); code != 200 || v4 == v3 {
		t.Fatalf("unconditional PUT: %d ETag %q", code, v4)
	}
}
