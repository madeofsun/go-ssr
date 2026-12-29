//go:build dashboard

package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
)

const (
	aliceToken = "aaaaaaaabbbbbbbbccccccccdddddddd"
	bobToken   = "eeeeeeeeffffffffgggggggghhhhhhhh"
	testUsers  = `{"alice":"` + aliceToken + `","bob":"` + bobToken + `"}`
)

func TestInvalidAccountSettingsDoNotStartAnAnonymousDashboard(t *testing.T) {
	t.Setenv("DASHBOARD_WATCHLIST_DB", filepath.Join(t.TempDir(), "watchlists.db"))
	for _, config := range []string{
		"", "{", "null", "{}", `{"alice":"short"}`,
		`{"invalid:name":"` + aliceToken + `"}`,
		`{"alice":"` + aliceToken + `","bob":"` + aliceToken + `"}`,
	} {
		t.Setenv("DASHBOARD_USERS", config)
		if a, err := openAccounts("127.0.0.1:0"); a != nil || err == nil {
			t.Error("invalid account configuration accepted")
		}
	}

	t.Setenv("DASHBOARD_USERS", testUsers)
	if a, err := openAccounts("0.0.0.0:4181"); a != nil || err == nil {
		t.Error("non-loopback authentication accepted")
	}
}

func privateDashboard(t *testing.T) http.Handler {
	t.Helper()
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Errorf("unexpected upstream credentials or write at %s", r.URL)
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"page":"Watchlist","positions":[{"symbol":"A"},{"symbol":"B","watched":true}],"assets":[{"symbol":"A"},{"symbol":"B","watched":true}],"trend":{"range":"1M","samples":[1]}}`))
	}))
	t.Cleanup(upstream.Close)
	client, err := data.NewClient(upstream.URL, time.Second)
	if err != nil {
		t.Fatal(err)
	}

	a, err := openAccounts("127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := a.db.Close(); err != nil {
			t.Error(err)
		}
	})

	handler, err := a.dashboard(client)
	if err != nil {
		t.Fatal(err)
	}
	return handler
}

func TestOnlyAuthenticatedSameOriginActionsCanUpdateMembership(t *testing.T) {
	t.Setenv("DASHBOARD_USERS", testUsers)
	t.Setenv("DASHBOARD_WATCHLIST_DB", filepath.Join(t.TempDir(), "watchlists.db"))
	app := privateDashboard(t)

	for _, path := range []string{"/", "/client", "/api/navigation/watchlist", core.LoadSummaryPath, core.UpdateWatchlistPath} {
		r := httptest.NewRequest("GET", path, nil)
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		if w.Code != 401 || w.Header().Get("WWW-Authenticate") == "" || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("unprotected path %s, status %d", path, w.Code)
		}
	}

	const add = `{"symbol":"A","watched":true}`
	for _, tc := range []struct {
		name, token, action, origin, site, body string
		want                                    int
	}{
		{"wrong account", bobToken, "watchlist", "", "", add, 401},
		{"missing action", aliceToken, "", "", "", add, 403},
		{"cross site", aliceToken, "watchlist", "", "cross-site", add, 403},
		{"foreign origin", aliceToken, "watchlist", "https://other.invalid", "", add, 403},
		{"owner from payload", aliceToken, "watchlist", "", "", `{"symbol":"A","watched":true,"user":"bob"}`, 400},
		{"unknown asset", aliceToken, "watchlist", "", "", `{"symbol":"C","watched":true}`, 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest("POST", core.UpdateWatchlistPath, strings.NewReader(tc.body))
			r.SetBasicAuth("alice", tc.token)
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("X-Dashboard-Action", tc.action)
			r.Header.Set("Origin", tc.origin)
			r.Header.Set("Sec-Fetch-Site", tc.site)
			w := httptest.NewRecorder()
			app.ServeHTTP(w, r)
			if w.Code != tc.want {
				t.Fatalf("got %d, want %d", w.Code, tc.want)
			}
		})
	}

	r := httptest.NewRequest("GET", "/client", nil)
	r.SetBasicAuth("alice", aliceToken)
	w := httptest.NewRecorder()
	app.ServeHTTP(w, r)
	if w.Code != 303 || w.Header().Get("Location") != "/" {
		t.Fatal("standalone client did not redirect to authenticated SSR")
	}
}

func TestPrivateWatchlistSurvivesRestartAndIsolatesAccounts(t *testing.T) {
	t.Setenv("DASHBOARD_USERS", testUsers)
	t.Setenv("DASHBOARD_WATCHLIST_DB", filepath.Join(t.TempDir(), "watchlists.db"))

	t.Run("save twice", func(t *testing.T) {
		app := privateDashboard(t)
		for range 2 {
			r := httptest.NewRequest("POST", core.UpdateWatchlistPath, strings.NewReader(`{"symbol":"A","watched":true}`))
			r.SetBasicAuth("alice", aliceToken)
			r.Header.Set("Content-Type", "application/json")
			r.Header.Set("X-Dashboard-Action", "watchlist")
			r.Header.Set("Sec-Fetch-Site", "same-origin")
			w := httptest.NewRecorder()
			app.ServeHTTP(w, r)
			if w.Code != 200 {
				t.Fatalf("watchlist save failed with %d", w.Code)
			}
		}
	})

	app := privateDashboard(t)
	for _, user := range []struct {
		name, token string
		watched     bool
	}{
		{"alice", aliceToken, true},
		{"bob", bobToken, false},
	} {
		t.Run(user.name, func(t *testing.T) {
			t.Parallel()
			for _, path := range []string{"/watchlist", "/api/portfolio/summary?page=Watchlist", "/api/portfolio?page=Watchlist&range=1M"} {
				r := httptest.NewRequest("GET", path, nil)
				r.SetBasicAuth(user.name, user.token)
				r.Header.Set("Cookie", "private=secret")
				w := httptest.NewRecorder()
				app.ServeHTTP(w, r)
				if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || strings.Contains(w.Body.String(), user.token) {
					t.Fatalf("%s returned %d or leaked secrets", path, w.Code)
				}

				var summary core.PortfolioSummary
				if path == "/watchlist" {
					_, state, _ := strings.Cut(w.Body.String(), `id="colada-state">`)
					raw, _, _ := strings.Cut(state, "</script>")
					var queries []struct{ Data core.PortfolioSummary }
					if err := json.Unmarshal([]byte(raw), &queries); err != nil || len(queries) != 1 {
						t.Fatalf("unexpected hydrated data %s, error %v", raw, err)
					}
					summary = queries[0].Data
				} else if err := json.Unmarshal(w.Body.Bytes(), &summary); err != nil {
					t.Fatal(err)
				}

				if len(summary.Positions) != 2 || len(summary.Assets) != 2 ||
					summary.Positions[0].Watched != user.watched || summary.Assets[0].Watched != user.watched ||
					summary.Positions[1].Watched || summary.Assets[1].Watched {
					t.Fatalf("%s leaked or dropped membership for %s", path, user.name)
				}
			}
		})
	}
}
