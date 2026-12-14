//go:build darwin || windows

package main

import (
	"flag"
	"github.com/ConteMan/repolens/internal/terminalcli"
	"log"
	"os"

	"github.com/ConteMan/repolens/internal/desktop"
)

func main() {
	if len(os.Args) == 3 && os.Args[1] == "-terminal" {
		mode := os.Args[2]
		if mode != "enable" && mode != "disable" {
			log.Fatal("expected enable or disable")
		}
		if err := terminalcli.Change(mode == "enable"); err != nil {
			log.Fatal(err)
		}
		return
	}
	language := flag.String("lang", "", "Interface language: zh or en (default follows the system)")
	flag.Parse()
	if flag.NArg() > 1 || (*language != "" && *language != "zh" && *language != "en") {
		log.Fatal("usage: repolens-desktop [-lang zh|en] [repository directory]")
	}
	if err := desktop.Run(flag.Arg(0), *language); err != nil {
		log.Fatal(err)
	}
}
