//go:build dashboard && dashboardbench

package main

import (
	"context"
	"encoding/json"
	"flag"
	"log"
	"os"

	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	core "github.com/madeofsun/go-ssr/samples/dashboard/.go-ssr/go/core"
)

// Keep the SSR benchmark symmetric. Neither timed server contacts the API.
func main() {
	addr := flag.String("addr", "127.0.0.1:0", "HTTP listen address")
	fixturePath := flag.String("fixture", "samples/portfolio-service/dist/data.json", "in-memory portfolio fixture")
	flag.Parse()
	raw, err := os.ReadFile(*fixturePath)
	if err != nil {
		log.Fatal(err)
	}

	var fixture struct{ State core.PortfolioSnapshot }
	if err := json.Unmarshal(raw, &fixture); err != nil {
		log.Fatal(err)
	}

	handler, err := dashboard(func(_ context.Context, query core.PortfolioQuery) (*core.PortfolioSnapshot, error) {
		state := fixture.State
		state.Page = query.Page
		if query.Page != "Overview" {
			state.Trend = nil
		}
		return &state, nil
	})
	if err != nil {
		log.Fatal(err)
	}

	log.Fatal(platform.Serve(*addr, handler))
}
