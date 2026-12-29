//go:build dashboard

package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"time"

	bolt "go.etcd.io/bbolt"

	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
	"github.com/madeofsun/go-ssr/samples/dashboard/src/plugins"
)

type accounts struct {
	users map[string][sha256.Size]byte
	db    *bolt.DB
}

func openAccounts(addr string) (*accounts, error) {
	config, configured := os.LookupEnv("DASHBOARD_USERS")
	path, explicitPath := os.LookupEnv("DASHBOARD_WATCHLIST_DB")
	if !configured && !explicitPath {
		return nil, nil
	}

	// The sample server uses HTTP Basic without a TLS listener.
	listener, err := netip.ParseAddrPort(addr)
	if err != nil || !listener.Addr().IsLoopback() {
		return nil, errors.New("authenticated dashboard requires a loopback IP and port")
	}
	users, err := parseUsers(config)
	if err != nil {
		return nil, err
	}

	if !explicitPath {
		dir, err := os.UserConfigDir()
		if err != nil {
			return nil, err
		}
		path = filepath.Join(dir, "go-ssr-dashboard", "watchlists.db")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	db, err := bolt.Open(path, 0600, &bolt.Options{Timeout: time.Second})
	if err != nil {
		return nil, err
	}
	return &accounts{users: users, db: db}, nil
}

func parseUsers(config string) (map[string][sha256.Size]byte, error) {
	var tokens map[string]string
	if err := json.Unmarshal([]byte(config), &tokens); err != nil || len(tokens) == 0 {
		return nil, errors.New("DASHBOARD_USERS must be a non-empty JSON object of usernames and random tokens")
	}

	username := regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$`)
	secret := regexp.MustCompile(`^[A-Za-z0-9_-]{32,128}$`)
	used := make(map[string]bool)
	users := make(map[string][sha256.Size]byte)
	for name, token := range tokens {
		if !username.MatchString(name) || !secret.MatchString(token) || used[token] {
			return nil, errors.New("DASHBOARD_USERS requires valid usernames and distinct random tokens of 32 to 128 URL-safe characters")
		}
		used[token] = true
		users[name] = sha256.Sum256([]byte(token))
	}
	return users, nil
}

func (a *accounts) dashboard(client *data.Client) (http.Handler, error) {
	private := client.WithResultHook(a.applyMembership)
	app, err := dashboardAPI(private, a.saveWatchlist(client))
	if err != nil {
		return nil, err
	}
	protected := http.NewCrossOriginProtection().Handler(app)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Add("Vary", "Authorization")
		w.Header().Set("X-Frame-Options", "DENY")

		user, token, basic := r.BasicAuth()
		expected, known := a.users[user]
		digest := sha256.Sum256([]byte(token))
		if subtle.ConstantTimeCompare(digest[:], expected[:]) != 1 || !basic || !known {
			w.Header().Set("WWW-Authenticate", `Basic realm="Portfolio"`)
			http.Error(w, "authentication required", http.StatusUnauthorized)
			return
		}

		// The authenticated client requires an SSR-provided owner on startup.
		if r.URL.Path == "/client" {
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		protected.ServeHTTP(w, r.WithContext(plugins.WithOwner(r.Context(), user)))
	}), nil
}
