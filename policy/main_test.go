package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"
)

const (
	id    = "30ee7516-4a16-4e7c-bb21-8bdf9c8cff01/"
	root  = "https://journal.example/ipns/Site/"
	topic = root + id
)

func TestRegistry(t *testing.T) {
	reg, err := loadRegistry(strings.NewReader("# allow exact or UUID\nsite " + root + "\ntopic https://else.example/only/\n"))
	if err != nil {
		t.Fatal(err)
	}
	for _, ok := range []string{topic, "https://else.example/only/"} {
		if !reg.allows(ok) {
			t.Errorf("denied %s", ok)
		}
	}
	for _, bad := range []string{root, root + "etc/" + id, root + strings.ToUpper(id), topic + "?a", root + "../" + id,
		"https://else.example/" + id, "https://journal.example.evil/ipns/Site/" + id} {
		if reg.allows(bad) {
			t.Errorf("accepted %s", bad)
		}
	}
	for _, line := range []string{"", "# empty", "site http://journal.example/", "topic https://user@example.org/",
		"site https://journal.example/path", "root " + root, "topic " + topic + "?a/", "site " + root + strings.Repeat("a", 220) + "/"} {
		if _, err := loadRegistry(strings.NewReader(line)); err == nil {
			t.Errorf("accepted bad rule %s", line)
		}
	}
}

func TestAllSites(t *testing.T) {
	reg, err := loadRegistry(strings.NewReader("# shared relay\nsite *\n"))
	if err != nil {
		t.Fatal(err)
	}
	for _, accepted := range []string{topic, "https://other.example/" + id, "https://ethna.me/ipns/Example/" + id} {
		if !reg.allows(accepted) {
			t.Errorf("rejected %s", accepted)
		}
	}
	for _, bad := range []string{"http://example.org/" + id, "https://user@example.org/" + id, "https:///" + id,
		root + "not-an-id/", root + strings.ToUpper(id), topic + "?x", root + "#/" + id,
		root + "?article=/" + id, root + "name" + id, root + strings.Repeat("a", 220) + "/" + id} {
		if reg.allows(bad) {
			t.Errorf("accepted %s", bad)
		}
	}
	for _, bad := range []string{"topic *", "site *\ntopic " + topic, "site " + root + "\nsite *"} {
		if _, err := loadRegistry(strings.NewReader(bad)); err == nil {
			t.Errorf("accepted ambiguous rules %q", bad)
		}
	}
}

func sample() event {
	return event{ID: strings.Repeat("a", 64), Pubkey: strings.Repeat("b", 64), Kind: 1111, Content: "留言",
		Tags: [][]string{{"I", topic}, {"K", "web"}, {"i", topic}, {"k", "web"}}}
}

func decide(p *policy, e event) decision {
	return p.decide(request{"new", "127.0.0.1", e}, time.Unix(123, 0))
}

func testPolicy() policy {
	return policy{registered: registry{topics: map[string]bool{topic: true}}, lookup: func(string) (event, error) { return sample(), nil }}
}

func TestArticle(t *testing.T) {
	p := testPolicy()
	if got := decide(&p, sample()); got.Action != "accept" || got.ID != sample().ID {
		t.Fatal(got)
	}
	for name, change := range map[string]func(*event){
		"bad kind":          func(e *event) { e.Kind = 1 },
		"empty":             func(e *event) { e.Content = " \t" },
		"UTF-8 size":        func(e *event) { e.Content = strings.Repeat("字", 2667) },
		"unregistered":      func(e *event) { e.Tags[0][1] = "https://else.example/"; e.Tags[2][1] = e.Tags[0][1] },
		"mismatched parent": func(e *event) { e.Tags[2][1] = root },
		"second root":       func(e *event) { e.Tags = append(e.Tags, []string{"I", root}) },
		"second parent":     func(e *event) { e.Tags = append(e.Tags, []string{"e", e.ID}) },
		"expiration":        func(e *event) { e.Tags = append(e.Tags, []string{"expiration", "123456"}) },
		"missing value":     func(e *event) { e.Tags[0] = []string{"I"} },
	} {
		p := testPolicy()
		e := sample()
		change(&e)
		if got := decide(&p, e); got.Action != "reject" || got.ID != e.ID {
			t.Errorf("%s: %v", name, got)
		}
	}
}

func TestReply(t *testing.T) {
	p := testPolicy()
	parent := sample()
	reply := event{ID: strings.Repeat("c", 64), Pubkey: strings.Repeat("d", 64), Content: "回复", Kind: 1111,
		Tags: [][]string{{"I", topic}, {"K", "web"}, {"e", parent.ID, "wss://relay.example/", parent.Pubkey}, {"p", parent.Pubkey}, {"k", "1111"}}}
	if got := decide(&p, reply); got.Action != "accept" {
		t.Fatal(got)
	}
	for _, change := range []func(*event){
		func(e *event) { *e = event{} },
		func(e *event) { e.ID = reply.ID },
		func(e *event) { e.Pubkey = reply.Pubkey },
		func(e *event) { e.Tags[0][1] = root; e.Tags[2][1] = root },
	} {
		p.lookup = func(string) (event, error) { e := sample(); change(&e); return e, nil }
		if got := decide(&p, reply); got.Action != "reject" {
			t.Fatal("accepted invalid parent")
		}
	}
	p.lookup = func(string) (event, error) { return event{}, errors.New("unavailable") }
	if got := decide(&p, reply); got.Action != "reject" || !strings.HasPrefix(got.Message, "error:") {
		t.Fatal(got)
	}
	reply.Tags[2][3] = reply.Pubkey
	if _, ok := reply.thread(); ok {
		t.Fatal("accepted conflicting author hint")
	}
}

func TestRateLimit(t *testing.T) {
	for _, perIP := range []bool{true, false} {
		p := testPolicy()
		limit := 12
		if perIP {
			limit = 60
		}
		for i := 0; i <= limit; i++ {
			e := sample()
			if perIP {
				e.Pubkey = fmt.Sprintf("%064x", i)
			}
			got := decide(&p, e)
			if (i < limit && got.Action != "accept") || (i == limit && !strings.HasPrefix(got.Message, "rate-limited:")) {
				t.Fatal(i, got)
			}
		}
		if got := p.decide(request{"new", "127.0.0.1", sample()}, time.Unix(183, 0)); got.Action != "accept" {
			t.Fatal(got)
		}
	}
}

func TestLineProtocol(t *testing.T) {
	p := testPolicy()
	data, err := json.Marshal(map[string]any{"type": "new", "sourceInfo": "::1", "event": sample()})
	if err != nil {
		t.Fatal(err)
	}
	out := new(bytes.Buffer)
	if err := run(strings.NewReader("bad\n"+string(data)+"\n"), out, &p); err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 2 || !strings.Contains(lines[0], `"action":"reject"`) || lines[1] != `{"id":"`+sample().ID+`","action":"accept"}` {
		t.Fatal(lines)
	}
}
