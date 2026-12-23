//go:build dashboard && !dashboardbench

package main

import (
	"flag"
	"log"
	"os"
	"time"

	platform "vue-go-ssr/packages/platform/go"
	"vue-go-ssr/packages/runtime/go/data"
)

const portfolioAddr = "127.0.0.1:4182"

func main() {
	addr := flag.String("addr", "127.0.0.1:4181", "HTTP listen address")
	service := flag.String("service", os.Getenv("PORTFOLIO_SERVICE"), "portfolio service origin (default http://"+portfolioAddr+")")
	flag.Parse()

	if *service == "" {
		*service = defaultService()
	}

	client, err := data.NewClient(*service, 3*time.Second)
	if err != nil {
		log.Fatal(err)
	}
	handler, err := liveDashboard(client)
	if err != nil {
		log.Fatal(err)
	}
	log.Fatal(platform.Serve(*addr, handler))
}
