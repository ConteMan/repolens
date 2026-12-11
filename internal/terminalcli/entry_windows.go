package terminalcli

import (
	"errors"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"os"
	"path/filepath"
	"strings"
	"unsafe"
)

const ownerKey = `Software\Repolens\Terminal`

func samePath(a, b string) bool { return strings.EqualFold(filepath.Clean(a), filepath.Clean(b)) }
func pathValue(key registry.Key) (string, uint32, error) {
	v, t, e := key.GetStringValue("Path")
	if errors.Is(e, registry.ErrNotExist) {
		return "", registry.EXPAND_SZ, nil
	}
	return v, t, e
}
func pathIndex(list []string, dir string) int {
	for i, p := range list {
		expanded, err := registry.ExpandString(strings.Trim(p, `"`))
		if err == nil && samePath(expanded, dir) {
			return i
		}
	}
	return -1
}
func inspectAt(exe string) (Status, error) {
	dir := filepath.Join(filepath.Dir(exe), "bin")
	s := Status{Binary: filepath.Join(dir, "repolens.exe"), Entry: dir}
	env, err := registry.OpenKey(registry.CURRENT_USER, `Environment`, registry.QUERY_VALUE)
	if err != nil {
		return s, err
	}
	defer env.Close()
	p, _, err := pathValue(env)
	if err != nil {
		return s, err
	}
	s.InPath = pathIndex(strings.Split(p, ";"), dir) >= 0
	if key, e := registry.OpenKey(registry.CURRENT_USER, ownerKey, registry.QUERY_VALUE); e == nil {
		defer key.Close()
		owner, _, _ := key.GetStringValue("Directory")
		s.Enabled = s.InPath && samePath(owner, dir)
	}
	dirs := filepath.SplitList(os.Getenv("PATH"))
	expanded, _ := registry.ExpandString(p)
	findConflict(&s, append(dirs, filepath.SplitList(expanded)...))
	return s, nil
}
func setEntry(s Status, enable bool) error {
	env, err := registry.OpenKey(registry.CURRENT_USER, `Environment`, registry.QUERY_VALUE|registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer env.Close()
	p, kind, err := pathValue(env)
	if err != nil {
		return err
	}
	if strings.Contains(s.Entry, ";") {
		return errors.New("installation directory contains a PATH separator")
	}
	list := strings.Split(p, ";")
	i := pathIndex(list, s.Entry)
	key, _, err := registry.CreateKey(registry.CURRENT_USER, ownerKey, registry.QUERY_VALUE|registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer key.Close()
	owner, _, err := key.GetStringValue("Directory")
	if err != nil && !errors.Is(err, registry.ErrNotExist) {
		return err
	}
	if enable {
		if i >= 0 {
			return nil
		}
		if owner != "" && !samePath(owner, s.Entry) {
			return errors.New("another desktop installation owns the terminal entry")
		}
		if err = key.SetStringValue("Directory", s.Entry); err != nil {
			return err
		}
		if p != "" {
			p += ";"
		}
		p += s.Entry
	} else {
		if !samePath(owner, s.Entry) {
			return nil
		}
		if i < 0 {
			return key.DeleteValue("Directory")
		}
		p = strings.Join(append(list[:i], list[i+1:]...), ";")
	}
	if kind == registry.EXPAND_SZ {
		err = env.SetExpandStringValue("Path", p)
	} else {
		err = env.SetStringValue("Path", p)
	}
	if err != nil {
		return err
	}
	if !enable {
		if err = key.DeleteValue("Directory"); err != nil {
			return err
		}
	}
	name, _ := windows.UTF16PtrFromString("Environment")
	windows.NewLazySystemDLL("user32.dll").NewProc("SendMessageTimeoutW").Call(0xffff, 0x1a, 0, uintptr(unsafe.Pointer(name)), 2, 1000, 0)
	return nil
}
