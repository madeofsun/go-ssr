// Package portfolio selects a public snapshot from the read-only sample dataset.
package portfolio

import (
	"errors"

	renderer "vue-go-ssr/apps/dashboard/dist-go"
)

type Dataset struct {
	State  renderer.Portfolio
	Trends map[string]*renderer.Trend
}

func (d *Dataset) Load(query renderer.PortfolioQuery) (*renderer.Portfolio, error) {
	switch query.Page {
	case "Overview", "Holdings", "Watchlist", "Transactions":
	default:
		return nil, errors.New("unknown page")
	}
	state := d.State
	state.Page = query.Page
	state.Trend = d.Trends[query.Range]
	if state.Trend == nil {
		return nil, errors.New("unknown chart range")
	}
	return &state, nil
}
