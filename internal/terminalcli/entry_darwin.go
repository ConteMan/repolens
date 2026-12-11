package terminalcli

import (
	"errors"
	"os"
	"path/filepath"
)

func samePath(a, b string) bool { return a == b }
func relayPath() (string, error) {
	dir, err := os.UserConfigDir()
	return filepath.Join(dir, "Repolens", "terminal", "repolens"), err
}
func inspectAt(exe string) (Status, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return Status{}, err
	}
	relay, err := relayPath()
	if err != nil {
		return Status{}, err
	}
	bin := filepath.Join(home, ".local", "bin")
	s := Status{Binary: filepath.Join(filepath.Dir(filepath.Dir(exe)), "Resources", "bin", "repolens"), Entry: filepath.Join(bin, "repolens")}
	target, _ := os.Readlink(s.Entry)
	active, _ := os.Readlink(relay)
	s.Enabled = target == relay && active == s.Binary
	dirs := filepath.SplitList(os.Getenv("PATH"))
	for _, dir := range dirs {
		if filepath.Clean(dir) == bin {
			s.InPath = true
		}
	}
	findConflict(&s, append(dirs, "/opt/homebrew/bin", "/usr/local/bin", filepath.Join(home, "go", "bin")))
	if _, err := os.Lstat(s.Entry); err == nil && target != relay && s.Conflict == "" {
		s.Conflict = s.Entry
	}
	return s, nil
}
func setEntry(s Status, enable bool) error {
	relay, err := relayPath()
	if err != nil {
		return err
	}
	target, _ := os.Readlink(s.Entry)
	old, readErr := os.Readlink(relay)
	if !enable {
		if target != relay || old != s.Binary {
			return nil
		}
		if err := os.Remove(s.Entry); err != nil {
			return err
		}
		return os.Remove(relay)
	}
	if _, err := os.Lstat(s.Entry); err == nil && target != relay {
		return errors.New("terminal entry is occupied: " + s.Entry)
	}
	if old != s.Binary {
		if readErr == nil {
			if _, err := os.Stat(old); !os.IsNotExist(err) {
				return errors.New("another installation owns the terminal entry: " + old)
			}
			if err := os.Remove(relay); err != nil {
				return err
			}
		}
		if err := os.MkdirAll(filepath.Dir(relay), 0700); err != nil {
			return err
		}
		if err := os.Symlink(s.Binary, relay); err != nil {
			return err
		}
	}
	if target == relay {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(s.Entry), 0755); err != nil {
		return err
	}
	return os.Symlink(relay, s.Entry)
}
