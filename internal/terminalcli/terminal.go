//go:build darwin || windows

// Package terminalcli manages the terminal entry owned by a desktop installation.
package terminalcli

import (
	"debug/buildinfo"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/ConteMan/repolens/internal/update"
)

type Status struct {
	Binary, Entry, Conflict, Source, Version string
	Enabled, InPath                          bool
}

func Inspect() (Status, error) {
	exe, err := os.Executable()
	if err != nil {
		return Status{}, err
	}
	exe, err = filepath.EvalSymlinks(exe)
	if err != nil {
		return Status{}, err
	}
	return inspectAt(exe)
}

func findConflict(s *Status, dirs []string) {
	for _, dir := range dirs {
		if !filepath.IsAbs(dir) {
			continue
		}
		p, err := exec.LookPath(filepath.Join(dir, "repolens"))
		if err != nil {
			continue
		}
		real, err := filepath.EvalSymlinks(p)
		if err != nil {
			continue
		}
		if samePath(real, s.Binary) {
			return
		}
		s.Conflict = p
		source := update.DetectInstallSource(real)
		if source == update.InstallSourceDirect {
			source = update.DetectInstallSource(p)
		}
		if source != update.InstallSourceDirect {
			s.Source = string(source)
		}
		// Read metadata without executing an unrelated command found on PATH.
		if info, err := buildinfo.ReadFile(real); err == nil && info.Path == "github.com/ConteMan/repolens/cmd/repolens" {
			if info.Main.Version != "(devel)" {
				s.Version = info.Main.Version
			}
			for _, setting := range info.Settings {
				if setting.Key == "-ldflags" {
					for _, arg := range strings.Fields(setting.Value) {
						if v, ok := strings.CutPrefix(arg, "github.com/ConteMan/repolens/internal/cli.Version="); ok {
							s.Version = v
						}
					}
				}
			}
		}
		return
	}
}

func Change(enable bool) error {
	s, err := Inspect()
	if err != nil {
		return err
	}
	if enable && s.Conflict != "" {
		return errors.New("terminal command already exists: " + s.Conflict)
	}
	if enable {
		if _, err = os.Stat(s.Binary); err != nil {
			return err
		}
	}
	return setEntry(s, enable)
}
