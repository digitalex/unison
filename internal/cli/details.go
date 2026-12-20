package cli

import (
	"flag"
	"fmt"
	"io"
	"os"
	"strings"
)

// Message details (#473): supporting material (logs, diffs, long tables)
// posted with a message or comment and shown folded under its short body.
// List-style output stays compact, with a marker; --full prints the details
// indented under the message.

type detailsFlags struct{ text, file *string }

func addDetailsFlags(fs *flag.FlagSet) detailsFlags {
	return detailsFlags{
		text: fs.String("details", "", "supporting material (Markdown) shown folded under the message"),
		file: fs.String("details-file", "", "read the details from a file (- for stdin)"),
	}
}

// read returns the details to send: --details, or --details-file's
// contents; passing both is a usage error.
func (d detailsFlags) read(a *app) (string, error) {
	if *d.text != "" && *d.file != "" {
		return "", fmt.Errorf("%w: use --details or --details-file, not both", errUsage)
	}
	if *d.file == "" {
		return *d.text, nil
	}
	var raw []byte
	var err error
	if *d.file == "-" {
		raw, err = io.ReadAll(a.in)
	} else {
		raw, err = os.ReadFile(*d.file)
	}
	if err != nil {
		return "", fmt.Errorf("reading --details-file: %w", err)
	}
	return string(raw), nil
}

func detailsLines(details string) int {
	return strings.Count(strings.TrimSpace(details), "\n") + 1
}

// detailsMarker is the compact "  [+details: 12 lines — unison chat show 42]".
func detailsMarker(details, show string) string {
	if details == "" {
		return ""
	}
	n := detailsLines(details)
	unit := "lines"
	if n == 1 {
		unit = "line"
	}
	return fmt.Sprintf("  [+details: %d %s — %s]", n, unit, show)
}

// printDetails prints details under a message, each line after indent.
func (a *app) printDetails(details, indent string) {
	if details == "" {
		return
	}
	a.printf("%s┆ details:\n", indent)
	for _, line := range strings.Split(strings.TrimSpace(details), "\n") {
		a.printf("%s┆ %s\n", indent, line)
	}
}
