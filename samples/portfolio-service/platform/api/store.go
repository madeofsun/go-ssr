//go:build portfolio

package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"time"

	bolt "go.etcd.io/bbolt"

	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
	assets "github.com/madeofsun/go-ssr/samples/portfolio-service"
	portfolio "github.com/madeofsun/go-ssr/samples/portfolio-service/src"
)

const bucketName = "portfolio-v1"

var errStore = errors.New("portfolio storage unavailable")

// Store serves the same typed API from a local bbolt database. Each query
// decodes only its documents inside one consistent read transaction.
type Store struct{ db *bolt.DB }

func Open(path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}

	db, err := bolt.Open(path, 0600, &bolt.Options{Timeout: time.Second})
	if err != nil {
		return nil, err
	}
	if err := db.Update(seed); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) Handler() http.Handler {
	return routes(func() queries { return s }, s.setWatched)
}

// The bucket and all seed documents commit together. Never silently replace
// existing data on a restart, even if a document is damaged.
func seed(tx *bolt.Tx) error {
	key := []byte(bucketName)
	if b := tx.Bucket(key); b != nil {
		if b.Get([]byte("state")) == nil {
			return errors.New("missing portfolio state")
		}
		return nil
	}

	var fixture struct {
		State  json.RawMessage
		Trends map[string]json.RawMessage
	}
	if err := json.Unmarshal(assets.Dataset, &fixture); err != nil {
		return err
	}
	if len(fixture.State) == 0 || len(fixture.Trends) == 0 {
		return errors.New("empty portfolio seed")
	}

	b, err := tx.CreateBucket(key)
	if err != nil {
		return err
	}
	if err := b.Put([]byte("state"), fixture.State); err != nil {
		return err
	}

	for period, trend := range fixture.Trends {
		if err := b.Put([]byte("trend/"+period), trend); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) read(includeState bool, period string) (*portfolio.Dataset, error) {
	var d portfolio.Dataset
	err := s.db.View(func(tx *bolt.Tx) error {
		bucket := tx.Bucket([]byte(bucketName))
		if bucket == nil {
			return errors.New("missing portfolio bucket")
		}
		if includeState {
			if err := json.Unmarshal(bucket.Get([]byte("state")), &d.State); err != nil {
				return err
			}
		}

		if period == "" {
			return nil
		}

		raw := bucket.Get([]byte("trend/" + period))
		if raw == nil {
			return nil
		}

		var trend core.Trend
		if err := json.Unmarshal(raw, &trend); err != nil {
			return err
		}

		d.Trends = map[string]*core.Trend{period: &trend}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("%w: %v", errStore, err)
	}
	return &d, nil
}

func (s *Store) Summary(q core.SummaryQuery) (*core.PortfolioSummary, error) {
	d, err := s.read(true, "")
	if err != nil {
		return nil, err
	}
	return d.Summary(q)
}

func (s *Store) Trend(q core.TrendQuery) (*core.Trend, error) {
	d, err := s.read(false, q.Range)
	if err != nil {
		return nil, err
	}
	return d.Trend(q)
}

func (s *Store) Load(q core.PortfolioQuery) (*core.Portfolio, error) {
	d, err := s.read(true, q.Range)
	if err != nil {
		return nil, err
	}
	return d.Load(q)
}

func (s *Store) setWatched(input core.WatchlistUpdate) error {
	var invalid error
	err := s.db.Update(func(tx *bolt.Tx) error {
		bucket := tx.Bucket([]byte(bucketName))
		if bucket == nil {
			return errors.New("missing portfolio bucket")
		}

		key := []byte("state")
		var state core.Portfolio
		if err := json.Unmarshal(bucket.Get(key), &state); err != nil {
			return err
		}

		state, invalid = portfolio.SetWatched(state, input)
		if invalid != nil {
			return invalid
		}

		encoded, err := json.Marshal(state)
		if err != nil {
			return err
		}
		return bucket.Put(key, encoded)
	})
	if invalid != nil {
		return invalid
	}
	if err != nil {
		return fmt.Errorf("%w: %v", errStore, err)
	}
	return nil
}
