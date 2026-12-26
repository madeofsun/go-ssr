//go:build dashboard && dev

package main

import (
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"time"

	platform "github.com/madeofsun/go-ssr/packages/platform-vue/go"
	"github.com/madeofsun/go-ssr/samples/portfolio-service/platform/api"
)

var clientAssets = platform.Vite(os.Stdin)

func defaultService() string {
	if conn, err := net.DialTimeout("tcp", portfolioAddr, 250*time.Millisecond); err == nil {
		conn.Close()
		return "http://" + portfolioAddr
	}

	// Each hot rebuild gets its own loopback listener. Retiring the old
	// renderer also stops its API without touching the persistent database.
	handler, err := api.Handler()
	if err != nil {
		log.Fatal(err)
	}

	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}

	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second}
	go func() { log.Fatal(server.Serve(listener)) }()
	fmt.Println("Using in-memory portfolio service")
	return "http://" + listener.Addr().String()
}
