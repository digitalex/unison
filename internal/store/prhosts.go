package store

import (
	"context"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

// Pull request hosts (#480). A workspace recognises pull request URLs on
// github.com, on GitHub Enterprise Cloud (*.ghe.com) and on the host of any
// repository connected to it whose URL has the owner/repo shape, so teams on
// GitHub Enterprise Server get the same PR linking, search and TODO
// auto-close as github.com. Every PR URL is recognised, normalised and
// matched through PRHosts.

// PRHosts is the set of extra hosts (lowercase) whose pull request URLs a
// workspace recognises, beyond github.com and *.ghe.com. The zero value
// recognises only those two.
type PRHosts map[string]bool

// hostname: dot-separated labels of letters, digits and inner hyphens.
var hostname = regexp.MustCompile(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)

// validPRHost reports whether host (lowercase, no port) is a well-formed
// hostname.
func validPRHost(host string) bool {
	return len(host) <= 253 && hostname.MatchString(host)
}

// Has reports whether host's pull request URLs are recognised.
func (h PRHosts) Has(host string) bool {
	host = strings.ToLower(host)
	if !validPRHost(host) {
		return false
	}
	return host == "github.com" || strings.HasSuffix(host, ".ghe.com") || h[host]
}

// repoHostPath splits a connected repository URL into its host and owner/repo
// path, accepting only https or http URLs with no userinfo, no port, a valid
// hostname and exactly two path segments.
func repoHostPath(raw string) (host, owner, repo string, ok bool) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.User != nil || u.Port() != "" {
		return "", "", "", false
	}
	host = strings.ToLower(u.Hostname())
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if !validPRHost(host) || len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return "", "", "", false
	}
	return host, parts[0], strings.TrimSuffix(parts[1], ".git"), true
}

// PRHostsFor returns the hosts recognised for a workspace with these
// connected repositories.
func PRHostsFor(repos []Repo) PRHosts {
	h := PRHosts{}
	for _, r := range repos {
		if host, _, _, ok := repoHostPath(r.URL); ok {
			h[host] = true
		}
	}
	return h
}

// workspacePRHosts loads the recognised hosts for wsID inside a transaction.
func workspacePRHosts(t *tx, wsID string) (PRHosts, error) {
	repos, err := listReposTx(t, wsID)
	if err != nil {
		return nil, err
	}
	return PRHostsFor(repos), nil
}

// WorkspacePRHosts loads the recognised hosts for wsID.
func (s *Store) WorkspacePRHosts(ctx context.Context, wsID string) (PRHosts, error) {
	repos, err := s.ListRepos(ctx, wsID)
	if err != nil {
		return nil, err
	}
	return PRHostsFor(repos), nil
}

// PRRef is a pull request identified by host, owner, repository and number.
type PRRef struct {
	Host, Owner, Repo string
	Number            int64
}

// URL is the canonical https URL of the pull request.
func (r PRRef) URL() string {
	return fmt.Sprintf("https://%s/%s/%s/pull/%d", r.Host, r.Owner, r.Repo, r.Number)
}

// errNotPR says that a URL on a recognised host isn't a pull request URL.
var errNotPR = fmt.Errorf("not a pull request URL")

// ParsePRURL parses a pull request URL on a recognised host
// (https://<host>/<owner>/<repo>/pull/<n>, optionally followed by more path
// such as /files, a query or an anchor). ok is false when the host isn't
// recognised; err is set when it is but the URL isn't a valid pull request.
func ParsePRURL(raw string, hosts PRHosts) (ref PRRef, ok bool, err error) {
	u, perr := url.Parse(strings.TrimSpace(raw))
	if perr != nil || (u.Scheme != "https" && u.Scheme != "http") || u.User != nil || u.Port() != "" || !hosts.Has(u.Hostname()) {
		return PRRef{}, false, nil
	}
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	if len(parts) < 4 || parts[0] == "" || parts[1] == "" || parts[2] != "pull" {
		return PRRef{}, true, errNotPR
	}
	num, nerr := strconv.ParseInt(parts[3], 10, 64)
	if nerr != nil || num <= 0 {
		return PRRef{}, true, errNotPR
	}
	return PRRef{Host: strings.ToLower(u.Hostname()), Owner: parts[0], Repo: strings.TrimSuffix(parts[1], ".git"), Number: num}, true, nil
}

// prCandidate finds https pull request URLs in free text, e.g. a closing
// note; ParsePRURL then decides whether the host is recognised.
var prCandidate = regexp.MustCompile(`https://[A-Za-z0-9.-]+/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pull/[0-9]+`)

// PRURLsIn returns the canonical URLs of the recognised pull requests
// mentioned in text, in order, without duplicates.
func PRURLsIn(text string, hosts PRHosts) []string {
	var out []string
	seen := map[string]bool{}
	for _, c := range prCandidate.FindAllString(text, -1) {
		ref, ok, err := ParsePRURL(c, hosts)
		if !ok || err != nil {
			continue
		}
		if u := ref.URL(); !seen[u] {
			seen[u] = true
			out = append(out, u)
		}
	}
	return out
}
