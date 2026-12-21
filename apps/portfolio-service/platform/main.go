//go:build portfolio

package main

import (
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"time"

	"vue-go-ssr/apps/portfolio-service/platform/api"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:4182", "HTTP listen address")
	flag.Parse()
	handler, err := api.Handler()
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("http://%s\n", listener.Addr())
	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(server.Serve(listener))
}
