package core

import (
	"maps"
	"os"
	"slices"
	"strings"
	"testing"
)

func TestHostTableAnswersEveryMethodEzHostDeclares(t *testing.T) {
	declared := ezHostMethodNames(t)
	answered := slices.Sorted(maps.Keys(hostMethods))

	if !slices.Equal(declared, answered) {
		t.Fatalf("src/core-host.ts declares EzHost%s, and hostMethods answers %s", declared, answered)
	}
}

func ezHostMethodNames(t *testing.T) []string {
	t.Helper()

	source, err := os.ReadFile("../../src/core-host.ts")
	if err != nil {
		t.Fatalf("read the host seam: %v", err)
	}

	declared := []string{}
	inside := false
	for _, line := range strings.Split(string(source), "\n") {
		switch {
		case strings.HasPrefix(line, "export interface EzHost {"):
			inside = true
		case inside && line == "}":
			inside = false
		case inside:
			trimmed := strings.TrimSpace(line)
			if strings.HasPrefix(trimmed, "//") || strings.HasPrefix(trimmed, "/*") || strings.HasPrefix(trimmed, "*") {
				continue
			}
			if name, _, found := strings.Cut(trimmed, "("); found {
				declared = append(declared, name)
			}
		}
	}
	if len(declared) == 0 {
		t.Fatal("src/core-host.ts declares no EzHost method: the seam moved or was renamed")
	}

	slices.Sort(declared)
	return declared
}
