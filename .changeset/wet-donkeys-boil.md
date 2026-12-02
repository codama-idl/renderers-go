---
'@codama/renderers-go': major
---

Render IDLs of the Codama v2 standard. The renderer now depends on the v2 releases of `@codama/nodes`, `@codama/visitors-core` and `@codama/errors`, and on `@codama/fragments` instead of `@codama/renderers-core`.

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
