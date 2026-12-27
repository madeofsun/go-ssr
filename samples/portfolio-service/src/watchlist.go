package portfolio

import (
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"slices"

	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
)

func ReadWatchlistUpdate(w http.ResponseWriter, r *http.Request) (core.WatchlistUpdate, bool) {
	var input core.WatchlistUpdate
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "POST")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return input, false
	}

	kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" {
		http.Error(w, "expected JSON request", http.StatusUnsupportedMediaType)
		return input, false
	}

	var body struct {
		Symbol  string `json:"symbol"`
		Watched *bool  `json:"watched"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&body); err != nil || decoder.Decode(new(any)) != io.EOF ||
		body.Symbol == "" || body.Watched == nil || r.URL.RawQuery != "" {
		http.Error(w, "expected an asset symbol and watchlist state", http.StatusBadRequest)
		return input, false
	}

	return core.WatchlistUpdate{Symbol: body.Symbol, Watched: *body.Watched}, true
}

func SetWatched(state core.Portfolio, update core.WatchlistUpdate) (core.Portfolio, error) {
	position := slices.IndexFunc(state.Positions, func(p core.Position) bool { return p.Symbol == update.Symbol })
	asset := slices.IndexFunc(state.Assets, func(a core.Asset) bool { return a.Symbol == update.Symbol })
	if position < 0 || asset < 0 {
		return state, errors.New("unknown watchlist asset")
	}
	if state.Positions[position].Watched == update.Watched && state.Assets[asset].Watched == update.Watched {
		return state, nil
	}

	state.Positions = slices.Clone(state.Positions)
	state.Assets = slices.Clone(state.Assets)
	state.Positions[position].Watched = update.Watched
	state.Assets[asset].Watched = update.Watched
	return state, nil
}
