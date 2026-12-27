// Package portfolio selects a public snapshot from the read-only sample dataset.
package portfolio

import (
	"errors"

	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
)

type Dataset struct {
	State  core.Portfolio
	Trends map[string]*core.Trend
}

func validatePage(page string) error {
	switch page {
	case "Overview", "Holdings", "Watchlist", "Transactions":
		return nil
	default:
		return errors.New("unknown page")
	}
}

func (d *Dataset) Summary(query core.SummaryQuery) (*core.PortfolioSummary, error) {
	if err := validatePage(query.Page); err != nil {
		return nil, err
	}

	state := &d.State
	return &core.PortfolioSummary{
		Page:      query.Page,
		Positions: state.Positions,
		Cash:      state.Cash,
		Balance:   state.Balance,
		Assets:    state.Assets,
		Trades:    state.Trades,
		Segments:  state.Segments,
		Donut:     state.Donut,
		Ranges:    state.Ranges,
		Unread:    state.Unread,
	}, nil
}

func (d *Dataset) Trend(query core.TrendQuery) (*core.Trend, error) {
	trend := d.Trends[query.Range]
	if trend == nil {
		return nil, errors.New("unknown chart range")
	}
	return trend, nil
}

func (d *Dataset) Load(query core.PortfolioQuery) (*core.Portfolio, error) {
	if err := validatePage(query.Page); err != nil {
		return nil, err
	}

	trend, err := d.Trend(core.TrendQuery{Range: query.Range})
	if err != nil {
		return nil, err
	}

	state := d.State
	state.Page = query.Page
	state.SelectedRange = query.Range
	state.Trend = trend
	return &state, nil
}
