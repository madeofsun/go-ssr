//go:build dashboard && dashboardbench

package main

import (
	"context"
	"encoding/json"
	"flag"
	"log"
	"os"

	"vue-go-ssr/apps/dashboard/dist-go"
)

// Keep the SSR benchmark symmetric. Neither timed server contacts the API.
func main() {
	addr := flag.String("addr", "127.0.0.1:0", "HTTP listen address")
	flag.Parse()
	raw, err := os.ReadFile("apps/portfolio-service/dist/data.json")
	if err != nil {
		log.Fatal(err)
	}
	var fixture struct{ State vueApp.Portfolio }
	if err := json.Unmarshal(raw, &fixture); err != nil {
		log.Fatal(err)
	}
	handler, err := dashboard(func(_ context.Context, _ vueApp.PortfolioQuery) (*vueApp.Portfolio, error) {
		state := fixture.State
		return &state, nil
	})
	if err != nil {
		log.Fatal(err)
	}
	serve(*addr, handler)
}
