package main

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"esbozo"
	"esbozo/internal/nodeerr"
)

// bundleFile is one file `ez bundle` writes into the folder it was given.
type bundleFile struct {
	path  string
	bytes []byte
}

func runBundle(argv []string, stdout, stderr io.Writer) int {
	folder := ""
	if len(argv) == 1 {
		folder = argv[0]
	}
	if folder == "" || strings.HasPrefix(folder, "--") {
		fmt.Fprintln(stderr, usageLine["bundle"])
		return exitUsage
	}

	files, err := bundleFiles(folder)
	if err != nil {
		fmt.Fprintf(stderr, "cannot name the bundle in %s: %s\n", folder, err)
		return exitWriteFailed
	}
	for _, file := range files {
		if err := os.WriteFile(file.path, file.bytes, 0o666); err != nil {
			fmt.Fprintf(stderr, "cannot write %s: %s\n", file.path, nodeerr.Message(err, file.path, false))
			return exitWriteFailed
		}
	}
	// Printed once every file landed: a run that fails says nothing on stdout.
	// The files it did write stay, because the module is replaced in place and
	// taking them back would take the host's previous bundle with them.
	for _, file := range files {
		fmt.Fprintln(stdout, file.path)
	}
	return exitOK
}

// bundleFiles is what `ez bundle` writes, in the order it writes them: the
// editor module, the Kalam a page with no `font` attribute fetches from beside
// it, and that font's licence. The bytes are the ones the binary already
// carries, so the font the bundle fetches is the font the core measures with.
func bundleFiles(folder string) ([]bundleFile, error) {
	resolved, err := filepath.Abs(folder)
	if err != nil {
		return nil, err
	}
	return []bundleFile{
		{filepath.Join(resolved, "esbozo-"+esbozo.Version+".js"), esbozo.EmbedBundle},
		{filepath.Join(resolved, "Kalam-Regular.ttf"), esbozo.Kalam},
		{filepath.Join(resolved, "OFL.txt"), esbozo.KalamLicence},
	}, nil
}
