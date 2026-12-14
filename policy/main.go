// comment-policy implements the strfry event-sifter JSONL protocol.
// strfry checks event IDs and signatures before invoking the policy.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"
)

const maxIndexed = 255

var (
	article = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/$")
	hexID   = regexp.MustCompile("^[0-9a-f]{64}$")
)

type registry struct {
	topics   map[string]bool
	sites    map[string]bool
	allSites bool
}

func validRoot(raw string) bool {
	addr, err := url.Parse(raw)
	return err == nil && strings.HasPrefix(raw, "https://") && addr.Hostname() != "" && addr.User == nil &&
		!strings.ContainsAny(raw, "?#\\") && strings.HasSuffix(raw, "/") && addr.String() == raw
}

func loadRegistry(input io.Reader) (registry, error) {
	r := registry{topics: map[string]bool{}, sites: map[string]bool{}}
	lines := bufio.NewScanner(input)
	for n := 1; lines.Scan(); n++ {
		line := strings.TrimSpace(lines.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) != 2 || (fields[0] != "topic" && fields[0] != "site") {
			return r, fmt.Errorf("line %d: expected topic or site followed by one URL", n)
		}
		raw := fields[1]
		if fields[0] == "site" && raw == "*" {
			r.allSites = true
			continue
		}
		if !validRoot(raw) {
			return r, fmt.Errorf("line %d: expected canonical HTTPS URL ending in /", n)
		}
		size := len(raw)
		if fields[0] == "site" {
			size += 37
		}
		if size > maxIndexed {
			return r, fmt.Errorf("line %d: #I exceeds strfry's 255-byte index", n)
		}
		if fields[0] == "site" {
			r.sites[raw] = true
		} else {
			r.topics[raw] = true
		}
	}
	if err := lines.Err(); err != nil {
		return r, err
	}
	if r.allSites && len(r.sites)+len(r.topics) != 0 {
		return r, errors.New("site * must not be combined with an allowlist")
	}
	if !r.allSites && len(r.sites)+len(r.topics) == 0 {
		return r, errors.New("no articles or sites registered")
	}
	return r, nil
}

func (r registry) allows(topic string) bool {
	if r.topics[topic] {
		return true
	}
	pos := len(topic) - 37
	if pos <= 0 || len(topic) > maxIndexed || !article.MatchString(topic[pos:]) {
		return false
	}
	root := topic[:pos]
	// The signed identifier is opaque. Never fetch a reader-supplied URL.
	return r.sites[root] || (r.allSites && validRoot(root))
}

type event struct {
	ID, Pubkey, Content string
	Kind                int
	Tags                [][]string
}

type request struct {
	Type, SourceInfo string
	Event            event
}

type decision struct {
	ID      string `json:"id"`
	Action  string `json:"action"`
	Message string `json:"msg,omitempty"`
}

// Reject ambiguous roots/parents, including a second I pointing at an
// unregistered article. strfry indexes every one-letter tag.
func (e event) thread() (map[string]string, bool) {
	if e.Kind != 1111 || len(e.Content) > 8000 || strings.TrimSpace(e.Content) == "" || len(e.Tags) > 32 {
		return nil, false
	}
	tags := make(map[string]string)
	for _, t := range e.Tags {
		if len(t) < 2 || len(t) > 6 || t[1] == "" || tags[t[0]] != "" {
			return nil, false
		}
		for _, v := range t {
			if len(v) > 1024 {
				return nil, false
			}
		}
		switch t[0] {
		case "I", "K", "i", "k", "e", "p":
			tags[t[0]] = t[1]
		default:
			return nil, false
		}
	}
	if tags["K"] != "web" || tags["I"] == "" || len(tags["I"]) > maxIndexed {
		return nil, false
	}
	switch tags["k"] {
	case "web":
		return tags, len(tags) == 4 && tags["i"] == tags["I"]
	case "1111":
		if len(tags) != 5 || !hexID.MatchString(tags["e"]) || !hexID.MatchString(tags["p"]) {
			return nil, false
		}
		for _, t := range e.Tags {
			if t[0] == "e" && len(t) >= 4 && t[3] != "" && t[3] != tags["p"] {
				return nil, false
			}
		}
		return tags, true
	}
	return nil, false
}

// Read one already-committed parent by primary key. No network lookup and no
// separate mutable index. Clients wait for the parent's OK before replying.
func parentByID(id string) (event, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	filter, _ := json.Marshal(map[string][]string{"ids": {id}})
	data, err := exec.CommandContext(ctx, "/app/strfry", "scan", string(filter)).Output()
	if err != nil {
		return event{}, err
	}
	if len(data) == 0 {
		return event{}, nil
	}
	var e event
	err = json.Unmarshal(data, &e)
	return e, err
}

type policy struct {
	registered registry
	lookup     func(string) (event, error)
	minute     int64
	counts     map[string]int
}

func (p *policy) decide(req request, now time.Time) decision {
	e := req.Event
	reject := func(reason string) decision { return decision{e.ID, "reject", reason} }
	if req.Type != "new" || !hexID.MatchString(e.ID) || !hexID.MatchString(e.Pubkey) {
		return reject("invalid: event")
	}
	// Per-process, fixed UTC minute. Cap cardinality and charge lookups too.
	if minute := now.Unix() / 60; p.counts == nil || minute != p.minute {
		p.minute = minute
		p.counts = make(map[string]int)
	}
	ip := "ip:" + req.SourceInfo
	if p.counts[ip] >= 60 || p.counts[e.Pubkey] >= 12 || len(p.counts) >= 20000 {
		return reject("rate-limited: retry next minute")
	}
	p.counts[ip]++
	p.counts[e.Pubkey]++
	tags, ok := e.thread()
	if !ok {
		return reject("invalid: expected a Kinpage website comment")
	}
	if !p.registered.allows(tags["I"]) {
		return reject("blocked: unregistered article")
	}
	if id := tags["e"]; id != "" {
		parent, err := p.lookup(id)
		if err != nil {
			return reject("error: parent lookup unavailable")
		}
		pt, ok := parent.thread()
		if !ok || parent.ID != id || parent.Pubkey != tags["p"] || pt["I"] != tags["I"] {
			return reject("invalid: unknown or mismatched parent")
		}
	}
	return decision{e.ID, "accept", ""}
}

func run(input io.Reader, output io.Writer, p *policy) error {
	lines := bufio.NewScanner(input)
	lines.Buffer(nil, 128*1024)
	encoder := json.NewEncoder(output)
	for lines.Scan() {
		var req request
		result := decision{Action: "reject", Message: "invalid: request"}
		if err := json.Unmarshal(lines.Bytes(), &req); err == nil {
			result = p.decide(req, time.Now())
		} else {
			result.ID = req.Event.ID
		}
		if err := encoder.Encode(result); err != nil {
			return err
		}
	}
	return lines.Err()
}

func main() {
	file, err := os.Open("/app/topics.txt")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	registered, err := loadRegistry(file)
	file.Close()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	if len(os.Args) > 1 && os.Args[1] == "-check" {
		return
	}
	if err := run(os.Stdin, os.Stdout, &policy{registered: registered, lookup: parentByID}); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
