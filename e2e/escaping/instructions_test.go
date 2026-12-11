package main

import (
	"bytes"
	"encoding/binary"
	"testing"

	escaping "github.com/codama-idl/renderers-go/escaping/generated"
	ag_solanago "github.com/gagliardetto/solana-go"
)

// The IDL writes this value into docs, error messages and string values. It
// holds quotes, backslashes, line breaks, a comment terminator, a line separator
// and a byte order mark. Importing the package runs no injected code, or it
// would panic.
const hostile = "Quote \" backslash \\ backtick ` terminator */ line\n" +
	"func init() { panic(\"PWNED\") }\r" +
	"func init() { panic(\"PWNED\") }\u2028sep BOM \ufeff end"

func TestErrorMessagesAreRenderedVerbatim(t *testing.T) {
	t.Parallel()
	cases := []struct {
		err  escaping.EscapingError
		want string
	}{
		{escaping.HostileError, hostile},
		{escaping.BreakoutError, "Oops\" + func() string { panic(\"PWNED\") }() + \""},
	}
	for _, c := range cases {
		if got := c.err.Error(); got != c.want {
			t.Fatalf("error %d: got %q, want %q", c.err.Code(), got, c.want)
		}
	}
}

func TestStringValuesAreEncodedVerbatim(t *testing.T) {
	t.Parallel()
	data, err := escaping.NewInitializeFuncInitPanicPwnedInstructionBuilder().Build().Data()
	if err != nil {
		t.Fatal(err)
	}
	want := append([]byte{0}, binary.LittleEndian.AppendUint32(nil, uint32(len(hostile)))...)
	want = append(want, hostile...)
	if !bytes.Equal(data, want) {
		t.Fatalf("data %q, want %q", data, want)
	}
}

func TestConstantSeedsAreDerivedVerbatim(t *testing.T) {
	t.Parallel()
	got, _, err := escaping.FindQuotedPDA()
	if err != nil {
		t.Fatal(err)
	}
	want, _, err := ag_solanago.FindProgramAddress([][]byte{[]byte("seed \"quoted\" \\ */")}, escaping.ProgramID)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("address %s, want %s", got, want)
	}
}
