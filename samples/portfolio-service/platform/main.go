//go:build portfolio

package main

import (
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"time"

	"github.com/madeofsun/go-ssr/internal/notices"
	"github.com/madeofsun/go-ssr/samples/portfolio-service/platform/api"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	path := flag.String("db", "samples/portfolio-service/var/portfolio.db", "path to the seeded bbolt database")
	addr := flag.String("addr", "127.0.0.1:4182", "HTTP listen address")
	if notices.ParseFlags() {
		return nil
	}

	store, err := api.Open(*path)
	if err != nil {
		return err
	}
	defer store.Close()

	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		return err
	}
	fmt.Printf("http://%s\n", listener.Addr())
	server := http.Server{Handler: store.Handler(), ReadHeaderTimeout: 5 * time.Second}
	return server.Serve(listener)
}
