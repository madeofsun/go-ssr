//go:build dashboard && !dashboardbench

package main

import (
	"flag"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/madeofsun/go-ssr/internal/notices"
	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	"github.com/madeofsun/go-ssr/packages/runtime/go/data"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:4181", "HTTP listen address")
	service := flag.String("service", os.Getenv("PORTFOLIO_SERVICE"), "portfolio service origin (default http://"+portfolioAddr+")")
	if notices.ParseFlags() {
		return
	}

	if *service == "" {
		*service = defaultService()
	}

	client, err := data.NewClient(*service, 3*time.Second)
	if err != nil {
		log.Fatal(err)
	}

	if err := serveDashboard(*addr, client); err != nil {
		log.Fatal(err)
	}
}

func serveDashboard(addr string, client *data.Client) error {
	users, err := openAccounts(addr)
	if err != nil {
		return err
	}

	var handler http.Handler
	if users == nil {
		handler, err = liveDashboard(client)
	} else {
		defer users.db.Close()
		handler, err = users.dashboard(client)
	}
	if err != nil {
		return err
	}
	return platform.Serve(addr, handler)
}
