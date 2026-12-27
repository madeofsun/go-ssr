//go:build portfolio

package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	bolt "go.etcd.io/bbolt"

	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
)

func TestPrefillAndReopen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "var", "sample.db")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}

	expected, err := Handler()
	if err != nil {
		t.Fatal(err)
	}

	check := func(h http.Handler, path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		return w
	}

	for _, url := range []string{
		"/api/portfolio/summary?page=Holdings", "/api/portfolio?page=Overview&range=1Y",
		"/api/portfolio/trend?range=1W", "/api/portfolio/trend?range=unknown", "/api/portfolio/summary?page=invalid",
	} {
		got, want := check(store.Handler(), url), check(expected, url)
		if got.Code != want.Code || got.Body.String() != want.Body.String() {
			t.Fatalf("fixture mismatch on %s", url)
		}
	}
	// Simulate a future write without exposing any mutation API.
	err = store.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket([]byte(bucketName))
		var state core.Portfolio
		if err := json.Unmarshal(b.Get([]byte("state")), &state); err != nil {
			return err
		}

		for _, period := range state.Ranges {
			if b.Get([]byte("trend/"+period)) == nil {
				t.Fatalf("missing %s", period)
			}
		}

		state.Cash = 17.25
		raw, err := json.Marshal(state)
		if err != nil {
			return err
		}
		return b.Put([]byte("state"), raw)
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}

	again, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer again.Close()

	got, err := again.Summary(core.SummaryQuery{Page: "Watchlist"})
	if err != nil || got.Cash != 17.25 {
		t.Fatal("restart overwrote existing state", got, err)
	}
	if err := again.db.Update(func(tx *bolt.Tx) error {
		return tx.Bucket([]byte(bucketName)).Put([]byte("trend/6M"), []byte("malformed"))
	}); err != nil {
		t.Fatal(err)
	}

	failure := check(again.Handler(), "/api/portfolio/trend?range=6M")
	if failure.Code != 500 || strings.TrimSpace(failure.Body.String()) != errStore.Error() {
		t.Fatal(failure)
	}
}
