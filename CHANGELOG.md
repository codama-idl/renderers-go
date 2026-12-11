# @codama/renderers-go

## 3.0.0-rc.2

### Patch Changes

- [#104](https://github.com/codama-idl/renderers-go/pull/104) [`4668a03`](https://github.com/codama-idl/renderers-go/commit/4668a0382012ed3a83b92abcd619c9ef75ceea96) Thanks [@lorisleiva](https://github.com/lorisleiva)! - Escape and validate IDL values written into generated code. Docs and error messages are rendered as `//` comments on every line they span, error messages, addresses and string values are rendered as escaped Go string literals, where lone surrogates are kept as `\ud800`-style escapes that the Go compiler rejects rather than being silently replaced, and the variables holding foreign PDA program ids only keep the letters and digits of these ids. Attributes rendered as they are, such as sizes, counts, offsets, error codes, integer and float formats, and integer and float values, must hold a value of their type, or rendering throws `CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE`. Account flags, i.e. `isSigner`, `isWritable` and `isOptional`, must be booleans too, or `either` for `isSigner`. Attributes given with another type, e.g. a size given as a string, now throw instead of being rendered as they are, sizes, counts, offsets and error codes must be non-negative integers, error codes must fit in a `u32`, and float values must be finite since Go has no literals for `NaN` and infinities.

## 3.0.0-rc.1

### Patch Changes

- [#101](https://github.com/codama-idl/renderers-go/pull/101) [`7a666f6`](https://github.com/codama-idl/renderers-go/commit/7a666f60c693a374b8bd9b54ba7670aadf190828) Thanks [@lorisleiva](https://github.com/lorisleiva)! - Update the Codama dependencies.

## 3.0.0-rc.0

### Major Changes

- [#94](https://github.com/codama-idl/renderers-go/pull/94) [`d9d9b08`](https://github.com/codama-idl/renderers-go/commit/d9d9b0882967be2101ef6effcb3e76f32ee7ec31) Thanks [@codama-releases](https://github.com/apps/codama-releases)! - Start major 3. Release candidates publish under the `rc` dist-tag while this major is in development.

- [#95](https://github.com/codama-idl/renderers-go/pull/95) [`661a7b4`](https://github.com/codama-idl/renderers-go/commit/661a7b408f30f60241d4776a65c8f69c4998b423) Thanks [@lorisleiva](https://github.com/lorisleiva)! - Render IDLs of the Codama v2 standard. The renderer now depends on the v2 releases of `@codama/nodes`, `@codama/visitors-core` and `@codama/errors`, and on `@codama/fragments` instead of `@codama/renderers-core`.
  
  **BREAKING CHANGES**
  
  **Codama v2 IDLs are required.** The renderer only accepts trees of the v2 standard, and rendering a root node whose `version` is not a 2.x version throws `CODAMA_ERROR__VERSION_MISMATCH`. Upgrade v1 IDLs with the `codama upgrade` command, or with `@codama/upgrade` as a `before` visitor of your Codama configuration.
  
  ```json
  {
      "idl": "program/idl.json",
      "before": ["@codama/upgrade"],
      "scripts": { "go": { "from": "@codama/renderers-go", "args": ["clients/go/generated"] } }
  }
  ```
  
  **Node.js 22.12.0 or later is required**, as Codama v2 does.
  
  **Generated Go names keep acronyms as single words.** Every generated name is derived from the words of node identifiers as the Codama v2 specification splits them, through the casing helpers of `@codama/fragments/casing`. Identifiers containing consecutive capitals now produce different exported Go names, e.g. `IncorrectTokenProgramIDError` becomes `IncorrectTokenProgramIdError` and `RaydiumCP` becomes `RaydiumCp`.
  
  **Account and instruction data must be structs.** Instruction arguments are read from the `data` of the instruction. Account or instruction data of any other type, e.g. a link to a defined type, which only native v2 IDLs can express, throws `CODAMA_ERROR__RENDERERS__UNSUPPORTED_NODE`. Arguments whose default value is injected from the instruction context, e.g. an account bump, are required arguments, as they were before.
  
  **Link override keys must match identifiers exactly.** Keys of `linkOverrides` are compared with node identifiers as they are, e.g. `Counter` rather than `counter` for a type from an Anchor IDL. The `resolvers` link override is removed, since resolvers are no longer value nodes in Codama v2.

## 2.1.0

### Minor Changes

- [#62](https://github.com/codama-idl/renderers-go/pull/62) [`e684ea6`](https://github.com/codama-idl/renderers-go/commit/e684ea6a7e4b891163ce05e927a725f9862d60b5) Thanks [@sonicfromnewyoke](https://github.com/sonicfromnewyoke)! - ### PDA helpers
  
  Generate `pdas.go` with a `Find<Name>PDA` helper for every structurally distinct PDA in the IDL (from `program.pdas` and inline instruction account defaults). Constant seeds are inlined as byte literals, variable seeds become typed parameters, and PDAs owned by another program derive under that program's id.
  
  ### Jupiter v6 fixes ([#63](https://github.com/codama-idl/renderers-go/issues/63))
  
  - Enums mixing data-carrying and empty variants now compile: empty variants are emitted as `ag_binary.EmptyVariant` fields, and every data enum gets `<Type>_<Variant>` index constants for its `Enum` field.
  - Generated files start with the canonical `// Code generated by @codama/renderers-go. DO NOT EDIT.` marker.
  - Instruction data is serialized with the discriminator declared in the IDL (8-byte Anchor sighash, u32, u8, ...), with no spurious leading byte. `DecodeInstruction` dispatches on the explicit IDL discriminator bytes (not a recomputed sighash or an alphabetical index) and the per-instruction decoder rejects mismatching discriminators.
  - `Build()` and `ValidateAndBuild()` now use pointer receivers and store the instruction pointer in `Impl`, so `Instruction.Accounts()` and the custom codec are always used.
  - Unset optional accounts are passed as the program id (or omitted, per the IDL's `optionalAccountStrategy`) by `GetAccounts()`; `SetAccounts()` accepts on-chain instructions that omit trailing optional accounts and no longer drops remaining accounts.
  - Jupiter v6 added as an e2e project (`e2e/jupiter`), with `e2e/anchor-to-codama.cjs` to convert Anchor IDLs.
  
  ### Other codec fixes
  
  - Default values of data-enum arguments render as Go literals (`Swap{Enum: Swap_Saber}`, or a builder closure for variants with payloads) instead of undefined constants.
  - Scalar enums use the integer size declared in the IDL (`type NonceState uint32` for `repr(u32)` enums) instead of always `uint8`.
  - Remainder-encoded instruction arguments and account fields (bare `string`, `bytes`, and remainder arrays) are written without a length prefix and read to the end of the buffer, matching programs such as Memo. Remainder fields nested inside defined types still go through ag_binary's reflection codec.
  - Accounts always serialize their IDL discriminator and `UnmarshalWithDecoder` rejects data with a different one.
  - Instructions with a constant discriminator (not an argument) or a field discriminator at a non-zero offset are encoded, validated and dispatched like leading field discriminators.
  - The instruction decoder is registered with solana-go at package init, so `ag_solanago.DecodeInstruction` works for the default `ProgramID` without calling `SetProgramID`.
  
  ### Generated code hygiene
  
  The generated packages pass `golangci-lint` with `errcheck`, `govet`, `staticcheck`, `revive`, `gocritic`, `gosec`, `perfsprint` and friends enabled (generated-file exclusions disabled): `SetProgramID` now returns the registration error, `Instruction_N_Count` is a constant, `any` replaces `interface{}`, codec methods use `if err := ...; err != nil` and `errors.New` for constant messages, and every exported symbol carries a doc comment (IDL docs are used for types and accounts when present). Program error constants keep their `<Name>Error` form on purpose, matching the solana-go clients users already know.
  
  Generated Go API changes: `SetProgramID` returns `error`; `InstructionImplDef` (an `ag_binary.VariantDefinition` that could never hold explicit IDL discriminators) is removed; `Build()`/`ValidateAndBuild()` are pointer-receiver methods; `GetAccounts()` returns a copy with optional-account placeholders applied. Enum default values on data-enum arguments remain unsupported.

- [#74](https://github.com/codama-idl/renderers-go/pull/74) [`6a2db48`](https://github.com/codama-idl/renderers-go/commit/6a2db4857557a03e760961e54e321b2357745a5d) Thanks [@sonicfromnewyoke](https://github.com/sonicfromnewyoke)! - Dependency refresh and generated go.mod:
  
  - New `goModule` option: the render visitor emits a `go.mod` for the generated package, with the Go dependency versions pinned in one place (`goMod.njk`); the e2e projects' go.mod files are now rendered from that same template.
  - Generated clients build against `github.com/gagliardetto/solana-go` v1.23.0.
  - Updated npm dependencies (`@codama/*` 1.10, `@solana/codecs-strings` ^8.2.0, and dev tooling), including support for codama's optional node collections and `injectedValueNode` (rendered via its fallback value).

## 2.0.0

### Major Changes

- [`acb3b3d`](https://github.com/codama-idl/renderers-go/commit/acb3b3d3f1c7d0e4abb8783c268386d04be207bf) Thanks [@sonicfromnewyoke](https://github.com/sonicfromnewyoke)! - Release v1.0.0 of `@codama/renderers-go`
