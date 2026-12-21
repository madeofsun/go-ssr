//go:build dashboard && !dashboardbench

package main

import (
	"flag"
	"log"
	"time"

	"vue-go-ssr/go/data"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:4181", "HTTP listen address")
	service := flag.String("service", "http://127.0.0.1:4182", "portfolio service origin")
	flag.Parse()
	client, err := data.NewClient(*service, 3*time.Second)
	if err != nil {
		log.Fatal(err)
	}
	handler, err := liveDashboard(client)
	if err != nil {
		log.Fatal(err)
	}
	serve(*addr, handler)
}
