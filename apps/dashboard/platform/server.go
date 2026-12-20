//go:build dashboard

package main

import (
	"fmt"
	"log"
	"net"
	"net/http"
	"time"
)

func serve(addr string, load loader) {
	handler, err := dashboard(load)
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("http://%s\n", listener.Addr())
	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(server.Serve(listener))
}
