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

func validatePage(page string) error {
	switch page {
	case "Overview", "Holdings", "Watchlist", "Transactions":
		return nil
	default:
		return errors.New("unknown page")
	}
}

func (d *Dataset) Summary(query renderer.SummaryQuery) (*renderer.PortfolioSummary, error) {
	if err := validatePage(query.Page); err != nil {
		return nil, err
	}
	s := &d.State
	return &renderer.PortfolioSummary{
		Page: query.Page, Positions: s.Positions, Cash: s.Cash, Balance: s.Balance,
		Assets: s.Assets, Trades: s.Trades, Segments: s.Segments, Donut: s.Donut,
		Ranges: s.Ranges, Unread: s.Unread,
	}, nil
}

func (d *Dataset) Trend(query renderer.TrendQuery) (*renderer.Trend, error) {
	trend := d.Trends[query.Range]
	if trend == nil {
		return nil, errors.New("unknown chart range")
	}
	return trend, nil
}

func (d *Dataset) Load(query renderer.PortfolioQuery) (*renderer.Portfolio, error) {
	if err := validatePage(query.Page); err != nil {
		return nil, err
	}
	trend, err := d.Trend(renderer.TrendQuery{Range: query.Range})
	if err != nil {
		return nil, err
	}
	state := d.State
	state.Page = query.Page
	state.SelectedRange = query.Range
	state.Trend = trend
	return &state, nil
}
