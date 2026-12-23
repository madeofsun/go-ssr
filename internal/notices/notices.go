// Package notices carries the license texts for the example binaries.
package notices

import (
	_ "embed"
	"flag"
	"fmt"
)

//go:embed NOTICES.txt
var text string

// ParseFlags handles -licenses before the example starts any services.
func ParseFlags() bool {
	show := flag.Bool("licenses", false, "print licenses and exit")
	flag.Parse()

	if *show {
		fmt.Print(text)
	}

	return *show
}
