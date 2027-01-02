# Kedi DSL Language Specification

## Overview

Kedi is a lightweight domain-specific language (DSL) designed to orchestrate LLM interactions through a clean, Python-integrated syntax. It uses indentation-based scoping, supports typed values, and compiles to a runtime that executes prompts and threads values across computational steps.

## Anatomy of a Kedi Template

A Kedi template combines literal text with input substitutions and output placeholders.
At procedure and top level, templates are opened with `>>` (see **Template Blocks** below).

```kedi
>> The capital of <country> is [capital].
```

Components:
- **Literal text**: `The capital of` and `is` - passed as-is to the LLM
- **Input substitution**: `<country>` - replaced with the value of variable `country`
- **Output placeholder**: `[capital]` - the LLM fills this value

If `country` contains "France", the prompt becomes:
```
The capital of France is [capital].
```

### CLI Arguments

Command-line flags are available through the runtime-owned `args` binding (for example,
`args.name`). `args` is reserved and cannot be assigned by Kedi or embedded Python. Embedders can
configure a different reserved name with `kedi.lang.compiler.environment.CLI_ARGS_IDENTIFIER`
before compiling a program.

`--name ""` supplies an empty string and a flag without a value supplies `True`.
Read a flag whose name matches a dictionary method by key: `args["items"]`.

`__debug__` and `__builtins__` cannot be Kedi names (`K-RESERVED-NAME`), wherever a name is
declared or used: Python code always reads `__debug__` as `True`, and a `__builtins__` binding
would replace the builtins of every Python expression. Python code itself may use both.

After execution, `[capital]` is filled by the LLM (e.g., "Paris") and the variable `capital` becomes available in scope:
```kedi
>> The capital of <country> is [capital].
= <capital> is a beautiful city.
```

Multiple inputs and outputs can appear on the same line:
```kedi
>> <person1> and <person2> live in [city] and work at [company].
# After execution, both 'city' and 'company' are available as variables
```

## Core Concepts

### Program Structure

A Kedi program consists of:
- **Imports and exports**: Explicit module boundaries for sharing procedures, types, and values across `.kedi` files
- **Template blocks** (`>>`): LLM prompts with embedded substitutions and outputs
- **Procedures**: Reusable named blocks of code
- **Variables**: Explicit initialization and assignment
- **Returns**: Values returned from procedures or top-level
- **Python blocks**: Embedded Python code for computation
- **Comments**: Inline and block comments for documentation

### Indentation and Scoping

- Indentation defines block scope (like Python)
- Tabs count as width 4 for comparison
- The preprocessor inserts virtual BEGIN/END tokens on indentation changes
- A directive block has one body shape: configuration directives contain
  unprefixed `name: value` subsettings, while composite directives such as
  `> profile:` contain `>`-prefixed subdirectives. The two forms are not mixed
  in one body.

## Basic Syntax Elements

### Comments

```kedi
# This is an inline comment
> show: Use \# to display a literal hash character.

###
This is a block comment.
It can span multiple lines.
###
```

- Inline: Everything after an unescaped `#` is ignored; use `\#` for literal `#`
- Block: Lines containing only `###` (trimmed) start/end blocks; must appear in matching pairs
- Procedure docstrings: if the first statement inside a procedure body is a block comment, its body becomes the procedure's Python `__doc__` and is surfaced in editor hovers / virtual stubs

### Directive Values

Directive fields have explicit value contracts, shared by the parser, runtime,
and language server. Boolean fields use lowercase `true` and `false`; short
activation directives and named activation options retain `enabled` and
`disabled`. A whole backtick expression supplies a computed value:

```kedi
> history: enabled
> skills:
  enabled: `os.getenv("ENABLE_SKILLS") is not None`
> settings:
  parallel_tool_calls: false
  tool_reason: enabled
  stop_sequences: `["END", "STOP"]`
  tool_choice: none
> artifacts:
  enabled: true
  query_artifacts: `os.getenv("ENABLE_QUERY") is not None`
  store: file
```

The example assumes `os` is imported in the Python prelude. Computed activation
values must return Python `bool`, including short history/skills/codemode/hooks
directives and `query_artifacts`. Ordinary options return strings from the same
closed set as their plain form. Quoted plain values and Python containers
require backticks; they are not implicitly decoded. Numeric fields accept
numeric literals or numeric expressions, with their own bounds and units.
Booleans do not count as integers. Text fields preserve literal text.

There is no generic null/reset literal. Omission uses the field's existing
default or inheritance behavior; it does not clear an inherited configuration.
`tool_choice: none` is the string option that forbids tool calls, not Python
`None`. A Boolean or option field cannot be reset with a Python `None` either.
Handler fields require callable expressions. `approval` additionally accepts
the built-in policies `allow` and `deny`. Structural declarations and package
metadata retain their own syntax. Instructions remain templates, so Python
interpolation there uses angle brackets around the backtick expression.

The language server suggests known options while typing a value or requesting
completion manually, and reports invalid static literals as errors. It never
executes Python expressions for editor validation; computed values are checked
at runtime. SDK-specific options are validated against the final selected
adapter before model I/O. Static analysis uses SDK option sets only when the
adapter can be resolved without executing Python; it does not guess dynamic
selections or the kind of a Python binding that may shadow a profile.
The Python API still accepts native SDK objects for SDK-owned settings.
A colon alone does not open an automatic completion menu.

### Module Imports and Exports

Kedi modules can explicitly export top-level procedures, types, and values. Another `.kedi` file imports the module by file name without the `.kedi` suffix:

```kedi
> import: profiles

= <get_profile(`"Ada"`)> has id <`profile_id`>
```

In `profiles.kedi`:

```kedi
~Profile(name: str, id: int)

@get_profile(name: str) -> Profile:
  = `Profile(name=name, id=1)`

[profile_id: int] = `1`

> export:
  Profile
  get_profile
  profile_id
```

Imports resolve relative to the importing file. If no sibling module exists, Kedi falls back to bundled internal modules such as `> import: this`, then packages installed in the local Kedi registry. Only names listed under `> export:` are visible to importers; non-exported procedures, types, and top-level values stay private to the module.

Use `/` to import a module from a nested directory:

```kedi
> import: services/profiles
```

To import only part of a module's exported surface, list the required names in an indented body:

```kedi
> import: services/profiles:
  Profile
  get_profile
```

Selective imports do not create a namespace object; the selected names enter the current environment directly. Imports and top-level declarations share source-order write semantics, so the last declaration or import that provides a name wins. A module is initialized at most once per root program compilation; its already-loaded exported bindings are then published at each import directive's source position. Imports inside nested modules remain relative to the file containing that import.

Each name in one selective-import list must be unique. Repeating a name is a parse error rather
than an ambiguous duplicate binding.

To export every public name in a module, use `> export: *`:

```kedi
@get_name() -> str:
  = Ada

[xd: int] = `1`

> export: *
```

Public names are names that do not start with `_`, excluding the runtime-owned
`args` binding. Imported procedures can still read `args`, but `> export: *`
does not re-export it or replace the importer's CLI arguments. Explicitly
importing an exported `args` binding is rejected because the name is reserved.
If a module has no export directive, importing it does not expose any names.

### Packages

A package is described by `package.kedi`, a declarative manifest with exactly
one `> package:` directive and no executable statements:

```kedi
> package: kedi_http:
  version: 1.2.0
  source: src/kedi_http
  python: python@3.11-3.14
  python_dependencies:
    httpx>=0.27
```

The package name uses lowercase ASCII letters, digits and underscores, starts
with a letter, and is the root module name importers use. `version` is an
optional PEP 440 version.

`source` is relative to `package.kedi` and must contain `main.kedi`. From the package root, run `kedi install` (or `kedi install path/to/package.kedi`) to copy the manifest and that source tree into `$HOME/.kedi/registry/<package-name>`. Imports resolve the package root to `main.kedi`, so `> import: kedi_http` loads `src/kedi_http/main.kedi`; `> import: kedi_http/client` loads `src/kedi_http/client.kedi`.

The `python` field accepts only a fixed version (`python@3.11`) or an inclusive closed range (`python@3.11-3.14`). `python_dependencies` lists PEP 508 requirements. Both `kedi install` and `kedi add` install them into the interpreter running Kedi (`sys.executable`), using that interpreter's pip or `uv pip --python` when pip is unavailable. A dependency failure leaves the previous Kedi package in place. Importing a package or reading its manifest never installs dependencies. Packages installed from the registry or a Git URL may not use direct references (`name @ https://...`) in `python_dependencies`; local packages may.

`kedi_dependencies` lists the Kedi packages a package needs. Each entry is a package name, optionally with a PEP 440 specifier:

```kedi
> package: release_tools:
  version: 1.0.0
  source: src/release_tools
  kedi_dependencies:
    pi>=0.1
    kedi_http
```

- **Resolution.** Names resolve through the registry, the same way as `kedi add <name>`, for local and Git installs too. An entry cannot name a path, a URL, extras or a marker.
- **Before anything changes.** `kedi install` and `kedi add` resolve the whole graph first:
  - an installed package that satisfies every requirement on it is kept;
  - any other comes from the registry, whose active version must satisfy every requirement on it, both this installation's and those of the installed packages that stay;
  - a cycle, or a conflict that no version meets, is refused and names the requirements.
- **One transaction.** Dependencies install first. If a step fails, the packages the installation added are removed and the ones it replaced come back. Python distributions they added stay installed, and the error names them.
- **One version per Kedi home.** A package is installed once; there is no side-by-side versioning. The package the user asked for is recorded as `explicit`, a dependency as `dependency`, and an explicit install stays explicit when a dependent upgrades it.
- **Using them.** The package's own modules import a dependency like any installed package (`> import: pi`). That import makes the dependency's adapters selectable in the importing module (`> agent: pi`); modules that import the package do not gain them.

A removed package leaves nothing behind. Its install receipt records what the installation created, and how and when each thing goes:
- **Inside the package directory.** These go with the package: its source tree, and `.kedi-runtime/`, where its adapters keep run-time files.
- **Python distributions.** The receipt lists the distributions the install added to Kedi's interpreter. A reinstall keeps them on the record.
- **Upgrades.** A distribution the install only upgraded is recorded as changed and never reverted.

`kedi remove <package-name>` deletes the package and an interrupted installation's leftovers.
- **Needed packages stay.** A package that another installed package lists in `kedi_dependencies` is not removed; the error names its dependents.
- **Orphans go with it.** The dependencies it was the last to need, and that were installed only as dependencies, are removed too.
- **Python is left alone by default.** The Python distributions the package added stay: another program may use them.
- **`--with-python-dependencies` removes them too.** Even then, Kedi keeps any distribution that another installed package needs, that another installed distribution requires, or whose version changed since, and says which and why.
- **`--dry-run`** prints the plan without removing anything.

`kedi audit` also reports an installed package whose Kedi dependency is missing or no longer satisfies it, and exits nonzero.

`kedi python install <requirement>...` installs into Kedi's interpreter outside any package, so no `kedi remove` touches it; `kedi python install uv` installs uv there.

`kedi add <package-name>` resolves `https://registry.kedi-lang.org/v1/package/<package-name>.json` and installs the active package at its exact registry-verified Git commit, not repository HEAD. Set `KEDI_REGISTRY_URL` to use another HTTPS registry or a loopback HTTP test server. `KEDI_REGISTRY_MOCK_ROOT` selects a local source-directory fixture instead of the HTTP registry; it is for development, not verified distribution. Package installation writes a Kedi-owned `.kedi-install.json` receipt with the source kind, manifest digest, repository and commit provenance. `kedi audit` checks installed receipts against the registry's commit-status index without importing package code; it reports yanked and revoked commits as actionable findings.

To install an explicit GitHub source locally without involving the registry, pass a `git+https` URL:

```sh
kedi add git+https://github.com/user/project.git
```

Kedi performs a shallow, no-checkout clone with Git's blob filter, reads `package.kedi` at the repository root, then sparse-checks out only the declared source tree before installing it and printing the checked-out commit. The Git source must be credential-free and hosted on `github.com`; package sources are limited to regular files/directories, a bounded source-tree size, and literal directory paths rather than Git sparse-checkout patterns. This is intentionally separate from package-registry resolution: an explicit Git source is reported as unverified by `kedi audit`, even when its repository also hosts a registered package.

#### Package Adapters

A package can expose agent integrations under shortnames of its own. `adapters:` names
each one, its `kind`, and how Kedi builds it:

```kedi
> package: pi:
  version: 0.1.0
  source: src/pi
  adapters:
    pi:
      kind: agent
      command: node bridge.mjs
```

A module that imports the package then selects it like a built-in adapter:

```kedi
> import: pi
> agent: pi
> model: google/gemini-3.5-flash-lite
[summary] << Summarize README.md in one sentence.
```

- `kind: agent` declares an agent harness and `kind: adapter` an agent framework. Kedi checks
  the built adapter's kind and refuses one that differs. `> agent:` (agent mode) selects either
  kind. `> adapter:` (direct mode) refuses a harness and needs a framework that makes direct
  requests; a JSON-RPC bridge does not, so a bridge is selected with `> agent:`.
- `command:` launches a JSON-RPC bridge ([JSON-RPC Bridges](https://kedi-lang.github.io/kedi-docs/adapter-development/json-rpc-bridges/)) through `JsonRpcAdapter`. An argument
  that names a regular file of the package's `source` tree is passed as that file's absolute
  path, so `node bridge.mjs` runs the installed `bridge.mjs`. Kedi starts one bridge per
  command and model and stops it when the runtime closes. A program missing from `PATH` is
  reported before launch. The bridge gets `KEDI_PACKAGE_RUNTIME_DIR`, the package's
  `.kedi-runtime/` directory, for its run-time files, and `KEDI_BRIDGE_CACHE` below it for the
  bridge SDKs' preflight cache, so `kedi remove` takes them with the package.
- `environment: uv` runs a `command:` in a Python environment of the package's own, for a bridge
  whose harness pins what Kedi cannot share. The package's `source` holds a uv project at its
  root (`pyproject.toml` and `uv.lock`).
  - **At install.** `kedi install` and `kedi add` run `uv sync --frozen --no-dev
    --no-install-project` into the installed package's `.kedi-env/`. The environment's Python is
    one uv manages, downloaded there too, so upgrading a system Python cannot break it; set
    `UV_PYTHON_PREFERENCE` to let uv use an installed one. uv's cache is removed when the sync
    ends.
  - **When it fails.** If the sync fails or is interrupted (Ctrl+C), the new package is deleted
    and the previous version comes back. An installation that was killed outright leaves an
    environment without its `ready` marker, and the adapter then refuses to run until the package
    is installed again.
  - **uv.** It must be installed: `kedi python install uv`.
  - **Running.** The command's program runs from the environment when the environment has it,
    so `python bridge.py` uses the environment's interpreter. Nothing is installed into the
    interpreter running Kedi.
  - **Removal.** `kedi remove` takes the environment with the package.

  ```kedi
  > package: tools:
    version: 0.1.0
    source: src/tools
    adapters:
      tools:
        kind: agent
        command: python bridge.py
        environment: uv
  ```
- `environment_project:` names the uv project of an `environment: uv` instead, as a GitHub
  repository at an exact commit: `git+https://github.com/OWNER/REPOSITORY@<40-character commit>`.
  It is for a harness that ships no wheel and supports only a source checkout. A tag
  or branch is refused, because either can move; the commit is the content's identity.
  - **At install.** Kedi fetches that one commit, without history or tags, into
    `.kedi-env/project/`, drops its `.git`, and runs `uv sync --frozen --no-dev` there. That
    installs the project itself, editable, from its own `uv.lock`.
  - **Afterwards.** `project/` stays, because the editable install runs from it, and `kedi remove`
    takes it with the package.
  - **One per package.** The package's source then needs no `pyproject.toml` or `uv.lock`. Every
    `environment: uv` adapter of a package shares its environment, so they name the same project,
    or none.

  ```kedi
  > package: harness:
    version: 0.1.0
    source: src/harness
    adapters:
      harness:
        kind: agent
        command: python bridge.py
        environment: uv
        environment_project: git+https://github.com/example/harness@0123456789abcdef0123456789abcdef01234567
  ```
- `class:` names a Python adapter class as `module:Class`, built with `Class(model=...)`. Its
  module comes from the interpreter running Kedi, usually through `python_dependencies`; it is
  imported only when a program selects the adapter, never when the package is installed or
  imported.
- A shortname follows the package name rules and cannot be a built-in adapter's (`pydantic`,
  `langchain`, `claude`, `codex`, `acp`, `a2a`, `rpc`, `dspy`). Each entry has exactly one of
  `class:` or `command:`.
- An import registers the package's adapters in the importing module only. Importing a module
  that imports `pi` does not make `pi` selectable, while a procedure or profile written where
  `pi` is imported keeps its adapter wherever it is called. Two imported packages declaring
  one shortname fail at import, naming both.
- Package adapters come from installed packages (`kedi install`, `kedi add`). A sibling or
  bundled module of the same name takes precedence over the package and exposes none.

#### Package Models

A package can publish models under a prefix of its own. `models:` names each prefix and the
model class that serves it on each framework adapter:

```kedi
> package: fal:
  version: 0.1.0
  python_dependencies:
    kedi-fal==0.1.0
  models:
    fal:
      pydantic: kedi_fal:FalModel
      langchain: kedi_fal:ChatFal
```

A module that imports the package then selects its models with `> model:`. The text after the
first slash is passed to the package's class unchanged:

```kedi
> import: fal
> adapter: pydantic
> model: fal/flux/schnell
[img: Image] << Draw a cat.
```

- The keys are the framework adapters `pydantic` and `langchain`. Each names a Python class as
  `module:Class`: a Pydantic AI `Model` or a LangChain chat model, built with
  `Class(model=<name>)` when a program selects it. Its module comes from the interpreter running
  Kedi, usually through `python_dependencies`, and is imported only then.
- An adapter the package names no class for is refused before any request, with the adapters
  its models run on. An agent harness (`> agent:`) runs none.
- A prefix follows the package name rules and cannot be Kedi's own (`codex`, `typesafe`, `laya`)
  or a provider Pydantic AI or LangChain resolves (`openai`, `google`, `anthropic`,
  `openrouter`, and the rest).
- `> settings:` names the class does not declare are refused before the request
  ([Publishing models](https://kedi-lang.github.io/kedi-docs/adapter-development/publishing-models/)).
- A package model cannot be a `> fallback:`.
- Scoping follows package adapters: the prefix is selectable only in a module that imports the
  package; a procedure or profile written there keeps its model wherever it is called; two
  imported packages declaring one prefix fail at import, naming both. Inside that module, the
  package's prefix wins over a framework provider of the same name.

`KEDI_HOME`, when set, must be an absolute path. Kedi rejects a relative override so a program cannot switch registries merely because it changes its working directory.

> [!WARNING]
> Kedi packages are executable code. Importing a third-party package can execute its embedded Python with the importing process's permissions. A registry-verified commit pins package identity and source provenance; it does not sandbox that package or audit its capabilities. `kedi audit` checks registry status and manifest receipts, not every installed source file.

### Template Blocks (`>>`)

Template prompts are opened with `>>`. Continuation lines at the same indent
belong to the same block and are **newline-joined into one LLM run**. Outputs
from the block become available only after that single LLM run finishes. A
continuation row cannot read a field produced earlier in the same block with
`<name>`; start a new `>>` block if the next prompt needs that value.

```kedi
>> What's the [capital] of Turkey?
>> What's the [population: int] of <capital>?
```

Inside procedures, multiple blocks are separated by blank lines or a new `>>`:

```kedi
@do_something():
  >> Foo bar [baz]
  Baz foo [bar]
  Bar baz [foo]

  >> Bar baz [foooo]
  = <foooo>
```

Bare template lines (without `>>`) are a **parse error** at procedure and top level.
The first prompt line inside `> optimize:` also requires `>>`. Only `> auto:`
accepts bare rows as a code-generation specification, not an executable template.

For completion models, the runtime sends stable field-filling rules in a
`<TemplateInstructions>` instruction section, separately from the user message's
field list and rendered template. When tools, MCP, or skills are enabled, evidence
and tool-use boundaries appear in a sibling `<ToolCallInstructions>` section.
Neither section replaces scoped user instructions. In a conversation on a harness
(`> agent: claude` or `> agent: codex`), the `<TemplateInstructions>` section comes
at the head of the request's own message instead: a harness session keeps one set of
instructions, and a section that only typed turns carry would start a new session at
every switch between a text turn and a typed turn. The generated completion
output schema also describes capture values as replacements, not completed
templates; full sentences remain valid when a field requests them. This does
not change output types, provider output mode, or returned values. Raw invokes,
claims, and decision-model templates do not receive completion-specific rules.

### Raw Model Invokes (`<<`)

When a `>>` prompt has no output fields, Kedi sends the rendered prompt to the active
adapter as a raw model invoke and discards the model response:

```kedi
>> Summarize the project status in one sentence.
```

To keep the raw model response, put an untyped capture target in front of `<<`:

```kedi
[answer] << Summarize <topic> in one sentence.
= <answer>
```

An untyped capture keeps the model's text response as a string. `[answer: str] << ...`
is accepted but redundant.

Any other capture type asks the adapter for that type through its native structured
output:

```kedi
~Report(title, risks: list[str], score: int)

[report: Report] << Review <diff> and report the main risks.
[count: int] << How many services does <spec> describe?
```

The rendered prompt is sent unchanged, without field-filling rules, and the response
schema is the capture type itself rather than an object with one property per field.
The returned value is validated like a template output, and the binding keeps the
declared type, so a later `:=` is validated against it. Like every capture it stays the
program's native value and is never stored as an artifact. A typed capture is a structured (`produce`)
model call: the adapter must support structured output, and hooks and telemetry report
it as structured. An untyped or `str` capture remains a text (`invoke`) call.

Raw invoke prompts cannot contain output fields such as `[capital]`; use `>>` when you
want the model to fill named fields inside a template.

### Streams

A `Stream[Commentary]` capture streams what the agent says while it works, before its final
answer:

```kedi
[answer: Stream[Commentary]] << Inspect the parser and report what breaks.
> show: `answer`
= <answer>
```

A stream is a capture like any other: a promise of the call's value. Its value is the final
answer, a `str`, exactly what `[answer] << ...` returns. `<answer>`, Python (`` `answer` ``
in an expression) and every other ordinary read wait for that value. Two readers take the
chunks instead, as they arrive:

- ``> show: `answer` `` prints each chunk as it arrives, one line per chunk, and continues when
  the call ends. It shows the commentary only; read the value with `<answer>`.
- ``> loop [piece]: `answer`: `` runs once per chunk, in arrival order. `piece` is a
  `Commentary`: `<piece>` and `str(piece)` give its text, as does `piece.text`.

Each chunk is a completed message the agent said before a tool call: the same commentary
that [Agent Stream Events](#agent-stream-events) publish. Provider deltas and hidden reasoning
never stream, a subagent's commentary is its own, and the final answer comes only as the
value. Every reader sees every chunk from the first, so the stream can be shown and looped
over any number of times, also after its call has ended.

A `Stream[str]` capture streams the raw text instead: the visible text the provider sends,
as it sends it:

```kedi
[story: Stream[str]] << Write a short story about <topic>.
> loop [piece]: `story`:
    `typewriter(piece)`
[summary] << Summarize <story>.
```

Each chunk is a `str` whose size depends on the provider (a token, a word, a batch); do not
rely on it. ``> show: `story` `` prints the chunks as they arrive, one line per model message,
and ends the line when the stream ends, also when it fails. Only visible text streams: thinking, tool-call arguments and hidden reasoning
never do, and a subagent's text is its own. The value is the final answer. In a call without
tools, the chunks join into the value; with tools, the chunks also carry the text the model
says before each tool call, so they need not: the text of the model's next message, after a
tool call, starts with a `"\n"` chunk of its own, so the messages do not run together. Only the call's own model requests stream;
every other call keeps its ordinary requests. Once the first chunk has arrived, no model
request is retried or sent to a fallback model, since readers have already seen its text.
A raw text stream needs the `text_deltas` capability: Pydantic AI, LangChain, Claude Agent
SDK and Codex. Claude Agent SDK asks for partial messages only for such a call.

A `Stream[Audio]` capture streams speech while the model speaks. It needs `> import: media`:

```kedi
> import: media
[speech: Stream[Audio]] << Read the release notes aloud.
> loop [chunk]: `speech`:
    `player.write(chunk.data)`
```

Each chunk is an `AudioChunk` with three fields:

- `data`: bytes;
- `sample_rate`: an int;
- `format`: `"pcm16"` or `"mp3"`.

`pcm16` data is signed 16-bit little-endian mono PCM with no header. Each chunk holds whole
samples, so it plays as it arrives, and chunks join by concatenation. Kedi re-frames what the
provider sends at sample boundaries. `mp3` data is an opaque slice of an MP3 stream.

The value is the speech as `Audio`, exactly what `[speech: Audio] <<` gives: WAV for `pcm16`,
MP3 for `mp3`. `> show:` shows that value once the stream ends, rather than each chunk.

A speech stream has these rules:

- **Only some models stream.** A model streams speech only through its own `kedi_speech_stream`
  method, as a package's text-to-speech model can. Realtime models, and LangChain's Gemini and
  OpenAI audio models, are refused before any request; capture their speech as `[x: Audio]`.
- **No attachments.** A call with attachments, or with a tool that returns audio, has the model
  name an audio instead of speaking. That does not stream, and is refused too.
- **It needs `audio_deltas`.** Pydantic AI, LangChain and JSON-RPC bridges that negotiate
  `audioDeltas` have it. The request counts once, and no request is retried after the first
  chunk.

A `Stream[Report]` capture, for a type with fields, streams its output's fields as the model
writes them:

```kedi
~Report(title, risks: list[str], score: int)
[report: Stream[Report]] << Review <<diff>>.
> loop [snap]: `report`:
    `print(snap.ready_fields())`
= `report.score`
```

Each chunk is a `StreamSnapshot` of the fields that have finished so far, published each time
fields finish. A field finishes when its value has closed in the model's output, the next field
or the end of the object follows it, and the value validates against the field's type. Only
top-level fields stream: a list or a nested object finishes when it closes.

- `snap.title` gives a finished field's value: the value the field has in the `Report`. A field
  still streaming raises `FieldNotStreamed`, a `LookupError`; a name the type does not have
  raises `AttributeError`.
- `snap.is_ready("title")` tells whether a field has finished, and `snap.ready_fields()` lists
  the finished fields in the order they finished.
- ``> show: `report` `` prints each field once, as it finishes: `str(snap)` gives the fields
  that snapshot added, one `name: value` line each.

The value is the `Report`, exactly what `[report: Report] <<` gives, and the last snapshot holds
every field, also one the model left to its default. A structured stream has these rules:

- **A field that streamed stays.** When the output fails validation and the model corrects it,
  the correction fills the fields that had not streamed. A field that had streamed keeps the
  value readers saw, and the `Report` is validated again with it.
- **Fields stream from the output call.** A model that writes its output as text (native or
  prompted output) streams it the same way in direct mode; in agent mode, its fields arrive with
  the last snapshot.
- **It needs `partial_outputs`.** Pydantic AI has it, in direct and agent mode. No request is
  retried after the first snapshot.

A template's fields can resolve the same way, each as soon as its value closes, when
`early_fields: enabled` is set in `> settings:` (default disabled):

```kedi
> settings:
  early_fields: enabled
>> The topic of <<ticket>> is [topic] and its priority is [priority: int].
>> Draft a reply about <topic>.
```

The second template needs only `topic`, so it starts as soon as `topic` has closed in the first
answer, before `priority` is written. Every field still has its value when the call ends, and
nothing else changes. The rules:

- **Disabled changes nothing.** Without the setting no request streams, and each template
  resolves all its fields when its call ends, as it always did.
- **Only where it can help.** Fields resolve early only in the parallel engine, outside a
  conversation (with `> history: enabled` the next turn waits for this one anyway), on an
  adapter with `partial_outputs`, and only for fields the model writes: not an `@` capture, a
  media field or a field CodeMode code submits. Elsewhere the setting is ignored.
- **A field that resolved stays.** An output correction cannot change it, and the call's value
  keeps it.
- **No retry after the first early field.** A request or call that fails after a field has
  resolved is not repeated, since another call may already use that field; the call's other
  fields fail with its error.

The call is an ordinary text (`invoke`) call, or a typed (`produce`) one for `Stream[Report]`:
history records its value, `> budget:` counts its model requests as for any call, its usage is
reported when it ends, and hooks see the value. Once the first chunk has arrived, Kedi never
restarts the call, since readers have already seen that chunk. Recovery inside the agent's run still applies: an adapter's request retries and
fallback models retry only the failing model request, so no chunk repeats. A failure the run
does not recover from ends the stream. Its error is raised when a `> loop` over the stream
has read the chunks before it, and when the value is read.

A `Stream[Commentary]` needs an adapter that publishes its commentary (the `stream_events`
capability: Pydantic AI, LangChain, the Claude Agent SDK, Codex, ACP and A2A, and JSON-RPC
bridges that negotiate `events`); each other stream needs the capability its rules name. Any
other adapter fails before the call, and the editor reports it.
With `KEDI_PARALLEL=0`, calls run one at a time, so a stream's chunks are read after its call
has ended. An input in the Kedi REPL waits for its calls before it ends, so a stream shown in a
later input replays its chunks; the REPL shows every call's commentary while it runs anyway
(see Terminal REPL). A Kedi Notebook cell works the same way and shows its output as it prints
it, so a stream shown in the cell that makes its call appears as it arrives.

`Stream[Commentary]`, `Stream[str]`, `Stream[Audio]` and `Stream[Report]` are, for now, the only
streams, and only a raw capture streams: a type without fields (`Stream[int]`), a template
field, a procedure return or a nested type (`list[Stream[Commentary]]`) cannot, and Kedi and the
editor refuse them.

### Sessions

A session is an open-ended exchange with a model: it takes input as it goes and says things back,
until the program closes it. `> session [call]: profile:` opens one with its first input, a single
`>>` template; `> send` gives it more input; a `> loop` over the handle reads what happens, one
`SessionEvent` at a time; and `> close [result]: call` ends it and binds its `SessionResult`:

```kedi
> profile: helper:
  > instructions: Be brief.
> session [chat]: helper:
  >> Greet the user.
> loop [event]: `chat`:
  > if: `event.kind == "turn_complete" and done()`:
    > close: chat
  > if: `event.kind == "turn_complete" and not done()`:
    > send: chat:
      >> <next_line()>
> close [result]: chat
= `result.text`
```

Each input is one turn. A text session runs a turn as an ordinary call with the profile (its model,
tools, budget, usage and hooks), in a conversation of the session's own: the model sees the
session's earlier turns, whatever `> history:` says, and the program's own calls never see them.
The profile's adapter must keep a conversation (stateful history, as `> history: enabled` needs);
on one that does not, `> session` fails.

- **Events.** `event.kind` is `text` (the model's text for a turn, in `event.text`),
  `turn_complete`, `interrupted` (a turn cut short) or `error` (a turn failed, in `event.error`;
  the session stays open). Each event is read once: a later `> loop` continues where the last one
  stopped.
- **The loop ends when the session ends.** Close it from the loop, on a `turn_complete`, or the
  loop waits for more. A name bound inside a loop body does not outlive the loop, so close it
  there with `> close: chat` and bind the result after the loop; closing a closed session again
  only binds its result. The editor warns about a loop over a session with no `> close` of it,
  and no `=`, in its body (`K-SESSION-LOOP-OPEN`).
- **`> interrupt: chat:`** cuts the running turn short and gives its input as the next turn;
  input waiting behind the running turn is dropped. `> close` cuts a running turn short too. A
  turn cut short or failed stays in the result's transcript, but not in the session's
  conversation.
- **The result.** `result.transcript` lists each `SessionTurn` (`speaker`, `user` or `model`, and
  `text`), and `result.text` is the model's last text. A realtime session's transcript comes from
  the session's history as it closed: what each side said, in order, cut replies included.
- **A session belongs to its invocation,** as a task does. One the program never closed is closed
  when the invocation ends, and the invocation fails. Interrupting the program, as Kedi Notebook's
  interrupt does, ends its sessions.
- **Session input** takes no output captures. A reference (`<<photo>>`, `<<clip>>`) attaches a
  value to the turn, as in a model prompt: a text session's model gets it as an attachment.
  `> send` to a subagent task takes text only.
- With `KEDI_PARALLEL=0`, each turn runs where its input is given, and its events wait for the
  loop.

**Realtime sessions.** When the profile's `> model:` is a realtime model Pydantic AI knows
(`openai/gpt-realtime`, `google/gemini-3.1-flash-live-preview`, `xai/grok-voice-latest`, …), the
session holds one realtime connection from `> session` to `> close`, and the model speaks. For a
realtime model Kedi does not know by name, `realtime: enabled` in `> settings:` makes the session
realtime; `realtime: disabled` makes it a text session whatever the model:

```kedi
> profile: voice:
  > model: openai/gpt-realtime
  > use: weather
  > settings:
      voice: marin
> session [call]: voice:
  >> What is the weather in Paris?
> loop [event]: `call`:
  > if: `event.audio is not None`:
    `speaker.play(event.audio)`
  > if: `event.kind == "turn_complete"`:
    > close: call
> close [result]: call
= `result.text`
```

- `speech` events carry the model's voice as it speaks: an `AudioChunk` in `event.audio` (PCM16
  at the model's rate, as `Stream[Audio]` chunks are), or its next words in `event.transcript`.
  `text` carries what the model said in the reply, whole. `turn_complete` follows once the model
  has answered everything given so far: input sent while it answers is answered in the same
  turn.
  `transcript` carries what the user said, heard from audio input, when the model transcribes
  it.
- The model calls the profile's tools during the exchange (a `tool_call` event names each), with
  the approvals and hooks an agent run applies; each turn's input goes through the adapter's
  `user_prompt_submit` hooks, as a call's prompt does. Each model response is a request for
  `> budget:`: one the program's input asks for is admitted before the input goes out; the others
  (after a tool's result, to speech, or started by the model itself) are counted when the turn
  ends, and a refusal ends the session with the budget's error. Each reply's usage is reported,
  and Kedi traces it as an agent call (`run_agent`); usage the provider reports as the session
  ends counts too.
- `> interrupt` cuts the reply the model is giving; what the model had said when it stopped stays
  in the transcript. While no reply is being given (a tool runs, or an earlier cut has not
  settled), it gives its input as `> send` does. It needs a model that supports interruption;
  otherwise it fails, and `> send` queues the input instead. Input given while spoken input (a
  clip or a live stream) is still going out waits for its end; a `> interrupt` that cuts a reply
  stops the spoken input and drops what waits, and where the model takes manual turn control
  (OpenAI) the audio the cut turn had sent is discarded. When the user speaks over the model, its
  reply is cut the same way, with an `interrupted` event.
- Realtime sessions need an adapter with the `sessions` capability (Pydantic AI); any other
  adapter fails at `> session`, and the editor reports it. A realtime model answers turns without
  Pydantic AI's agent graph, so a profile with `> output:`, `> codemode:` or `> fallback:` fails at
  `> session`, and no history processing runs.
- **Audio input.** A turn with a referenced `Audio` value (`>> <<clip>>`, 16-bit PCM WAV of any
  rate and channel count) is a spoken turn: Kedi sends it at the model's rate, in 20 ms frames
  no faster than it plays (as a microphone would), and 1.5 s of silence after it lets the
  model's voice activity detection end the turn. A referenced `Stream[Audio]` is heard live,
  as its chunks arrive (PCM16 chunks only), at the same pace. The turn's text and
  images go first, as context, and a referenced text value goes as a note (`city: Paris`). A
  realtime session takes text, audio and images, by content; an image needs words or audio
  beside it, and a value holding media is refused.
- The connection runs on the invocation's event loop.

### Substitutions (R-values)

Substitutions insert text into templates using `<...>`:

```kedi
# Variable substitution
>> The city is <city>

# Procedure call
>> The country is <get_country(Paris)>

# Nested calls
>> Result: <outer(<inner(x)>)>

# Inline Python expression (note the backticks)
>> Sum is <`2 + 3`>

# Bare inline Python segments are also valid in templates
>> Review this code `"def add(a: int, b: int) -> int: return a + b"`.
```

Inside a template, both `<`...`>` and bare `` `...` `` evaluate Python and insert
its text. Bare backticks are useful when the expression contains characters
such as `>` or `[]` that would otherwise need escaping in literal template text.

**`<...>` always renders text.** A substitution renders a value that has a text form: text
that comes from the value's data alone, in one canonical form, without running a `__str__` or
`__repr__`.

| Value | Renders as |
| --- | --- |
| `str` | the text itself |
| `int`, `float`, `Decimal` | the number: `3`, `1.5`, `1.10`; `NaN` and infinities are errors |
| `bool` | `true`, `false` |
| `datetime`, `date`, `time` | ISO 8601: `2026-11-16T10:00:00Z`, `2026-11-16`, `09:05:00` |
| `UUID` | its canonical form |
| an `Enum` member | its value, by these rules |
| `list`, `tuple`, `dict` with `str` keys | compact JSON, checked item by item: `["a",1]`, `{"k":[1,null]}` |

`None` inside a container renders as `null`, and a `Decimal`, date, time or `UUID` inside one is a
JSON string (`["1.10"]`). `> show: <flag>` displays `true`; ``> show: `flag` `` displays the Python
value itself, `True`. Any other value is a type error that names the
offending part, for example `<order> renders text, but order["items"][2] is of type Client`:
`None` itself, media, bytes, sets (no stable order: ``<`sorted(ids)`>``), paths
(``<`str(path)`>``), `timedelta`, `complex`, NamedTuples, dict and list subclasses, models,
`~Type` values, dataclasses, clients and other objects, and a container that contains itself
or nests deeper than 64 levels. Rendering them through a `repr` would be opaque and could leak
data such as an API key held by a client object. Convert explicitly when you want text
(``<`str(value)`>``, ``<`report.title`>``), or pass the value by reference with `<<...>>`
(below). The editor reports `K-SUBSTITUTION-TYPE` when the declared type decides it, for
example `[ids: set[int]]` or `[lines: list[Line]]`; `list`, `dict`, `Any` and unannotated
values are checked at run time.

A template is text wherever it appears. `[x] = <proc()>`, `= <proc()>` and an argument such
as `<f(<g()>)>` all produce text. A native value comes from single-backtick Python only, and
only where the backtick stands alone as the whole right-hand side or argument:
``[v: list[str]] = `items` `` keeps the list, while ``[s] = Total `items` `` binds the text
`Total ["a","b"]`, as a template would write it:

```kedi
[profile: Profile] = `get_profile("Ada")`   # the Profile value
[summary] = <get_profile(Ada)>               # error: a Profile has no text form
= <describe(`profile`)>                      # the argument is passed natively
```

Strings are never converted to other types implicitly: `[n: int] = <count>` is a type error,
"the right-hand side is text, which does not match the annotation int" (use
`` [n: int] = `count` ``), and a string is never loaded as an image. When the annotation can
never accept a string (`int`, `float`, `bool`, `bytes`, `None`, `list[...]`, `dict[...]`,
`set[...]`, a declared `~Type`, or a union or `Optional` of those), the program is rejected
before it runs and the editor marks the line (`K-TEXT-INIT`); `str`, `Literal[...]`, a union
with `str`, `Any` and a backtick type are checked when the line runs. A copy is rejected the same
way when its name is certainly text: `` [n: int] = `count` `` after `[count] = 3`, with no other
binding of `count` in the program. With any other binding, the line is checked when it runs.

### References (`<<...>>`)

A model prompt passes a value **by reference** with `<<name>>` or `<<proc(...)>>`. The prompt
text gets the value's ID, and the value itself is attached to the model's context under that
ID:

```kedi
> import: media
> import: filesystem

[spec] = `read_text_file("spec.md")`
[cat1: Image] = `image("cat.png")`
>> Does <<cat1>> match the description in <<spec>>? Compare <<cat1>> carefully. [ok: bool]
```

The model receives one user message: the attachments, then the prompt text.

```text
<attachments>
<image id="cat1" type="image/png">
[the image]
</image>
<document id="spec" type="text/plain">
...contents of spec.md...
</document>
</attachments>
Does cat1 match the description in spec? Compare cat1 carefully.
```

- **IDs.** A binding's ID is its name: `<<cat1>>` writes `cat1`. A procedure call gets a
  temporary ID: `<<image(cat.png)>>` writes `image_result_1`, the next call in the same prompt
  `image_result_2`. A name given in Python (`Image.from_path(path, name="cat")`) wins over
  both. A list of media attaches each item: `<<cats>>` writes `cats_1, cats_2`.
- **Once per prompt.** Every mention uses `<<...>>`; the content is attached once and later
  mentions write only the ID. The same content under two names is attached once, and both
  mentions show the first ID; a name reused for different content becomes `cat1_2`.
- **What is attached.** Media go as native image, audio, video or PDF parts. Any other value
  is a `<document>` holding its text form, exactly the text `<value>` renders: scalars as
  `text/plain`, lists, tuples and dicts as JSON (`application/json`). References also accept
  models, `~Type` values and dataclasses, written as JSON by their own schema; a set of two or
  more items or a non-finite number inside one is an error that names the field. `None` and
  values without a text form (a set, for example) are errors.
- **Media inside a value.** Media in a dict, a model, a dataclass or a mixed list are attached
  each under a name derived from its path (`report_photo`, `report_pets_1`), and the value
  goes as JSON with a placeholder naming each one: `{"title":"Q3","photo":"<image report_photo>"}`.
  An image also referenced directly keeps its first name, and only media the value's
  serialization writes are attached (an excluded field is not).
- **Stored values.** A value that already is an artifact, which only an agent session creates
  (for example from a large tool result), goes as its reference: `<artifact id="log">` with the artifact
  reference, and the model reads it with the artifact tools. When the call has no artifact
  tools, the value is opened and attached in full. Size never decides anything: plain values
  are attached in full however large they are, and `<log>` always writes the text itself,
  never an artifact reference.
- **File names** never reach the model. Attached content is not escaped: a document that
  contains `</document>` can close its element early, so do not treat referenced content as
  instructions.
- **Where.** References are valid only in model prompts: `>>` templates (with or without
  output fields), `[x] << ...` and `[x: T] << ...` raw invokes, and `> if:` / `> loop:`
  template conditions, including those that run on decision models, and `> task` prompts,
  whose attachments go to the child, and session input (`> session`, and `> send` or
  `> interrupt` to a session), whose attachments go to the turn. Anywhere else, such as an
  initialization, an assignment, a return, `> show:`, `> instructions:`, `> send` to a
  subagent task or a procedure argument, `<<...>>` is a parse error (`K-REFERENCE-CONTEXT`).

`<cat1>` for an image is a type error, not an attachment: `<...>` always renders text.
Whether a list of strings is written into the text (`<items>`) or attached as a JSON
document (`<<items>>`) is your choice.

### Media Input

Load images, audio, video and documents with the bundled `media` module, and pass them to a
model prompt by reference:

```kedi
> import: media

[cat_image: Image] = `image("photos/cat.png")`
[dog_image: Image] = `image("photos/dog.png")`

>> Compare <<cat_image>> and <<dog_image>>. Is <<cat_image>> the happier one? [answer: bool]
>> Extract the total of the receipt in <<image(photos/receipt.png)>> as [total: float].
```

`> import: media` exports the loaders `image`, `audio`, `video` and `document`, `save` and
the types `Media`, `Image`, `Audio`, `Video` and `Document`. A loader takes a path relative
to the working directory, an `http(s)` URL or a `data:` URI. Paths follow the filesystem
module's rules: with `KEDI_WORKSPACE_POLICY=strict` (the default) they cannot leave the
working directory, and `.env` files are refused. A media value is limited to 20 MB.
`media_limit` in `> settings:` lowers that for the requests in its scope on Pydantic AI and
LangChain: `5MB`, `512KB` or a number of bytes (KB and MB are binary). A larger attachment
fails before the request, naming it. The setting overrides `PydanticAdapter(media_limit=...)`
and `LangChainAdapter(media_limit=...)`, is not sent to the model provider, and does not check
values held as a URL or a provider file ID.

Loading is always explicit. A binding, parameter or capture typed `Image` accepts media
values (and Pydantic AI or PIL equivalents) only; a string is never read as a path or URL.
`` [photo: Image] = `image("cat.png")` `` loads the file, `[photo: Image] = cat.png` is a type
error, and so is a call such as `<caption(cat.png)>` for a parameter typed `Image`.

| Kind | Formats | Reaches the model as |
| --- | --- | --- |
| `Image` | PNG, JPEG, GIF, WebP | `<image>` with the image |
| `Audio` | WAV, MP3, OGG, FLAC, AIFF, AAC | `<audio>` with the audio |
| `Video` | MP4, MOV, WebM, MKV, FLV, MPEG, WMV, 3GP; YouTube URLs | `<video>` with the video |
| `Document` | PDF | `<document>` with the PDF |
| `Document` | UTF-8 text, Markdown, CSV, HTML, JSON, XML, YAML, TOML | `<document>` with the text |

A text document reaches every model as text inside its `<document>` element, whatever its
size: the program chose to attach it, and the artifact threshold never turns referenced
content into an artifact. Office files (docx, xlsx, pptx) are rejected: convert them to PDF or
text.

Provider support with the Pydantic AI and LangChain adapters:

| Provider | Image | Text document | PDF | Audio | Video |
| --- | --- | --- | --- | --- | --- |
| OpenAI | yes | yes | yes | audio models; WAV and MP3 | no |
| Anthropic | yes | yes | yes | no | no |
| Google Gemini | yes | yes | yes | yes | yes, including YouTube URLs |
| AWS Bedrock | yes | yes | yes | no | Nova models |

Kedi fails before the model call when a known provider cannot take an attachment, for
example video on OpenAI. With LangChain it also honors the model profile flags
(`image_inputs`, `pdf_inputs`, `audio_inputs`, `video_inputs`).

Agent harnesses take part of this:

| Harness | Media | Sent as |
| --- | --- | --- |
| Claude Agent SDK | images and PDFs | content blocks, from data or an http(s) URL |
| Codex | images | data as a temporary local file for the turn, an http(s) URL or an OpenAI file id |
| ACP | what the agent's `promptCapabilities` allow | image and audio blocks; PDFs and video as embedded resources; URLs are downloaded first |
| A2A | the media types the agent card's `defaultInputModes` list | `raw` parts for data, `url` parts for http(s) URLs, each with its media type and file name |

Text documents go inline on all four. Other media, and media the ACP agent or A2A card does
not advertise, fails before the call. None replays its history through Kedi, so each turn of
a continued conversation sends the media it references. Kedi's own A2A server lists only
`text/plain`, so it is refused media.

WebGPU does not accept media and fails before model I/O. The editor reports media prompts on
adapters without media input; it does not check which kinds a harness reads.

Decision models read less. Jev (`typesafe/...`) reads images and text documents: images
reach TypeSafe as image assets, and Kedi downloads image URLs first. TypeSafe image input
is experimental and takes PNG or JPEG images of 16 MiB at most, each side 280 to 1568
pixels ([TypeSafe image limits](https://docs.typesafe.ai/images)); Kedi checks these before the call. Laya reads text documents; its engine checkpoint `laya/vega` (laya 0.5+, PyTorch) also reads one image, audio or video per decision, sent as data with the prompt text as context for each question. The Decisions endpoints (`openai-decisions/...`, `google-decisions/...`, `cloudflare-decisions/...`) read images, sent as data. Kedi rejects any other attachment for them before the call.

**Video settings (Gemini).** `video()` and `Video.with_settings()` take a clip's `start` and
`end` offsets in seconds, `fps` (frames sampled per second, above 0 and at most 24) and
`resolution` (`low`, `medium` or `high`; Gemini 3 and later):

```kedi
> import: media

[intro: Video] = `video("talk.mp4", start=0, end=30, fps=2, resolution="low")`
[reply] << Summarize <<intro>>.
```

Settings omitted from `with_settings()` are kept, and `None` clears one. They are part of
the value's identity: two clips of one file are two attachments, a different clip is sent
again in history, and a cached call with a different clip calls the model again. Only
Gemini reads them, so Kedi refuses a video with settings for any other provider, including
an unrecognized one, rather than sending the whole video. JSON serialization of a `Video`
keeps only its source, not its settings.

URLs go to the provider as URLs when the model accepts them. Otherwise Kedi downloads them,
over `http(s)` only, with private and cloud-metadata addresses blocked. YouTube URLs are
never downloaded, and only Gemini reads them. `s3://` and `gs://` URIs pass through. Do not
build media URLs from untrusted input.

**Image output.** `[img: Image] << Draw a cat.` asks the model for an image and binds an
`Image`, an ordinary media value: reference it (`<<img>>`), `save()` it or show it. An image
model draws it: with Pydantic AI, an image model (`google/gemini-2.5-flash-image`) or an
OpenAI Responses model (`openai/gpt-6-luna`), which gets the image generation tool; with
LangChain, a chat model whose profile sets `image_outputs` (Gemini image models). Image models
take no tools: Kedi's artifact tools are left out for them, and a call with `> use:` tools fails
before the request.
Any other model names an image of its request instead (see Media in outputs below), and an
OpenAI Responses model may draw or name one when there is one to name. A model that cannot draw
fails before the
call when nothing could be named: no image attached, and no tool, MCP server or archived
history that could return one. On adapters without image output (the Claude Agent SDK,
Codex), the model can only name an attached image; without one the call fails before it
starts. The editor reports `[x: Image] <<` on adapters without image output unless the prompt
attaches media.

**Speech output.** `[speech: Audio] << Read this aloud: <script>` asks the model itself to speak
and binds an `Audio` (WAV): reference it, `save()` it or play it in Kedi Notebook. Its
`transcript` holds what the model said, when the model reports it. With Pydantic AI the model must
be a realtime model (`google/gemini-3.1-flash-live-preview`, `openai/gpt-realtime`): Kedi opens a
one-shot realtime session, sends the prompt, keeps the reply's speech and closes the session.
A request model whose class sets `kedi_speech = True` (a package's text-to-speech model, such as
`> model: fal/kokoro/american-english` after `> import: fal`) speaks through one ordinary request
instead, answering with an audio file part.
With LangChain, an audio chat model: a Gemini TTS model (`gemini-2.5-flash-preview-tts`), which
reads the prompt aloud and so gets no instructions, or an OpenAI audio model (`gpt-audio`).
`voice` in `> settings:` picks the voice (Kore on Gemini, alloy on OpenAI; on LangChain, a chat
model with a `voice` field gets it, and LangChain's Gemini models take none). A speech request sends text only and offers no tools; only the program's own
`> instructions:` go with it. It stays outside the conversation: with `> history: enabled` it
neither reads nor records history. It counts as one model request for `> budget:`, and fallback
models are not tried for it. Any other model or adapter fails before the call, and the editor
reports `[x: Audio] <<` on adapters without speech output. A prompt that attaches media, or a
call with a tool in scope that declares an audio return type (`-> Audio`, `-> list[Audio]`,
`-> Media`), does not speak: the model names an audio of its request instead (see Media in
outputs below), and the call is an ordinary turn of the conversation. Other tools leave the
call speech; a speech request does not offer them.

**Media from tools.** A tool that returns media (an `Image`, a `Document`, or a dict or model
holding them) gives it to the model as media. The tool result names each one with a
placeholder (`<image snap_result_1>`, or JSON holding placeholders), and the media follow
natively: Pydantic AI places them inside the tool result where the provider takes them
(Anthropic, Gemini 3) and in a following user message otherwise (OpenAI, Gemini 2.x); LangChain keeps them
in the tool message when the model's profile sets `image_tool_message` or `pdf_tool_message`
and moves them to a following user message otherwise. Provider rules and `media_limit` apply as
for prompt media, and media are never stored as artifacts. Names are unique within a request,
and across the requests of a conversation (see History below), and a tool's media never take
an attachment's name. The model can answer with them by name (see Media in outputs below).
CodeMode code receives the
placeholders, and media its result names are attached to it. The Claude Agent SDK, Codex and
WebGPU tool bridges send text only: the model reads a tool error instead. PostToolUse hooks see
the result as the adapter sends it, media included.

**Media in outputs.** A model never writes media. Where its answer holds an `Image`, `Audio`,
`Video`, `Document` or `Media` (the output itself, a template field, a list item or a model
field), it names one of its request's media, an attachment or a tool result, and Kedi binds
that value:

```kedi
> import: media
> agent: pydantic

@satellite(region: str) -> Image:
  = `image("tiles/" + region + ".png")`

> approval: allow
> use: satellite
[tile: Image] << Fetch the satellite image of Ankara.
[photos: list[Image]] = `[image("a.png"), image("b.png")]`
>> Pick the sharpest of <<photos>> as [best: Image] and say why as [reason].
```

The model writes the name the request gives the media (`satellite_result_1`, `photos_2`) or
its placeholder (`<image satellite_result_1>`). Any other string is refused, made-up URLs and
data URIs included; the model reads the names it can use and answers again. Requests whose
output holds media, or that offer a tool taking media, and that attach media or offer tools,
get one instruction that says so. In a conversation the model can also name media of its
earlier requests. Pydantic AI, LangChain, the Claude Agent SDK and Codex resolve names; the
harnesses' tool bridges send text only, so there the model names attachments.

Tool arguments take names the same way: a model hands a tool an image of its request
(`@crop(photo: Image)`, called with `photo: satellite_result_1`), and a wrong name fails the
tool call with the names it can use. A `> task` capture typed with media names one of the
child's media, and the program gets the value. A `delegate_task` result goes to the parent
model and to workflows as JSON, so it names none.

**Outside prompts.** A media value is a native value: keep it with single backticks
(`` [copy: Image] = `cat_image` ``, ``<caption(`cat_image`)>``). `> show: `cat_image`` and
Python `str()` display a byte-free label such as `<image cat.png · image/png · 48 KB>`.
``<save(`cat_image`, out/cat.png)>`` (or `photo.save("out/cat.png")` in Python) writes the
value's bytes and returns the path, under the same rules as loading: relative to the working
directory, inside it with `KEDI_WORKSPACE_POLICY=strict`, never a `.env` file. Parent
directories are created and an existing file is replaced. A value held as a URL or an uploaded
file has no bytes and cannot be saved. In Kedi Notebook (host mode), ``> show: `cat_image` ``
displays the image, or an audio player for audio, instead of the label.

```kedi
> import: media

@caption(photo: Image) -> str:
  [text] << Describe <<photo>> in one sentence.
  = <text>

[invoice: Image] = `image(args.invoice)`
= <caption(`invoice`)>
```

**History.** With `> history: enabled`, an attachment that the replayed history already
holds under the same ID and content is not sent again; the prompt text still writes the ID.
Names are unique across the conversation's requests: a binding rebound to new content gets a
new ID (`photo_2`), the same content keeps its first ID, and a tool's second image is
`snap_result_2`, so an ID never means two media. With the parallel engine, which of two
requests composed at once gets the `_2` suffix can differ between runs; names stay unique. A
conversation restored from a checkpoint keeps its names but not their media: new media get new
names, and an earlier name can no longer be named. To resolve names, a conversation keeps every
media it named in memory for its lifetime, including media that history archiving or
compaction has dropped from the history. With a history processor, native
compaction or history archiving, Kedi cannot tell what the model still sees and attaches
references on every turn. History archiving stores each image, audio, video or PDF of the
archived turns once as an artifact of its own; the archived transcript names it by reference
(`kedi-artifact:<ref>`), the checkpoint lists it, and `read_artifact` returns it as media, which
Pydantic AI and LangChain send natively. Media in the turns that are kept stay in place.

**Python.** `kedi.media` provides the same types: `Image.from_path(path)`,
`Image.from_url(url)`, `Image.from_bytes(data, "image/png")`,
`Document.from_path(path, encoding="cp1254")` (re-encoded to UTF-8) and
`Media.from_path(path)`, which picks the kind from the media type. References also accept
Pydantic AI `BinaryContent`, `ImageUrl`, `AudioUrl`, `VideoUrl`, `DocumentUrl` and
`UploadedFile` objects and PIL images. Hooks see the attachments read-only in
`UserPromptSubmitRequest.media` (name, kind, media type, size and SHA-256); an `edit`
decision replaces only the prompt text.

### Outputs (L-values)

Outputs are placeholders filled by the LLM using `[...]`:

```kedi
# Simple output
>> The capital of France is [capital].

# Typed output
>> Top cities: [cities: list[str]]

# Typed output with inline Python type annotation
>> Top cities: [cities: `list[str]`]

# Typed output with field description metadata
>> Capital of Turkey is [capital: Annotated[str, "Canonical city name"]].

# Multiple outputs on one line
>> [first_name] [last_name] lives in [city: str]
```

Output names must be valid identifiers: `^[A-Za-z_][A-Za-z0-9_]*$`. The model sees each
output under its Kedi name, including names Pydantic reserves for itself such as `_draft`,
`model_config` or `copy`.

Backtick-wrapped type expressions in outputs are evaluated at runtime, giving you access to dynamic types from the prelude or computed values.

`Annotated[type, "description"]` has Kedi-specific meaning: it keeps `type` as the
runtime type and attaches the string as schema/LLM field description metadata without
using inline Python. The description must be a single-line string literal inside the
`Annotated[...]` arguments; standalone string literals are not valid type annotations.
Adapters that expose JSON schema, such as Pydantic AI and LangChain, pass this metadata
as the field description. Descriptions inside `list`, `dict`, union, and optional
annotations describe the corresponding item, value, or union branch:

```kedi
>> The contributors are [contributors: list[Annotated[str, "Full name of each contributor"]]].
```

`Annotated[type]` still resolves as `type`, but the LSP warns because no
description metadata was provided. The description must be the first metadata
argument you write; validation metadata in backticks, such as
`` `Constraints(...)` ``, and metadata inherited from a type alias such as
`Probability` may precede it. A description written after any other metadata is
dropped, and other string metadata is ignored. Computed Python annotations retain
non-string Pydantic validation metadata and Jev criteria.

The LSP warns about what Kedi cannot use: a description that is not first, a
second string, and metadata that is neither a string nor a backtick expression,
such as a bare type or a number. It never warns about a backtick expression in a
metadata position, with or without a description beside it, and never evaluates
one.

```kedi
>> Extract the customer as [name: Annotated[str, "Full customer name"]].
```

Use backticks only when the type itself must come from runtime Python state:

```kedi
>> Extract [value: `output_type`].
```

### Variable Initialization and Assignment

Use `=` to initialize a variable in the current lexical scope:

````kedi
# Simple initialization
[prev] = <current>

# Typed initialization
[count: int] = `5`

# Typed initialization with inline Python type annotation
[count: `int`] = `5`

# String initialization from an expression
[message] = Hello <name>

# Initialization from a Python block
[total: int] = ```
return sum([1, 2, 3])
```
````

`=` declares a value in the current lexical scope. If a containing scope
already owns the same name, the new declaration shadows it; it does not update
the outer binding. Branch and loop-iteration declarations disappear when their
scope finishes.

Use `:=` to assign a new value to the nearest visible Kedi binding:

```kedi
[count: int] = `0`

> if: `True`:
  [count] := `count + 1`

= `count`
```

`:=` does not declare names and does not accept a new type annotation. The
target must already exist, and the value is validated against the target's
original type contract. A fenced Python result is also supported:

````kedi
[total: int] = `0`
[total] := ```
return sum([1, 2, 3])
```
````

#### Inline Python Type Annotations

You can use backtick-wrapped Python expressions in type annotations:

```kedi
# Basic types
[x: `int`] = `42`
[y: `str`] = `"hello"`
[z: `float`] = `3.14`

# Complex types
[numbers: `list[int]`] = `[1, 2, 3, 4, 5]`
[words: `list[str]`] = `["apple", "banana", "cherry"]`

# Custom types from DSL definitions
~Person(name, age: int)
[person: `Person`] = `Person(name="Alice", age=30)`

# Mix regular and backtick annotations interchangeably
[x: int] = `10`
[y: `int`] = `20`
= <`str(x + y)`>  # Works the same
```

Backtick type annotations are evaluated at runtime with full access to prelude, globals, and local scope. They work identically to regular type annotations.

## Native Control Flow

Kedi provides deterministic and model-classified conditionals, conditional
loops, and sequential iterable loops. A trailing `:` after an inline Python
header selects deterministic evaluation. A condition without that trailing
colon is a Kedi template claim evaluated by the active agent adapter.

Control blocks scope value bindings, not definitions. A procedure or Kedi type
declared inside `> if:`, `> loop:`, `> map:`, or another control block belongs to
the enclosing procedure invocation or, at top level, to the program, so it stays
visible after the block. Top-level types are registered before the program
runs, so their field types cannot name top-level variables; declare such a type
inside a procedure, where field types resolve local aliases.

### Conditional branches

```kedi
[score: int] = `72`
[result] = pending

> if: `score >= 60`:
  [result] := passed
> else:
  [result] := failed

= <result>
```

The condition is evaluated exactly once and must return an exact Python
`bool`. Kedi does not apply truthiness to integers, strings, containers, or
other objects. The closing `:` after the embedded Python expression is required.
Only the selected body executes. Each selected branch receives a child value
scope: Kedi initializations remain branch-local, while embedded Python may
update a binding that already exists in a containing scope. Python-only names
never become Kedi bindings. `> else:` is optional. There is no
`elif`; use a nested `> if:` when another condition is required.

Directives selected inside a branch apply only within that branch.
Conditional configuration inside profiles and capabilities is the exception
described below: its selected members contribute to the enclosing bundle.
The first evaluated `=` in a selected body ends the enclosing procedure or
regular program. Other branches remain valid return sites; later statements
on the selected path do not execute.

### Conditional Profile and Capability Members

Profiles and capabilities may group configuration under deterministic guards:

```kedi
[prefer_quality: bool] = `True`

> profile: reviewer:
  > adapter: pydantic
  > if: `prefer_quality`:
    > model: openai/gpt-6.1-sol
    > effort: high
  > else:
    > model: openai/gpt-6-luna
    > effort: medium

> use: reviewer
```

The guard is evaluated exactly once per application, using the same environment
as computed profile members, and must produce an exact Python `bool`. Only the
selected branch's expressions and uses are evaluated. Its members merge into
the enclosing bundle in source order; they do not create the transient directive
scope of an executable branch. A missing `else` contributes nothing when false.
Nested deterministic guards are supported; template-claim guards, executable
statements, and `elif` are not configuration members.

Both branches are parsed and checked against the enclosing bundle's rules.
In particular, capabilities still cannot set `model`, `fallback`, `effort`,
`settings`, or other caller-owned configuration, even in an unselected branch. Their selected
instructions remain additive and their approval/hooks remain tool-owned.
An active path may not select both `agent` and `adapter`, or declare multiple
`output` or `workflow` members in one profile. Mutually exclusive branches may
declare different selections. Dynamic-workflow child requirements are checked
after the chosen members have merged.

Applying a profile before a procedure definition captures the selected
configuration at that definition site. Editor analysis and `kedi explain`
never execute guards to guess a selected branch.

### Template conditions

```kedi
[city] = Ankara
[minimum_population: int] = `5_000_000`
[result] = unknown

> if: <city> has more than <`minimum_population`> residents
  [result] := major city
> else:
  [result] := smaller city

= <result>
```

A template condition has no trailing `:` after its claim. Plain text,
`<name>` substitutions, procedure calls, and Python substitutions such as
``<`minimum_population`>`` are rendered with the same native Kedi semantics
used by other templates. Bare backtick expressions are rejected during
parsing; angle brackets make their place in the rendered claim explicit.
Output fields such as `[answer]` are invalid because a condition does not
produce a user-visible binding.

Kedi evaluates the rendered claim using the current agent profile. It
prioritizes the current context and relevant available tools. If neither
establishes the answer, the evaluator may use reliable knowledge it already
possesses. A relevant authoritative tool is used before answering a
time-sensitive, private, or otherwise unestablished claim; stable facts do not
require a redundant lookup. A contradicted or unknown claim is treated as
`false`; missing context alone does not make a claim false. The evaluation does
not create a Kedi binding.

The trailing colon is the unambiguous boundary between both forms:

```kedi
> if: `is_ready`:
  # Deterministic: evaluate is_ready as an exact Python bool.
  [mode] = deterministic

> if: <`is_ready`>
  # Model-classified: render the Python value into the claim.
  [mode] = classified
```

### Conditional loops

```kedi
[remaining: int] = `3`

> loop: `remaining > 0`:
  `remaining -= 1`

= `remaining`
```

The deterministic condition is re-evaluated before every iteration and must
return an exact `bool`. A false first result runs zero iterations. Every body
execution receives a fresh child value scope. State needed by the next
condition must update an existing outer binding through Python write-back or
`:=`; a body-local Kedi initialization is discarded after that iteration.

Template claims use the same no-trailing-colon form and are re-rendered and
classified before every iteration:

```kedi
> loop: <work> remains unfinished
  >> Continue the unfinished work.
```

Conditional loops allow 10,000 body iterations by default. If the condition is
still true after exactly that many completed iterations, Kedi raises
`LoopIterationLimitError` before starting another body. Each nested or dynamic
loop owns an independent counter. Python callers can set the positive
`loop_iteration_limit` through `compile_program()`, `configure()`, `context()`,
or `interactive()`.

### Sequential loops

```kedi
[items: list[int]] = `[1, 2, 3, 4, 5]`
[total: int] = `0`

> loop [n]: `items`:
  `total += n`

= `total`
```

The header expression is evaluated exactly once and must return an `Iterable`.
Iterations run sequentially in source order. Kedi does not materialize the
iterable or introduce implicit parallelism, so lists, tuples, dictionaries,
strings, generators, ranges, and custom iterables preserve their native
iteration behavior. If the iterator exposes `close()`, Kedi calls it when
traversal finishes or exits early because the loop body failed.

A header that names a stream (``> loop [piece]: `answer`: ``) runs once per
chunk, as each one arrives (see [Streams](#streams)).

The binder receives each yielded value without coercion. Every iteration owns
a fresh child scope containing its binder and body-local Kedi declarations.
That scope is discarded after the iteration unless an attached map stage still
needs it. Outer values change only through `:=` or owner-aware Python
write-back; mutating an outer object, such as appending to a list, naturally
updates that object.

### Map continuations

An iterable loop may be followed immediately by one sibling `> map:` clause:

```kedi
[selected: list[str]] = `[]`

> loop [candidate]: `candidates`:
  >> Determine whether <candidate> qualifies as [qualified: bool] and extract [email].
> map:
  > if: `qualified`:
    `selected.append(email)`

= `selected`
```

`map` is a continuation stage, not Python's collection-producing `map()`.
Kedi first traverses the iterable and starts every loop-body job. It then
schedules one map continuation for each retained iteration scope. A
continuation sees that iteration's binder, declarations, template outputs, and
the containing scopes; values from different iterations cannot overwrite one
another.

The stage uses the configured execution engine. In sequential mode,
continuations complete in source order. With a parallel engine, independent
records may finish out of order, and each continuation waits for the promises
owned by its own record. Kedi joins the full map stage before continuing after
the loop and drains all scheduled continuations before surfacing the first
failure.

Parallel map continuations may overlap. Source-order side effects and atomic
read-modify-write operations are not implied: shared aggregates must use
operations or synchronization appropriate for the active execution engine.

If a map body defines a procedure or Kedi type, including inside a nested
branch, loop, or active form, its continuations execute in source order even
with a parallel engine. Those declarations update the enclosing invocation's
shared definition scope. Define reusable procedures and types before the map
to keep its continuations parallel. An iteration failure still drains the
remaining continuations before it is raised.

V1 permits one map clause, attached only to an immediately preceding
binder-based iterable loop. It has no binder and creates no implicit result
collection. An orphan map, a map after a conditional loop, or a second chained
map is a parse error.

## Procedures

### Basic Procedures

Define reusable code blocks with `@name():`:

```kedi
@greet(name):
  = Welcome, <name>!

# Call the procedure
> show: <greet(Alice)>
```

### Typed Parameters and Returns

```kedi
@add(x: int, y: int) -> int:
  = `x + y`

@process(items: list[str]) -> str:
  > show: Total items: <`len(items)`>
  = Processed <`len(items)`> items

# Inline Python type annotations work too
@double(x: `int`) -> `int`:
  = `x * 2`

@sum_list(nums: `list[int]`) -> `int`:
  = `sum(nums)`

# Mixed usage
@combined(x: int, y: `int`) -> `int`:
  = `x + y`
```

Supported types: `str`, `int`, `float`, `bool`, `list[T]`, plus any custom types defined in your program.

### Default Parameters

Procedure parameters can have single-line inline Python defaults:

```kedi
@format_count(count: int, label = `"items"`) -> str:
  = `f"{count} {label}"`

= <format_count(`3`)>
```

Required positional parameters must come before defaulted parameters, matching Python function semantics. Untyped parameters are `str` parameters, including when they have a default; a non-`str` default raises when the procedure uses it. Annotate the parameter when its default is another native type.

Procedure names and parameter names cannot be Python keywords, because procedures
are also exposed as Python callables. Unsupported names are rejected while parsing,
with a diagnostic at the declaration. Underscore-prefixed parameter names remain legal.

You can use either regular or backtick-wrapped type annotations for parameters and return types. They work interchangeably and provide the same type safety guarantees.

### Procedure Arguments

Arguments can be passed as:
1. **Native values** using single backticks: `` `expr` ``
2. **Rendered strings** using any other format, including a sole `<g()>` or ``<`expr`>``,
   which render text like every other substitution

```kedi
@show(n: int, label: str):
  = <label>: <`str(n)`>

# Native int, rendered string
> show: <show(`5`, Count)>

# Both rendered as strings (ERROR if expecting int)
# > show: <show(5, Count)>

# Native list
@process(items: list[int]):
  = Sum: <`sum(items)`>

> show: <process(`[1, 2, 3]`)>
```

Use `\,` to escape commas within arguments:
```kedi
> show: <format(alpha\, beta\, gamma)>  # Single arg: "alpha, beta, gamma"
```

## Python Integration

### Inline Python Expressions

Use backticks within substitutions for single-line Python:

```kedi
# In template blocks
>> Result: <`math.sqrt(16)`>
Array: <`[i*2 for i in range(5)]`>

# Variable access in a return (not an LLM template)
[x] = 10
= Double: <`x * 2`>
```

### Multiline Python Blocks

**CRITICAL INDENTATION RULE**: In multiline Python blocks, both the triple backtick fences AND the Python code inside them must be indented to match the surrounding Kedi context. The fences must be alone on their lines.

**Correct** - fences and code align with procedure body:
````kedi
@foo():
  [x] = 5
  ```
  import math
  result = math.pi * x
  print(result)
  ```
  = done
````

**Incorrect** - fences not indented with procedure:
````kedi
@foo():
  [x] = 5
```
import math
result = math.pi * x  # WRONG: fences not indented
```
  = done
````

**Incorrect** - code not matching fence indentation:
````kedi
@foo():
  ```
    print("wrong")  # WRONG: over-indented relative to fence
  ```
````

Rules:
- Opening/closing fences must be alone on their lines (no inline `` ```python code``` ``)
- Code must match the surrounding Kedi indentation level
- Variables in scope are injected, and assignments to those **existing** Kedi variables reflect back to their nearest lexical owner after all changed values pass their Kedi type contracts. New names created inside the block stay local to the block and do **not** leak into Kedi scope — assign to an existing Kedi variable (or use a value-returning block) to surface a result.
- The code is dedented relative to its indentation level before execution

#### Kedi variables are Python *globals*

Inside a Python block, Kedi variables are exposed as **module globals**, not locals. This is invisible most of the time — a bare `x` reads the Kedi variable `x` exactly as you'd expect — but it matters in two specific cases:

- **Reflection.** Read names dynamically with the bare name or `globals()["x"]`, **not** `locals()`. A Kedi variable is not a local of the block, so `locals().get("x")` will not find it.
- **Nested functions and comprehensions.** A `def`/`lambda` nested inside a block that needs to *rebind* a Kedi variable must declare `global x`, **not** `nonlocal x` — there is no enclosing function scope to close over.

````kedi
@counter():
  [n: int] = `0`
  ```
  def bump():
      global n        # ✅ rebinds the Kedi variable; `nonlocal n` would be a SyntaxError
      n = n + 1
  bump()
  bump()
  ```
  = <`str(n)`>        # "2"
````

### Value-Returning Python Blocks

````kedi
# Assignment with return (note aligned indentation)
@compute():
  [area: float] = ```
  import math
  return math.pi * 5 ** 2
  ```
  = <area>

# Direct return
@total():
  = ```
  values = [1, 2, 3]
  return sum(values) * 2
  ```
````

### Side-Effect Python Lines

Single backtick lines execute for side effects only:

```kedi
@process():
  [x] = start
  `x = x + "-modified"`
  `print(f"Debug: {x}")`
  = <x>
```

### Prelude Block

If the first content is a Python block, it becomes the prelude:

````kedi
```
import numpy as np
import matplotlib.pyplot as plt

def helper(x):
    return x * 2
```

# Now numpy, plt, and helper are available everywhere
[data] = `np.array([1, 2, 3])`
````

Prelude functions run when they are called and see the Kedi variables of the
Python that calls them: `def doubled(): return scale * 2` reads the current
`scale`, including a procedure's own variables when called from inside it. A
`global scale` write in such a function is written back to the variable under
its type contract when the calling Python finishes. A name the prelude defines
itself wins over a Kedi variable of the same name inside prelude functions.

### Source-Relative Files

File-backed programs expose their absolute source path as `__file__` in Python
preludes, inline expressions, and procedure bodies. Each imported module gets
its own source path, not its caller's. For a sibling resource:

````kedi
```
from pathlib import Path
```

[notes] = ```
path = Path(__file__)
path = path.with_name("notes.md")
return path.read_text(encoding="utf-8")
```
````

Kedi does not change the process working directory. A plain `Path("notes.md")`
still follows Python's CWD-relative behavior. Unnamed programs and synthetic
sources such as notebook cells do not receive an inferred `__file__` binding.

## Returns

The first evaluated `=` returns a value and ends the current procedure or
regular program invocation. Statements after a definitely terminal path are
rejected before execution. Different reachable branches may each return.
Already started work is drained under the normal failure/cleanup contract.

These are separate examples of return forms:

```kedi
@get_value():
  [result] = computed
  = <result>

# Direct return
= The answer is <value>
```

```kedi
# Python return
= `compute_result()`
```

```kedi
# Multiline return with backslash continuation
= Start \
  middle \
  end
```

Unescaped source whitespace is trimmed at expression boundaries; internal spaces,
including gaps between adjacent substitutions, are preserved. Whitespace supplied by
substituted values or explicit `\s`, `\t`, and `\n` escapes is not stripped. A
continuation collapses the source whitespace around its backslash to one space and keeps
escaped whitespace next to it: `= a\s \` followed by `1` returns `a  1`. The same
rules apply to rendered call arguments, typed string returns, and model prompts.

### Display Without Returning

`> show:` displays text or a value once and continues execution:

```kedi
[city] = Ankara
> show: The selected city is <city>.
> show: `len(city)`
```

Show is an executable statement, not an inherited setting. Bare text is
literal; substitutions and inline Python use their normal semantics. A sole
backtick naming a stream (``> show: `answer` ``) prints its chunks as they
arrive instead (see [Streams](#streams)). New
output captures are rejected. Show does not implicitly call a model, although
reading an existing pending capture resolves its computation. Output is not
automatically added to model history. Python `print` remains available.

Notebook/IDLE root returns are rejected before fragment execution, including
returns inside root branches and loops. Use show instead. Procedures defined
or called there keep normal typed returns. IDLE also accepts `:show` as an
alias, recorded as native `> show:`. Old user files are not silently rewritten;
migrate only intended displays, retaining genuine procedure/program returns.

## Custom Types

Define Pydantic-compatible models with `~TypeName`:

````kedi
~Person(name, age: int, email)

@create_person() -> Person:
  = `Person(name="Alice", age=30, email="alice@example.com")`

# Use in outputs
[employee: Person] = ```
return Person(name="Bob", age=25, email="bob@example.com")
```

# Use inline Python type annotations with custom types
~Team(name, scores: `list[int]`, members: `dict[str, int]`)

[team: `Team`] = `Team(name="Eagles", scores=[10, 20, 30], members={"Alice": 10, "Bob": 20})`
````

Fields without type annotations default to `str`. You can use backtick-wrapped type expressions in field definitions, parameters, returns, and variable initializations. The expressions are evaluated at runtime with access to prelude, globals, and local scope.

Type names cannot be Python keywords. Field names cannot be Python keywords,
start with an underscore, or name a Pydantic `BaseModel` member that starts with
`model_` (such as `model_dump` or `model_config`): Pydantic treats underscore-prefixed
names as private attributes rather than model fields, and the `model_` members are the
model API. Kedi rejects these declarations during parsing instead of silently dropping
fields. Fields named `self`, `instance` or `model_name` are supported.

Kedi's built-in type namespace includes common Python and typing types such as `str`,
`int`, `list`, `dict`, `Union`, `Optional`, `Literal`, `Annotated`, plus
serializable runtime types such as `datetime`, `date`, `time`, `timedelta`,
`Regex`, `Email`, `HttpUrl`, and `FileUrl`. These names resolve to Python or
Pydantic types, so generated JSON schemas keep their native formats: `date`,
`time`, `regex`, `email`, or `uri` where applicable. Adapter schema support is
validated before a model call. Codex accepts `date`, `date-time`, `duration`,
`email`, and `time`, but rejects `Regex`, `HttpUrl`, and `FileUrl`; the LSP marks
those output annotations as errors in a Codex scope and runtime raises before
contacting Codex. When plain text with semantic guidance is enough, use a type
such as `Annotated[str, "Exact URL pointing to the file"]` instead. Its
description is included in the generated provider schema while its wire type
remains `string`. Claude currently accepts all of the formats listed above.

Type names in annotations always mean types. A value named like a type, such as
`[str] = hello`, a parameter named `list` or a local `[int] = x`, does not change what
`str`, `list` or `int` mean in an annotation; only a value that is itself a type
(``[T: Any] = `int` ``) can stand in for one. In Python code the binding is what the
name means, as for procedures: after `[Point] = x\=1`, `` `Point` `` is that text, never
parsed into a `Point` model. Type arguments can be names, strings,
numbers or `...`: `Literal[1, -2.5]`, `Annotated[int, 3]`, `Callable[..., int]`.
A backtick type is Python and sees bindings as written. When it does not evaluate to
a type, the error names the expression rather than reporting a mismatched value, and
only a value that fails validation is reported as not matching its type.

Native Kedi annotations reject `tuple`, `Tuple`, `Sequence`, `Mapping`,
`Iterable`, `object`, `bytearray`, `slice`, and `range`. These names remain
ordinary Python values inside Python expressions and blocks; the restriction
applies only when they are used as Kedi type contracts. Prefer `list`, `dict`,
or a named custom type for model-facing schemas.

Type fields can also have single-line inline Python defaults:

```kedi
~Person(name: str, salary: int = `0`, tags: list[str] = `[]`)

= <`Person("Ada").model_dump_json()`>
```

`Annotated[type, "description"]` works on custom type fields too. The generated
Pydantic model keeps `type` as the runtime annotation and exposes the string as
the field description in JSON schema:

```kedi
~Person(name: Annotated[str, "Full display name"], age: int)
```

Defaulted type fields must be annotated. Required fields must come before defaulted fields. Generated Kedi types are Pydantic `BaseModel` subclasses, so keyword construction and model APIs such as `model_dump_json()` remain available; Kedi also supports positional construction in field order.

### Validation Constraints

`from kedi import Constraints` provides validation metadata for Python `Annotated`
types, Pydantic models, and Kedi's computed type expressions. It delegates to
Pydantic's `Field` without exposing model-field configuration such as defaults,
aliases, or serialization options. It does not require `kedi-typesafe`.

```python
from typing import Annotated
from pydantic import BaseModel
from kedi import Constraints

class Review(BaseModel):
    score: Annotated[
        float,
        Constraints(ge=0, le=2),
    ]
    title: Annotated[
        str,
        Constraints(min_length=1, max_length=100),
    ]
```

In Kedi, import `Constraints` in the Python prelude. Its call goes inside a
backtick expression in the metadata position of native `Annotated`:

````kedi
```
from kedi import Constraints
```

~Review(
  score: Annotated[
    float,
    "Evaluation score",
    `Constraints(ge=0, le=2)`
  ]
)
[review: Review] = `Review(score=1.5)`
> show: `review.score`
````

`Constraints` is not implicitly imported. Bare `Constraints(...)` calls are not
native type syntax. The backtick expression in an `Annotated` metadata position
produces a metadata value, not a type; this also supports imported Jev criteria.
Nested annotations retain the same behavior. In an actual type position, a
backtick expression must still produce a type.

Alternatively, define the entire annotation in Python and reference that alias:

````kedi
```
from typing import Annotated
from kedi import Constraints

Score = Annotated[
    float,
    "Evaluation score",
    Constraints(ge=0, le=2),
]
```
~Review(
  score: `Score`
)
[review: Review] = `Review(score=1.5)`
= `review.score`
````

Supported keyword-only options:

- `ge`, `le`: inclusive bounds; `gt`, `lt`: exclusive bounds.
- `multiple_of`: numeric multiple constraint.
- `min_length`, `max_length`: string or collection length bounds.
- `pattern`: string regex or compiled string pattern, using Pydantic's matching
  semantics (use anchors when the entire value must match).
- `strict`: enable or disable Pydantic coercion for the annotated type.
- `allow_inf_nan`: allow or reject infinite and NaN numeric values.
- `max_digits`, `decimal_places`: decimal precision constraints.

Omitted options leave the underlying type's behavior unchanged. Constraints must
be compatible with that type. They validate values and contribute applicable JSON
schema constraints; they do not guarantee that a model will generate a valid
value. Python `Annotated` string descriptions are interpreted by Kedi; plain
Pydantic models still use Pydantic's own description metadata when needed.

## Advanced Features

### Multiline Templates and Returns

**Templates** use `>>` blocks — not trailing backslashes. Continuation rows at the
same indent are newline-joined into one LLM run:

```kedi
>> What's the [capital] of Turkey?
This same prompt can ask for [population: int] too.
```

To use an output from the first prompt, start a new block:

```kedi
>> What's the [capital] of Turkey?
>> What's the [population: int] of <capital>?
```

**Returns** may still use backslash continuation to stitch a single return value
across physical lines:

````kedi
= This is a \
  long return that \
  continues across lines
````

Use `\\` for a literal backslash.

### Lexical Closures

Nested procedures capture outer scope:

```kedi
@outer(x):
  [y] = <x>-suffix
  
  @inner():
    = Captured: <y>
  
  = <inner()>
```

A procedure or `~Type` defined inside `> if:` or `> loop:` belongs to
the enclosing procedure, not to that block: it stays callable after the block and
is removed when the procedure returns. At top level the enclosing scope is the
program, so such definitions stay defined for the rest of the run. Define
reusable procedures and types before starting concurrent `> map:` work.

Top-level `~Type` definitions are registered before the program runs, so a type
can be used above its definition. Its field types therefore cannot refer to
top-level variables; declare the type inside a procedure to build it from local
values.

### Escaping Special Characters

Use a backslash to escape special characters anywhere they would otherwise be interpreted by the DSL.
In template text only `<`, `>`, `[`, `]` and the backtick are syntax, `\` escapes and `#` starts a
comment; every other character is plain text. `=`, `~` and `@` are plain inside text; at the start
of a line they start a return, a type or a procedure. `\=`, `\~` and `\@` stay accepted but are no
longer needed, and `~~` is two tildes.

Arrows and comparisons are plain text too: `->`, `=>`, `<-`, `<->`, `<=`, `<=>` and `>=`, as in
`>> Plan: fetch -> parse when <count> >= 3`. A substitution starts with `<` and a name, `<` or a
backtick, so `<-` and `<=` never start one, and the `>` of `<name>` still closes it:
`<x>->[y]` is a substitution, an arrow and an output. A `<` or `>` outside these sequences is
still a delimiter, so `<-name>` and `->>` are errors (the `>` closes nothing). As with `=`, a
`=>` at the start of a line's text starts a return, so a continuation line that begins with
`=>` is an error (write `\=\>`) while one that begins with `->` is text. `-\>` and `=\>` stay
valid.

Escapable characters:
- `\<` → `<`
- `\>` → `>`
- `\[` → `[`
- `\]` → `]`
- `\=` → `=` (accepted, not needed)
- `\@` → `@`
- `\,` → `,`
- `\\` → `\`
- `\#` → `#`
- `\~` → `~` (accepted, not needed)
- `` \` `` → `` ` ``
- `\(` → `(`
- `\)` → `)`
- `\t` → tab character
- `\n` → newline character
- `\s` → space character

Notes:
- Inside `<...>` substitutions and `[...]` outputs, use the same `\` escapes for literal delimiters.
- A lone `\` before a non-escapable character is an error.
- A delimiter without its partner is an error, in every statement that takes template text: an
  opened `<`, `[` or backtick that is never closed, or a `>` or `]` that closes nothing. The
  error names the character and its column and gives the escape, for example
  `'<' at column 14 is never closed; write '\<' for a literal '<'`. Such text is almost always a
  typo for `<field>` or `[output]`, so it is never sent to the model as written.
- A `<` or `[` with a partner but whose content is not a substitution or an output capture is an
  error too, as in `[0-9]+`, `a < b and a > c` or `</tag>`. The error names the outermost such
  delimiter and its escape: `'[' at column 9 starts an output capture, such as [name] or
  [name: Type], and what follows is not one; write '\[' for a literal '['`.
- `> auto:` spec lines are template text and follow the same rules (see AI-Generated Procedures).
- **Whitespace preservation**: Regular whitespace (spaces) at the beginning and end of template strings are trimmed, but escaped whitespace characters (`\t`, `\n`, and `\s`) are preserved even at the boundaries. For example, `= \tTab at start\n` will preserve the leading tab and trailing newline.

## Concurrency and Non-Blocking Templates

By default Kedi runs independent template calls **concurrently**, on a bounded shared pool of eight workers. Dependent calls wait for their inputs. No environment variable or special syntax is required.

### Configuring concurrency

Override the default when needed:

- `KEDI_PARALLEL` unset or empty keeps concurrency enabled; `1/true/yes/on` also enable it. `0/false/no/off` select sequential execution, and a positive integer sets the worker count. Invalid values are rejected.
- `kedi.parallel(max_workers=N)` or `kedi.configure(max_workers=N)` adjusts the Python API worker bound. `kedi.configure(parallel=False)` or `kedi.context(parallel=False)` explicitly selects sequential execution and takes precedence over the environment.

When parallel mode is on, independent template calls run concurrently and dependency chains pipeline automatically: in `A → B` and `C → D`, both chains run at once and each `B`/`D` starts the instant its input is ready. There is no new operator — the interpreter discovers the dataflow from how outputs feed into later inputs.

Calls sharing a conversation scope, including an interactive session, retain
their ordered turns. Default concurrency does not bypass conversation ordering.

### How it works (and what you can observe)

Each template output becomes an opaque **promise** until its value is actually needed. The interpreter threads promises through the environment and resolves them lazily — when a Python block reads the value, or at end-of-run. You normally never see a promise.

- **Promises are loud, never silent.** If an unresolved promise ever reaches a value context unexpectedly (it is stringified, indexed, compared, …), it raises `KediPromiseLeak` rather than producing a wrong result. This indicates an interpreter bug, not user error.
- **Advanced: passing promises around.** Reading a Kedi variable by **bare name** (or `globals()["x"]`) inside a Python block resolves the promise to its concrete value. The non-resolving dict APIs — `globals().get("x")`, `.items()`, `.values()`, `dict(globals())` — intentionally return the **raw promise** so you can forward a still-pending value without forcing it. To collapse a raw promise to its value yourself, call `kedi.force(x)` (a no-op on non-promises). This laziness is deliberate; resolving on every dict access would defeat pipelining.

### Things to know

- **Dependencies and input snapshots are preserved.** The value-environment is snapshotted by value when a template is scheduled, so a later write on the main thread cannot change that job's inputs. Stochastic model outputs can differ between runs; independent calls and map side effects are not guaranteed to finish in source order. Use sequential execution when external effects require source ordering.
- **Failures are never swallowed.** When nothing fails, even unconsumed templates run. Once a failure is seen (a job failed, or the body raised), the invocation's jobs that have not started are cancelled and new ones do not start; running jobs finish before the error propagates. The first error is raised; additional concurrent failures are logged.
- **An error that the program's Python catches is dealt with.** A failed request raises where Python reads its answer, or calls the procedure that made it. Code that catches the error there goes on, and the run does not raise it again at its end. With sequential execution a request raises at its own line, so only the caller of a procedure can catch it.
- **Adapters must be thread-safe.** In parallel mode an adapter's `produce_sync` is called concurrently across worker threads. A custom adapter must be safe under concurrent calls (or serialize internally). The built-in adapters already are.
- **One shared event loop.** Synchronous Kedi work that overlaps in time — operations (`run_main`, a procedure called from Python, a test or eval run, an interactive fragment) on any thread, direct `adapter.invoke_sync()`/`produce_sync()` calls, and Codex App Server tools — shares one event loop that Kedi starts on first use and closes once nothing uses it; an operation holds it from its first request to its end, and nested and imported procedure calls and native subagents reuse it. Provider clients support one running loop at a time, so concurrent calls, retries, tool loops and delegations share them safely within and across runs. A coroutine that blocks the loop stalls all concurrent Kedi work; synchronous Kedi code called from a coroutine on the loop (an async tool) runs its work on a separate loop instead of deadlocking. An async host that enters `use_async_owner_loop()` keeps its own loop. Not covered (separate loops; do not share one provider client across them concurrently): synchronous Kedi code called from a coroutine on a loop Kedi uses, and Kedi work outside an async host's `use_async_owner_loop()` scope while the host's loop runs Kedi work.
- **Async hosts keep their executor.** Async queries and bindings run their synchronous bodies in Kedi's own worker pool, so the host loop's default executor stays free for providers that offload sync calls to it. Each host loop gets its own pool. In a forked child, compile programs again: a program compiled before the fork keeps its parent's engine.
- **Counts are positive integers.** `max_workers` and `loop_iteration_limit` accept an `int` or an `IntEnum`; zero, negative, fractional and boolean values are rejected.
- **`max_workers` is process-global per size.** The thread pool is shared across runs and cached by worker count; the first `parallel(max_workers=N)` for a given `N` creates that pool and subsequent requests for the same `N` reuse it.
- **Adaptive job manager (opt-in, advanced).** `JobManagerEngine` layers AIMD concurrency, transient-error retry with backoff + jitter, and a circuit breaker on top of the thread engine for real rate-limited backends. It is not wired through the public `parallel()` surface yet — construct it explicitly via `compile_program(engine=...)` if you need it. Its circuit breaker counts failed attempts but is checked when a job is admitted: once open it refuses new jobs, running jobs keep their retries, and only a success closes it.

## Testing and Evaluation

### Test Blocks

````kedi
@get_cities(country: str) -> list[str]:
  >> Cities in <country> are [cities: list[str]].
  = `cities`

@test: get_cities:
  > case: singapore:
    `assert "Singapore" in get_cities("Singapore")`
  
  > case: multiple:
    ```
    cities = get_cities("Japan")
    assert "Tokyo" in cities
    assert "Osaka" in cities
    ```
````

### Evaluation Metrics

Define dataset-aware metrics with automatic iteration:

````kedi
@eval: prime_factors:
  > data: cases:
    = ```
    # Must return an iterable. Supported forms include:
    # - items: [x1, x2, ...]
    # - pairs/tuples: [((args_tuple), label), ...]
    # - mappings: {x: y, ...}  (coerced to .items())
    return {6:[2,3], 28:[2,2,7], 35:[5,7]}.items()
    ```

  > test_data: cases:
    = ```
    return {12:[2,2,3]}.items()
    ```

  > metric: correctness(cases):
    = ```
    # For each item in the dataset, the dataset name (`cases`) is bound.
    # Use it directly or unpack as needed.
    k, v = cases
    return prime_factors(k) == v  # bools map to 1.0/0.0
    ```
````

Rules:
- `> data: NAME:` defines the training dataset for the enclosing `@eval` suite and must return an iterable.
- `> test_data: NAME:` (optional) supplies rows preferred over same-named training rows by `--eval`. The command reports one selected score, not both. During optimization these rows are validation data used for candidate selection.
- `> metric: metric_name(NAME):` iterates automatically over the dataset named `NAME`, binding the dataset name as a variable for each item.
- Only one metric per `@eval` suite is allowed. Multiple metrics will raise a parse error.
- Per-example results can be: `bool` (mapped to 1.0/0.0), `float`, `(score, feedback)`, or a
  [judge](#judges)'s `JudgeResult` (its score, with its reason as feedback).
- Each row, like each `@test` case and each optimization row, runs on the compiled program but
  starts with an empty conversation history and artifact inventory: it never sees another
  row's prompts, answers or artifacts. Calls inside one row share history as in an ordinary
  run, and imported modules keep their own.

#### Dataset Item Format

Dataset items can follow two conventions:

1. **`(input, expected_dict)` tuples**: The input is bound to the dataset variable and the dictionary to `expected`. With `(input, None)`, the input is bound but `expected` is not injected. A tuple input paired with a non-list/dict/tuple scalar also splits. Other pairs, such as `("text", "label")`, remain raw rows in direct evaluation. Optimization splits every two-item tuple; expected dictionaries are portable across both paths.

2. **Raw items**: Single values or `dict.items()` key-value pairs are bound directly to the dataset variable name.

````kedi
@eval: solve_aime:
  > data: train:
    = ```
    return [
      ("What is 2+2?", {'answer': 4}),
      ("What is 3*5?", {'answer': 15}),
    ]
    ```

  > metric: accuracy(train):
    = ```
    # 'train' is bound to the input (first element of tuple)
    # 'expected' is bound to the expected output (second element)
    problem = train
    pred = solve_aime(problem)
    return 1.0 if int(pred) == expected['answer'] else 0.0
    ```
````

## Judges

A judge rates a subject with one typed model request. Define it at top level with
`> judge: name:` or `> judge: name(params):`:

```kedi
> import: decisions:
  Rubric

> judge: faithfulness(source: str):
    > adapter: pydantic
    > model: typesafe/jev-latest
    > question: How faithfully does the subject summarize <source>?
    > verdict: `Rubric(["Unfaithful", "Partly faithful", "Fully faithful"])`

> judge: supported(source: str):
    > adapter: pydantic
    > model: typesafe/jev-latest
    > question: Is every claim in the subject supported by <source>?
    > verdict: bool

[article] = Paris is the capital of France.
[summary] = Paris is in France.
[rating: JudgeResult] = `faithfulness(summary, source=article)`
[check: JudgeResult] = `supported(summary, source=article)`
> if: `check.passed`:
    = <`rating.verdict`>
```

A rubric measures how good the subject is; a `bool` decides whether it passes. Evals read a
rubric's score, and guards and `> if:` read a `bool`'s pass.

Members:

- `> question:` (required) — one line or an indented block of template text. `<name>`
  substitutions read the judge's parameters and the module's values. It is the question the
  verdict answers. For a `bool` verdict, phrase it so that yes is the passing answer: "Is the
  subject free of personal data?", not "Does the subject contain personal data?".
- `> verdict:` (required) — the scale:
  - `bool` — yes or no. The result passes when the answer is yes.
  - `Probability` (from `> import: decisions`) — a number from 0 to 1. It passes at its
    `> threshold:`.
  - `` `Rubric([...])` `` — ordered levels, written with the decisions `Rubric` API in
    backticks (`Annotated[float, Rubric([...])]` works too). A rubric has 2 to 10 levels and
    needs the optional `kedi-decisions` package. It has no pass or fail: it gives the nearest
    level and a score.
  - any other backtick type that is one of these: a type alias, or a `Rubric` built from a
    Python list (`` `Rubric(LEVELS)` ``).
- `> threshold:` — where a `Probability` passes: a number above 0, up to 1, or a backtick
  expression. Only a probability takes one: a `bool` passes when yes, and a rubric does not
  pass or fail.
- `> adapter:`, `> model:`, `> effort:`, `> settings:` — the judge's request configuration.
  No other member is allowed; a judge has no tools.

Write a rubric's levels from the worst to the best. The order is the scale: the first level is
score 0, the last is the top score, and every level in between sits at its place in the list.
A list written best first reverses every score, and nothing can tell it from a correct one. A
level is the whole text the model reads and the verdict gives back, so keep levels short
labels and put what each one means in the question, or keep long levels in a Python list:

````kedi
```
LEVELS = [
    "It contradicts the source or invents facts.",
    "Minor details are unsupported.",
    "Every claim is supported by the source.",
]
```
> import: decisions:
  Rubric

> judge: faithfulness(source: str):
    > question: How faithfully does the subject summarize <source>?
    > verdict: `Rubric(LEVELS)`
````

A judge is called like a procedure whose first argument is the subject:
`faithfulness(summary, source=article)`. Parameters bind positionally or by name, are
type-checked like a procedure's, and may have backtick defaults (`policy: str = `"GDPR"``).
A parameter cannot be named `subject`. The subject goes to the model by reference, like
`<<name>>`: an attachment named `subject`, so a judge can rate a long text, a JSON value or an
image.

The call returns a `JudgeResult` (a built-in type: `[check: JudgeResult] = ...`):

- `verdict` — the answer: `True`/`False`, the probability, or the nearest rubric level (a
  fractional rubric score rounds half up, so 1.4 is the second level and 1.5 the third).
- `score` — the verdict on 0-1: a bool is 0 or 1 (on a decision model, its probability), a
  probability is itself, a rubric score is divided by its top level (1.4 of 0-2 is 0.7).
- `passed` — for a `bool`, the answer; for a `Probability`, `verdict >= threshold`. Reading it
  on a rubric, or on a probability without a threshold, raises an error naming the judge.
- `reason` — one sentence on the verdict. Generative models give it; decision models (Jev,
  Laya, the Decisions endpoints) give no text, so it is `None` there.
- `confidence` — a decision model's confidence (for a `bool` verdict, its probability).
- `threshold` — the probability's threshold, or `None`.

`feedback` is the reason, or for a decision model the verdict and its confidence. An
`@eval` metric may return a `JudgeResult`; Kedi scores it with `score` and `feedback`, so a
rubric gives an optimizer a graded score and a reason to learn from.

The judge's request is one direct-mode request. It uses the judge's own `> adapter:` and
`> model:` over the profile where the judge is written; a judge written without a model uses
the invoking agent's, as a procedure does. Only adapters that make direct requests (Pydantic
AI, LangChain) can run it: a judge written under `> agent: claude` must name its own
`> adapter:` and `> model:`. The request runs isolated, as `llm_approval`'s does: no tools,
hooks, guards, history or artifacts. It is an ordinary managed request, so `> budget:` counts
it, request observers and telemetry see it, and a decision model leaves decision evidence.

For a decision model the question becomes the field's question and the rubric's levels its
criteria; a `bool` verdict on a decision model passes over `decision_boolean_threshold` (`0.85`
unless the judge's own `> settings:` sets it). A generative model
reads the question, the levels with their numbers, and the subject, and answers the verdict
and the reason.

Each call records a `judge` telemetry span with `kedi.judge.name`, `kedi.judge.verdict` and
`kedi.judge.score`, `kedi.judge.threshold` and `kedi.judge.passed` where the result has them,
and `kedi.judge.reason` only where content capture is on.

### Guards

`> guards:` attaches judges to hook events. It is valid where `> hooks:` is (top level,
procedures, profiles), except in a capability, and belongs to agent mode:

```kedi
> judge: no_pii:
    > adapter: pydantic
    > model: openai/gpt-6-luna
    > question: Is the subject free of personal data such as emails or phone numbers?
    > verdict: bool

> profile: support:
    > agent: claude
    > guards:
        user_prompt_submit: no_pii
        pre_tool_use: no_pii
```

- `user_prompt_submit` — the judge rates the prompt, as the event's hooks left it. A failing
  guard denies the prompt: it never reaches the model, and the program gets a
  `HookDeniedError` naming the guard and its reason.
- `pre_tool_use` — the judge rates the call, `{"tool": name, "arguments": {...}}`, after the
  event's hooks and before approval. A failing guard denies the call: the tool never runs, and
  the model reads the guard's name and reason as the denied call's result, never its score or
  threshold.
- `post_tool_use` — the judge rates the call with its result,
  `{"tool": name, "arguments": {...}, "result": ...}`, after the event's hooks and before the
  model reads it. A failing guard withholds the result: the model reads
  `withheld by guard <name>` in its place, without the judge's reason, which may quote the
  result. The program's own record of the call keeps the result. A result that holds media is
  withheld too, as a prompt with attachments is denied. Claude holds every tool result itself,
  and a JSON-RPC bridge holds its own tools' results: there a failing result stops the run
  before the model reads it, with a `HookDeniedError`.
- `output` — the judge rates the output a run produced: a template's fields, or a `<<`
  capture's value (what code submitted, with CodeMode `submit_outputs`). It holds no hook
  event, so every agent adapter takes it. A failing guard is a correction where the adapter
  corrects outputs: the model reads `rejected by guard <name>: <reason>` and answers again,
  within its output retries (`> retries:`). Pydantic AI corrects every output; LangChain,
  JSON-RPC bridges and WebGPU correct the outputs they validate (LangChain: typed ones). The
  run's last output must pass, or the call fails with `OutputRejectedError`; on Claude, Codex,
  ACP and A2A, which take no corrections, that is the first output. The final check reuses the
  run's verdicts, so a judge reads each output once. An output guard cannot hold a `Stream`
  capture, which publishes the output before the guard reads it, nor an image or speech
  output, nor a realtime session's replies; `early_fields` resolves the fields only after the
  guard passes the whole output. It holds the program's own request: a delegated child's
  output reaches its parent as the delegation's result, which a `post_tool_use` guard holds.

Guards run after every hook of their event, tool-local ones included, and `> hooks: disabled`
does not lift them. A run a hook handler starts skips its hooks, which would recurse into the
running chain, but not its guards. In a session, every turn goes through `user_prompt_submit`,
also a turn without text, with what it attaches. A guard that cannot judge denies too: a judge error stops the run, and a
prompt with attachments does not pass (the hook event carries only their summaries). A guard's
judge takes nothing but the subject, so each of its parameters needs a default, and it must
pass or fail: a `bool` verdict, or a `Probability` with a threshold. A rubric judge cannot
guard: its result has no pass or fail, so the first prompt or call it holds stops the run. The
parser checks a judge the source defines, and that the name is not one of its procedures or
profiles; a backtick verdict, and a name the source does not define (an import's, an earlier
cell's), are checked when the guard runs. A lexical `> guards:` also holds the children
it delegates to; a profile's own guards stay with that profile, as hooks do. The adapter must
support the event (ACP and A2A have only `user_prompt_submit`); the editor reports a guard the
selected adapter cannot hold (`K-ADAPTER-GUARDS`). A session whose profile has guards cannot
be saved in the portable format; judges and their results can. A served program (A2A) and an
`@eval` run no top-level statement: only the guards inside a served profile hold it, and a
judge there reads values from its parameter defaults rather than from top-level bindings, as a
procedure does.

### Approval

`> approval:` takes a judge's name besides `allow`, `deny` and a backtick handler. The judge
decides the calls approval decides, the `mutating` and `sensitive` ones, in place of the CLI's
question or the default deny; `read_only` calls stay allowed without it:

```kedi
> judge: safe_action:
    > adapter: pydantic
    > model: openai/gpt-6-luna
    > question: Is this tool call bounded, reversible and clearly within the task?
    > verdict: bool

> approval: safe_action
```

- The subject is the call: `{"tool": name, "arguments": {...}, "risk": ...}`, with
  `"description"` when the tool has one and `"reason"` when tool reasons are enabled. All of it
  is written by the model, so the question should not trust it.
- A passing result allows the call. A failing one denies it, and the model reads the judge's
  name and reason as the denied call's result, never its score or threshold. A wrong yes runs
  the tool, so phrase the question so that yes is the answer that should run it.
- A judge that cannot decide stops the run, as an approval handler that raises does.
- The judge follows a guard's rules: each parameter has a default, and it passes or fails on
  its own (`bool`, or a `Probability` with a threshold). It cannot edit the arguments; a
  Python handler can. A judge's name in backticks works the same way
  (`` > approval: `safe_action` ``).
- `allow`, `deny` and `edit` are approval words, so a judge cannot take those names. A name
  the source does not define is looked up when the approval runs, so a misspelled
  `> approval: alow` fails then, not when the program is parsed.

A `pre_tool_use` guard and an approval judge differ in what they decide. A guard rates every
call, `read_only` ones included, and can only stop it; a call it lets through still goes to
approval. An approval judge rates only the risky calls, and allowing them is its job. A guard
with `> approval: allow` comes close to an approval judge, but judges every read-only call
too. Approval spans record the judge as `kedi.approval.mechanism = "judge"`. A session whose
approval is a judge cannot be saved in the portable format, as with any dynamic handler.

## Agent Profiles and Tools

Kedi routes LLM calls through adapters. Use `> adapter:`, `> agent:`,
`> model:`, `> requires:`, `> effort:`, `> approval:`, `> hooks:`, `> skills:`,
`> instructions:`, `> mcp:`, `> profile:`, and `> use:`
to choose the call mode and adapter, choose models, set reasoning effort, set
agent instructions, load MCP tools, expose Kedi procedures as tools, and
enable scoped skill discovery.

### Direct Mode and Agent Mode

Every model call runs in one of two modes:

- **Direct mode**, `> adapter: pydantic|langchain`, the default (a program that selects
  nothing runs as `> adapter: pydantic`): the call is exactly one model request. A template or
  typed invoke asks for one object in the structured output mode the framework uses for the
  model, and Kedi validates it. There are no hidden retries: an answer that does not validate
  fails the statement with the answer and the validation error, unless `> retries: n` sends it
  back with the error up to `n` times. Output calls repeated with the same arguments are one
  answer; calls with different arguments are an invalid answer (Kedi never picks one; with `early_fields`, a field
  already released while the first call streamed keeps its value). A request the provider could
  not serve (408, 429, a 5xx, a lost connection) is retried and then moves to the `> fallback:`
  models, as in agent mode, unless its stream has published. With `> history: enabled`, the
  call adds its prompt and the answer's text to the conversation. `[x: Stream[str]] <<`
  streams the request's text. The request carries what an agent run's requests carry: the
  adapter's own `instructions=` and `system_prompt=`, the program's instructions next to the
  schema a prompted model answers with, and the same guards (Jev claims, a request budget
  that refuses an SDK's own retries).
- **Agent mode**, `> agent: name`: the call runs as an agent. A framework (`pydantic`,
  `langchain`) runs its agent loop; a harness (`claude`, `codex`, `acp`, `a2a`, `rpc`, a
  package bridge) owns its own loop.

`> agent:` wins over an `> adapter:` beside it: directives in a row, with no statement between
them, select for the same calls, and `> agent:` decides the mode (a definition between them
makes no call). When they name different frameworks the editor warns (`K-ADAPTER-KIND`). A
statement between them switches the selection for the calls after it. One history lane mixes
direct and agent turns.

A served A2A profile and a `kedi.bind` program are agents: their calls run agent mode unless
they select `> adapter:`. `kedi.configure(model=...)` and `KEDI_ADAPTER_MODEL` set the model of
the adapters Kedi builds; an adapter instance given to `configure`, `query` or `bind` keeps its
own model unless the same call names one. On the command line, `KEDI_ADAPTER` and `KEDI_AGENT`
are defaults that `--adapter` and `--agent` override.

**Tools in direct mode.** A template with a capture, or a typed invoke, offers the tools named
by `> use:` inside its answer: the output object gets the reserved optional field
`kedi_tool_calls`, a list of `{"tool": name, "args": {...}}` calls. Kedi validates the whole
answer first, then takes every call through its record, adapter `pre_tool_use` hooks, approval
ceilings and policy, and only then runs their bodies in order: a denied call fails the
statement before any call ran. A result never goes back to the model. With `tool_reason`, a
call of a tool that may need approval carries an optional `reason`, which goes to the
approval, not to the tool. A plain text call and a claim offer no tools. A field therefore cannot
depend on a tool's result in direct mode: use agent mode for that. The editor warns
(`K-DIRECT-TOOL-RESULT`) on a template with captures in direct mode whose scope offers a tool
that returns a value; a tool declared `-> None` only acts and never warns.

**Tool captures (`[x @tool]`).** A capture can hold a tool's result instead of text the model
writes:

```kedi
~Forecast(summary: str, rain: bool)

@get_weather(city: str, day: str) -> Forecast:
  > tool:
      risk: read_only
  = `weather_api(city, day)`

> use: get_weather
>> Ada lands in <city> on Friday. The forecast is [weather @get_weather].
> if: `weather.rain`:
  >> Plan an indoor day in <city>: [plan].
```

- `weather` holds exactly what `get_weather(...)` returns, here a `Forecast`; the capture takes
  no annotation. `[answer @get_weather | @get_time]` holds the result of whichever tool is
  called (`Forecast | str`).
- The `@` is attached to the procedure name: `[weather @ get_weather]` is a parse error
  (`K-CAPTURE-SPACE`), and the editor's quick fix attaches it.
- It is valid in templates, next to ordinary captures, in returns
  (`= Time: [now @get_time]`), and in raw invokes
  (`[now @get_time] << What time is it where Ada lands?`), where the prompt is sent as written
  and the whole answer is the call. Initializations and claims refuse it, and so do task
  prompts: a task's child fills its fields itself.
- The procedure must be offered with `> use:` in the scope: `> use:` gives the tool to the
  model, and `@` says where its result goes. Without it the editor reports `K-CAPTURE-TOOL`,
  whose quick fix adds the `> use:`, and the call fails. A tool the editor cannot see, such
  as a Python function, gets the same diagnostic and quick fix. The editor resolves `> use:`
  through profiles, imported ones included, and stays silent when a used name is a Python value
  it cannot read.
- The editor types the capture as the procedure's return type (hover, completion in
  backticks). Rendering a result without a text form as text, as in
  `= Forecast: [weather @get_weather]` or `<weather>`, is a type error (`K-SUBSTITUTION-TYPE`).
- No capture may be named `kedi_tool_calls`, the key a direct answer's tool calls use
  (`K-RESERVED-FIELD`).
- **Direct mode:** the model writes the tool's arguments in the field (one
  `{"tool", "args"}` choice for `@a | @b`), still in one request. In a raw invoke the answer is
  those arguments, or the choice, as a whole. Kedi validates the whole
  answer, runs every call (approval, hooks, the tool's own `> tool:` retries), and only then
  binds the captures. An invalid argument is an answer that does not validate
  (`> retries:` applies); a denied or failing call fails the statement and binds nothing. The
  model never sees the result, and `> history:` keeps what the model wrote, the call's arguments
  and the calls under `kedi_tool_calls` included, without the results. A
  captured tool is not offered again under `kedi_tool_calls`, and `K-DIRECT-TOOL-RESULT` does
  not warn about it.
- **Agent mode:** the agent calls its tools as usual, and the capture holds what the tool
  returned in its last call issued in that call: of two calls in one turn, the later one,
  whichever finishes first. It is the tool's own value, also when artifacts give the model a
  reference to a large one. A turn that ends before the tool returned gets a correction naming
  it, as for missing `submit_outputs` fields, within the output retries; after that the
  statement fails with the same error on every adapter: `Required tool get_time was not called`,
  `was denied (get_time: <reason>)`, or `did not complete successfully (get_time: <error>)`. Each capture is its own requirement:
  one call satisfies `@a | @b`, and a tool can satisfy several captures. This holds on Pydantic
  AI, LangChain, Claude, Codex and JSON-RPC bridges, and for calls CodeMode makes. A subagent
  child, or a run started inside a tool, is not bound by the call's captures. The model writes
  only the other fields: with `> codemode:` `submit_outputs`, code submits those, a call to the
  tool from code counts, and `finalize()` raises until the captured tools returned.
- `@` names any tool `> use:` gives: a Kedi procedure, a Python function bound in the
  environment, or, in agent mode, a tool of a Python `kedi.Capability`.

**Agent-only directives.** `> hooks:`, `> guards:`, `> mcp:`, `> subagent:`, `> max_agents:`,
`> workflow:`, `> output:`, `> skills:`, `> codemode:`, `> artifacts:` (when enabled),
capabilities (`> capability:`, `> defer:`), history compaction (`compaction_mode: native`)
and history processors belong to agent mode, and so do an adapter's own tools,
instructions computed by functions, `codemode=` and `history_processor=`. A model call that
uses one in direct mode fails before its request, and the editor reports the directives
(`K-AGENT-ONLY`, `K-ARTIFACTS-AGENT`). Speech and drawn images (`[x: Audio] <<`, `[x: Image] <<`
on an image model) come from the model's own media output and keep their adapter path in both
modes, without tools; in direct mode they retry only what `> retries:` asks for. Naming an
image a tool returned needs agent mode.

### Capability Composition

`> capability: name:` defines an additive instruction/tool bundle, distinct from
the existing override-oriented `> profile:`. Apply either through `> use:`;
profiles can use capabilities without a separate `> capabilities:` directive.
Pydantic AI and LangChain support eager composition; Pydantic AI also supports
deferred loading. Other adapters reject capability use through requirement checks.

```kedi
> agent: pydantic
> capability: evidence:
    > instructions: Cite the supplied evidence and identify missing facts.

> instructions: Review the deployment status.
> use: evidence
>> Staging verification is still running, so readiness is [readiness: str].

> instructions: Review the deployment status.
>> The remaining verification step is [step: str].
```

The first request includes base plus evidence guidance. The second includes only
base guidance: explicit instructions replace earlier user contributions even
when the text is unchanged. Capability tools, approval, hooks, history, and
runtime contracts are not removed. Explicit reuse restores guidance once.

Allowed capability-root members are `instructions`, `use`, `mcp`, `subagent`,
`approval`, tool-lifecycle `hooks`, `requires`, and `defer`, plus the initial
docstring. Model/fallback/effort/settings, adapter/agent, output, history/compaction,
budgets, skills discovery, CodeMode policy, artifacts, and prompt-submit hooks
are rejected. A capability cannot use a profile to bypass this boundary.
Calling-agent reason and artifact policy remain authoritative.

`defer` defaults to `false`. `true`, or a Python expression producing an actual
boolean, opts into native on-demand activation. Evaluate once per use context.
The intended supported adapters are eager/deferred Pydantic AI and eager-only
LangChain. Unsupported adapter combinations fail before inference. A deferred
parent reveals its nested deferred catalog entries only after native activation;
each nested capability must then be loaded separately. A shared nested capability
is reachable through any activated parent or an explicit direct use, and is
registered once. Parent and child loads in the same model response do not bypass
the confirmation boundary. A framework object wrapped with
[`kedi.Capability.wrap`](#python-capability-definitions) cannot be deferred.
After an instruction reset, reusing one parent restores a shared child's guidance
only through that parent's activated path, independently of declaration order.
Deferred subagent targets follow the same activation rule. Shared delegation,
workflow, and lifecycle tools expose only active targets; guessing an inactive
target is rejected before its owned hooks or child run execute. Background and
continuation calls retain the captured child binding and policy. CodeMode schema
discovery follows the same visibility rules.
Deferred load text may remain in history after instruction reset; reset is not
history erasure or a security boundary.

An imported capability or profile resolves its member values (instructions, MCP
settings, conditions and `defer` expressions) in the module that defines it, as
its tools do, so the module can keep the values it reads private.

Procedures keep their definition-site configuration, including the absence of
a base instruction. Local instructions replace only their invocation's guidance;
captured tools remain visible, and the caller is unchanged. This applies across
IDLE fragments and notebook cells too. A model left unbound still falls back to
the invoking agent's model; that fallback does not import its instructions/tools.
See the
[capability guide](https://docs.kedi-lang.org/agentic-engineering/capabilities/) for ownership,
reset/reuse, exported bundles, deferral, and tracing, and
[Python capability definitions](#python-capability-definitions) for the Python API.

### Model and profile directives

`> instructions:` is the canonical directive for scoped agent instructions.
The previous name, `> system:`, is no longer accepted and produces a parse
error. Change only the directive name to migrate;
inline text, multiline bodies, substitutions, lexical capture, and override
precedence are unchanged.
This language rename does not change the Python `system=` configuration API.

```kedi
> adapter: pydantic
> model: openai/gpt-6-luna
> effort: low
> approval: allow
> instructions: Answer concisely and avoid extra narration.

> profile: fast:
    > adapter: pydantic
    > model: openai/gpt-6-luna
    > effort: minimal
    > settings:
        temperature: 0.2
        max_tokens: 1024
    > instructions:
        Prefer short direct answers.
        Adapt examples for <audience>.
> profile: quality:
    > agent: codex
    > model: gpt-6-luna
    > requires: stream_events
    > effort: high
    > instructions: Be precise and cite the relevant tool output.
    > settings:
        parallel_tool_calls: true
        timeout: 300
    > mcp:
        command: vsh
        args: `["run", "--mcp"]`
    > use: web_search
> profile: acp_local:
    > agent: acp:
        command: `["vsh", "run", "--acp"]`
    > settings:
        cwd: /tmp/project
> profile: cloud_researcher:
    > agent: a2a:
        endpoint: https://agents.example.com
        auth:
            scheme: bearer
            token_env: RESEARCH_AGENT_TOKEN
        task_timeout: 21600
```

- `> adapter: name` — run following model calls in the current lexical scope in
  direct mode, one request each, on a framework adapter. Built-in framework
  shortnames are `pydantic` and `langchain`; `pydantic` is the default. The former DSPy runtime adapter lives separately at
  https://github.com/kedi-lang/dspy-adapter; GEPA still uses DSPy through `kedi[dspy]`.
- `> agent: name` — run following model calls in the current lexical scope in
  agent mode, on a framework's agent loop (`pydantic`, `langchain`) or a
  harness. Built-in harness shortnames are `claude`, `codex`, `acp`, `a2a`, and
  `rpc`. ACP commands use a typed connection body:

  ```kedi
  > agent: acp:
      command: uv run acp server
  ```

  Literal adapter names are validated by the LSP and at runtime. `> adapter:`
  refuses a harness, which only runs agents; use an inline Python value only
  when the selected name must be determined dynamically at runtime.

  The ACP command may be plain text or an inline Python expression that
  evaluates to a string or string sequence. `> agent: rpc:` takes the same
  `command:` body and launches a JSON-RPC bridge, a backend in any language
  that speaks Kedi's adapter protocol. Kedi launches one bridge per distinct
  command, completes its handshake before the first call, and stops it when
  the runtime closes. The bridge's handshake decides its capabilities, so
  `> requires:` is checked against the launched bridge. A bridge of either kind
  runs in agent mode. A2A connections use
  `> agent: a2a:` with a required `endpoint`, optional `auth` block, and
  optional positive `request_timeout`, `task_timeout`, and `poll_interval`
  fields. The auth block supports Basic (`username` plus `password_env` or
  `password_file`), Bearer (`token_env` or `token_file`), and API key
  (`api_key_env` or `api_key_file`, with optional `header`). Generic
  `credential_env`/`credential_file` aliases and Python credential providers
  are also accepted. Exactly one credential source is permitted.
- `> requires: capability` declares a capability that the selected adapter must
  provide before Kedi performs model I/O. Use the block form for several
  requirements:

  ```kedi
  > requires:
      structured_output
      tool_registration
      stream_events
  ```

  Requirements are additive across lexical scopes and applied profiles, and
  duplicate names are removed while preserving declaration order. Literal
  adapter selections are checked by the LSP. Dynamic selections defer the
  check to runtime, but still fail before dependent work begins. With A2A peer
  capability negotiation, Kedi may fetch an authenticated
  Agent Card first, then rejects unsupported requirements before sending a task.
  Requirement names come from the same registry:
  `structured_output`, `tool_registration`, `mcp`,
  `profile_override`, `model_override`, `model_fallback`, `effort`, `settings`, `codemode`,
  `native_approvals`, `native_approval_handler`, `subagents`,
  `background_subagents`, `artifacts`, `native_artifacts`,
  `stateful_history`, `history_replay`, `history_processing`, `native_compaction`,
  `request_budget`, `tool_attempt_budget`, `input_token_budget`, `hooks`, and:

  | Requirement | Meaning | Adapters that provide it |
  |---|---|---|
  | `capabilities` | applies `> capability:` definitions | Pydantic AI, LangChain |
  | `deferred_tools` | loads capabilities with `defer: true` on demand | Pydantic AI |
  | `live_subagent_input` | a parent sends messages to a running subagent | Pydantic AI, LangChain, Claude, Codex; ACP and A2A depend on the agent |
  | `subagent_interrupt` | a parent interrupts a running subagent | Pydantic AI, LangChain, Claude, Codex; ACP and A2A depend on the agent |
  | `media_input` | images, audio, video and documents in the prompt | Pydantic AI, LangChain; images and PDFs on Claude, images on Codex; ACP and A2A by what the remote agent advertises |
  | `image_output` | `[img: Image] << ...` returns an image | Pydantic AI, LangChain (image models) |
  | `audio_output` | `[speech: Audio] << ...` returns speech | Pydantic AI (realtime models and models that set `kedi_speech`), LangChain (audio models) |
  | `stream_events` | publishes completed commentary; `[x: Stream[Commentary]] << ...` streams it | Pydantic AI, LangChain, Claude, Codex, ACP, A2A; JSON-RPC bridges that negotiate `events` |
  | `text_deltas` | streams raw visible text; `[x: Stream[str]] << ...` streams it | Pydantic AI, LangChain, Claude Agent SDK, Codex |
  | `audio_deltas` | streams speech; `[x: Stream[Audio]] << ...` streams it, from a model with a `kedi_speech_stream` method | Pydantic AI, LangChain; JSON-RPC bridges that negotiate `audioDeltas` |
  | `partial_outputs` | streams the fields of a typed output as they finish; `[x: Stream[Report]] << ...` streams them, and `early_fields: enabled` resolves a template's fields early | Pydantic AI |
  | `sessions` | `> session` with a realtime model: one live connection, spoken replies, audio input | Pydantic AI |
- `> model: name` — set the active model for subsequent procedure captures (plain
  name or `` `expression` ``). With the Pydantic or LangChain adapter, `openai/<model>`
  uses OpenAI's Responses API, the one where its newer models take tools while they
  reason; Kedi asks for a typed answer through a tool call too.

  - OpenAI stores what the Responses API answers by default. `store: false` in
    `> settings:` turns that off.
  - `openai-chat/<model>` uses Chat Completions and `openai-responses/<model>` the
    Responses API, on any server.
  - Where `OPENAI_BASE_URL` names another server with OpenAI's API (vLLM, Ollama, a
    proxy), `openai/<model>` stays on Chat Completions, which may be all it serves.
    So do OpenAI's audio models, such as `openai/gpt-audio`.
  - The Responses API takes no `seed`, `stop_sequences`, `logit_bias`,
    `presence_penalty` or `frequency_penalty`: a request leaves them out.

  `codex/<model>` selects a Codex-authenticated Responses model on Python 3.11+ through
  the optional `kedi[codex-model]` extra. Run `codex login` before using this model family:

  ```kedi
  > adapter: pydantic
  > model: codex/gpt-6-luna
  > effort: high
  ```

  `typesafe/<model>` selects a TypeSafe Jev model through the Pydantic or LangChain adapter.
  Install `kedi[typesafe]` for Pydantic or `kedi[langchain,typesafe]` for LangChain. Jev can
  evaluate template conditions and fill boolean, enum, literal, or otherwise constrained output
  fields. It rejects unconstrained `str` fields and raw text invokes before making a provider
  request:

  The current `typesafe` and `codex-model`/`terminal-bench` extras pin incompatible
  Pydantic AI release lines. Install them in separate environments; uv rejects the
  unsupported combined selections explicitly.

  ```kedi
  > adapter: pydantic
  > model: typesafe/jev-latest

  > if: Ankara is the capital of Turkey
    = established
  > else:
    = not established
  ```

  The same program works with `> adapter: langchain`; only the adapter directive changes.

  Local Laya decision models use `laya/<checkpoint>` with either adapter.
  The provider is always `laya`, independently of its MLX or PyTorch backend.
  The separate `kedi-laya` extension uses `kedi-decisions` for shared contracts;
  it does not depend on TypeSafe or require a Jev API key. These development
  packages live in the separate `kedi-lang/kedi-decisions` repository. From
  the Kedi checkout, clone it into `decisions/` if not already present, then
  install into the active Kedi environment:

  ```bash
  git clone https://github.com/kedi-lang/kedi-decisions.git decisions
  uv pip install -e decisions -e 'decisions/packages/kedi-laya[mlx,pydantic]'
  ```

  Use `[torch,pydantic]` for upstream PyTorch, or include `langchain` for that
  adapter. Automatic backend selection uses MLX on Apple Silicon when installed,
  otherwise PyTorch. It never silently retries on another backend after a load
  failure. Python callers can set `LayaModel(..., backend="mlx" | "torch")`;
  the older `laya-mlx/<checkpoint>` ID remains an explicit MLX alias.

  ```kedi
  > adapter: pydantic
  > model: laya/aac6fef/laya-multilingual-mlx
  > import: decisions

  > settings:
    decision_boolean_threshold: 0.85

  >> The team for "Please refund my duplicate charge" is [team: Literal["billing", "technical"]].
  = <team>
  ```

  `laya/vega` loads Laya's engine (laya 0.5+, PyTorch), the checkpoint that also
  reads a prompt image, audio or video:

  ```kedi
  > adapter: pydantic
  > model: laya/vega
  > import: media

  [photo: Image] = `image("ticket.png")`
  [team: Literal["billing", "technical"]] << The team for the ticket in <<photo>> is?
  = `team`
  ```

  A checkpoint may also be a local directory. Weights load once per model
  instance; no hosted API key is required. Local Laya supports the same finite
  choices, probabilities, rubric scores and boolean thresholds, not free-form
  generation. Decision evidence identifies the actual local provider and
  checkpoint. MLX-loaded models reject inputs exceeding their token budget
  rather than silently truncating them. Laya and Jev confidence are not
  interchangeable calibrated probabilities.

  The Decisions endpoints Pydantic AI has a decision model for work the same way,
  with either adapter: `openai-decisions/<model>` (OpenAI's Decisions API;
  `OPENAI_API_KEY`, and `OPENAI_BASE_URL` for a compatible endpoint),
  `google-decisions/<model>` (the Gemini API's decisions endpoint; `GOOGLE_API_KEY`)
  and `cloudflare-decisions/<model>` (Workers AI; `CLOUDFLARE_API_TOKEN` and
  `CLOUDFLARE_ACCOUNT_ID`). Kedi sends its questions through Pydantic AI's
  `DecisionModel.decide()` and keeps its own decision layer, so these models take
  the same criteria, rubrics, thresholds and decision evidence as Jev and Laya.
  They need `kedi-decisions` installed. A Pydantic AI decision model passed as an
  object, as in `PydanticAdapter(OpenAIDecisionsModel(...))`, is used the same way.

  ```kedi
  > import: decisions:
    Rubric
  > judge: faithful(source: str):
      > adapter: pydantic
      > model: openai-decisions/gpt-6-luna
      > question: How faithfully does the subject summarize <source>?
      > verdict: `Rubric(["Unfaithful", "Partly faithful", "Fully faithful"])`
  ```

  `> import: decisions` exports `Probability`, `Rubric`, `BooleanCriteria`, and
  `ChoiceCriteria`; it does not load weights or select a model. Python callers
  use `kedi.decisions`. Every decision model shares these types; only the selected
  model and its settings change. All read `decision_boolean_threshold` (strict `probability > threshold`,
  default `0.85`) and `decision_tool_call_threshold` (default `0.6`).

  For decision models, Kedi sends the template as context and asks for decisions
  based on each capture's question and criteria. It does not ask Jev or Laya to
  reconstruct a grammatical sentence. Capture names, types, metadata and input
  substitutions are unchanged. Generative models retain the normal field-replacement
  prompt; raw `<<` prompts and control-flow claims keep their existing semantics.
  Both adapters select this mode from the model bound to the current lexical
  profile before prompt hooks, history, request accounting and transport.
  Custom model objects can declare `kedi_prompt_mode = "decision"`; absent that
  contract, unrecognized models retain completion mode. A dependency-aware dynamic
  model selector is not executed during prompt assembly: custom selectors/adapters
  must declare their decision mode explicitly when the target is not yet known.

  Shared Jev and Laya criteria are available through the bundled `decisions` module:

  ```kedi
  > import: decisions:
    Probability
    Rubric
  ```

  `> import: decisions` imports all four primitives. The import does not select a model
  or make a provider request. Python callers retain explicit imports from
  `kedi.decisions`. Native `Annotated` metadata calls still require backticks.

  ````kedi
  ```
  from typing import Annotated
  from kedi.decisions import Rubric

  Quality = Annotated[
      float,
      "How correct is the answer?",
      Rubric(["Incorrect", "Partly correct", "Correct"]),
  ]
  ```
  > adapter: pydantic
  > model: typesafe/jev-latest
  >> Evaluate this answer: Paris is the capital of France. Quality: [quality: `Quality`].
  = `quality`
  ````

  `kedi.decisions` exports `Rubric`, `ChoiceCriteria`, `BooleanCriteria`, and `Probability` from
  `kedi-decisions`. Importing these criteria without that optional package raises
  an immediate error with installation instructions. Neither a provider SDK nor
  model weights are required for the types. Ordinary `import kedi` and the
  decision-evidence API do not require the optional package. These helpers are
  imported explicitly; they are not global DSL types. The former provider-specific
  Kedi import modules are replaced by this shared surface. Provider model IDs and
  the standalone `kedi_typesafe`/`kedi_laya` package APIs are unchanged.
  `Probability` is a finite float constrained to [0, 1]. A rubric with N levels
  validates scores in [0, N-1] without requiring additional range metadata.

  Jev output bindings retain read-only decision evidence. Import `decision_info`
  in the Python prelude and inspect a binding by name:

  ````kedi
  ```
  from kedi import decision_info
  ```
  > adapter: pydantic
  > model: typesafe/jev-latest

  [ticket] = I was charged twice for the same invoice.
  >> Does <ticket> describe a duplicate charge? [duplicate_charge: bool]

  `print(decision_info("duplicate_charge").probability)`
  `print(decision_info("duplicate_charge").threshold)`

  [ticket] := I was charged only once.
  `print(decision_info("duplicate_charge").matches_inputs(ticket=ticket))`
  ````

  `decision_info(name)` uses the current lexical scope. `InteractiveSession` also
  provides `session.decision_info(name)` for top-level inspection. It returns
  `None` for a normal non-Jev value and raises `NameError` for an unknown binding.
  Reading pending evidence waits for the existing template call; it never starts
  another model or tool call.

  Evidence records the model, source location, raw provider probability or
  confidence/distribution where available, the applied boolean threshold, and
  versioned state, criteria, configuration, request, and explicit-input fingerprints
  rather than a second copy of each prompt input. Nested and multilabel answers retain
  their individual paths; Kedi does not merge them into one probability. A Noul
  probability is not exposed as a separate confidence value. `matches_inputs`
  compares only the explicit `<name>` inputs captured for that call; it does not
  assert that history, tools, files, databases, or other external state are still
  unchanged. Computed substitutions that cannot be tracked completely reject this
  check instead of reporting a false match.

  Reassigning an input does not rewrite historical evidence. Reassigning the
  output binding with `:=` or Python removes the evidence from that current
  binding, because the new value was not produced by the recorded model call.
  This metadata is provenance, not automatic re-evaluation or a reactive value.
- `> fallback: name` or a block of model IDs sets ordered alternatives without
  replacing the effective primary. Pydantic AI and LangChain support it;
  harnesses and capability bundles reject it. See [Model fallback](#model-fallback).
- `> effort: level` — set active reasoning effort. Accepted values are
  `minimal`, `low`, `medium`, `high`, `xhigh`, and `max`; plain values or
  `` `expression` `` are allowed. Pydantic AI maps `max` to `xhigh`.
  An explicit scoped effort overrides inherited provider-specific effort
  settings, including OpenAI defaults on the model, agent, or run. Leaving
  the scope restores the enclosing configuration; native defaults remain
  unchanged when no Kedi effort is selected.
- `> retries: n` — how many times an answer that does not validate is sent back with its
  validation error and asked again, for subsequent model calls in the current scope; `n` is a
  non-negative integer. In direct mode nothing is sent again unless it is set. In agent mode it
  replaces the framework's output retries (Pydantic AI's one, LangChain's `output_retries`);
  a harness keeps its own. Profiles take it as a member.
- `> approval: allow` / `> approval: deny` — configure tool-call approval for
  subsequent agent calls in the current scope. `allow` permits registered
  mutating or sensitive tools; `deny` refuses them. In the Python API, omitting
  a policy allows read-only tools automatically and refuses mutating or sensitive tools.
  The `kedi` CLI instead asks interactively for every mutating or sensitive
  call, offering **Allow once**, **Deny**, and **Allow always for this run**.
  The last option is scoped to the current CLI process and the same tool/risk
  level; it is never persisted. A dynamic Python handler can inspect and
  allow, deny, or edit a call:

  ````kedi
  ```
  from kedi import ApprovalDecision

  def approve_tool(request):
      if request.tool_name == "write_report":
          return ApprovalDecision.edit({**request.arguments, "path": "reports/safe.txt"})
      return ApprovalDecision.deny(reason="tool is not allowed here")
  ```

  > approval: `approve_tool`
  ````

  The handler receives an immutable request with `tool_name`, `arguments`,
  `risk`, adapter metadata, and tool metadata. It must return
  `ApprovalDecision.allow()`, `ApprovalDecision.deny()`, or
  `ApprovalDecision.edit({...})`. `edit` is available only from a handler;
  `> approval: edit` is invalid. A judge's name lets that judge decide the call instead
  (`> approval: safe_action`; see [Judges](#approval)).

  The bundled `helpers` module provides an LLM-backed handler that uses the
  active model to classify intrinsic risk and allow or deny the call:

  ```kedi
  > settings:
      tool_reason: enabled

  > import: helpers
  > approval: `llm_approval`
  ```

  `tool_reason: enabled` in `> settings:` opts into an optional `reason: string`
  argument on tools that may require
  approval, including locally connected MCP tools. The default is disabled.
  Use `tool_reason: disabled` to turn it off in a scope. These lexical settings
  override `PydanticAdapter(tool_reason=True)` or `LangChainAdapter(tool_reason=True)`;
  when omitted, the constructor default applies. Backtick Python expressions
  must return a boolean; plain `true` and `false` are not accepted for this setting.
  The setting is consumed by Kedi, not forwarded to the model provider. Enabling
  it on an unsupported adapter raises an error.
  Statically read-only tools without a risk resolver are unchanged. Runtime risk
  checks still decide whether a call needs approval. The reason is available as
  `ApprovalRequest.reason`, separately from validated `arguments`; it is not
  forwarded to the actual tool or MCP server. A conflicting business argument
  named `reason` is rejected when enabling this feature.

  `llm_approval` requires this option enabled in settings or on the adapter; otherwise it raises
  an error before asking a model. A supplied reason remains optional and is
  untrusted context, not evidence of user authorization. The helper evaluates
  the tool name, description, declared risk, arguments, and reason when present.
  Its structured decision includes assessed risk, authorization confidence, an
  allow/deny decision, and a concise rationale. Kedi prints those four values as
  an approval report. The same report becomes `ApprovalDecision.reason`; when a
  call is denied, Pydantic AI and LangChain return it to the calling model as the
  denied tool result instead of discarding the assessment. Authorization
  confidence describes the available evidence and does not turn model-authored
  text into trusted user permission. The helper remains experimental and is not
  a complete authorization boundary.
- `> hooks:` registers Python lifecycle handlers for subsequent agent runs:

  ````kedi
  ```
  from kedi import PreToolUseDecision, UserPromptSubmitDecision

  def redact_prompt(event):
      return UserPromptSubmitDecision.edit(
          event.content.replace("customer@example.com", "[email]")
      )

  def constrain_write(event):
      if event.tool_name != "write_report":
          return None
      return PreToolUseDecision.edit(
          {**event.arguments, "path": "reports/output.md"}
      )
  ```

  > hooks:
      user_prompt_submit: `redact_prompt`
      pre_tool_use: `constrain_write`
  ````

  The supported events are `user_prompt_submit`, `pre_tool_use`,
  `post_tool_use`, `post_tool_use_failure`, and `post_tool_result_failure`. Prompt and pre-tool handlers
  may return a typed `continue`, `deny`, or `edit` decision. A `post_tool_use`
  handler may return `PostToolUseDecision.withhold(reason)`: the model reads
  `reason` as the call's result, and the chain stops there; the program's own
  record of the call keeps the result. Where the harness holds a result itself
  (Claude's tools, a JSON-RPC bridge's own tools), a withheld result stops the run
  before the model reads it. The failure handlers are observers and must return
  `None`. Tool arguments are canonicalized before
  `pre_tool_use`; an edit is validated again before approval and execution.
  A denied prompt never reaches the model, and a denied tool never executes.
  `post_tool_use_failure` is emitted only after tool execution starts. Its event
  records the observed execution duration and whether execution was interrupted;
  pre-hook and approval denials are not execution failures.
  `post_tool_result_failure` observes a failure after the tool body returned
  (for example artifact admission or a post-success hook). Its `tool_call`
  record retains the native body output when available. Such failures do not
  trigger an automatic body retry.

  Handlers run in registration/source order. Each edit becomes the next
  handler's input, and a denial or a withheld result stops the chain. Adapter-instance handlers run
  before lexical/profile handlers. Direct top-level, procedure, and Python API
  hook policy is inherited by subagents as runtime enforcement; hooks declared
  only inside a child profile remain local to that profile.

  The final prompt produced by `user_prompt_submit` is canonical for that turn:
  model transport, request budgeting, telemetry, cache identity, and stateful
  history all observe the same edited value. The pre-hook value is not retained
  as a parallel history entry.

  `> hooks: disabled` disables inherited lexical/profile handlers in that
  scope. It does not remove handlers explicitly registered on an adapter
  instance. Hook support is event-specific: Pydantic AI, LangChain, Claude,
  Codex, and WebGPU support all five events; ACP and A2A support only
  `user_prompt_submit`. Unsupported events
  fail before model transport and are reported by the LSP.
- `> instructions: text` — set active agent instructions for subsequent procedure
  captures and prompt calls.
- `> history: enabled|disabled` — control whether model calls in the current
  lexical scope share conversation history. History is disabled by default.
  `enabled` creates one runtime-owned conversation whose complete successful
  turns are visible to later template and raw-invoke blocks. `disabled`
  creates a stateless nested scope: calls in that scope neither read nor mutate
  an enabled outer conversation.

  ```kedi
  > history: enabled

  >> Remember [project_name].
  >> Using the project name from the previous call, write [tagline].

  @isolated_check():
      > history: disabled
      >> Produce an unrelated [answer].
      = <answer>

  = <project_name>: <tagline>
  ```

  The policy is valid at top level, inside procedures, and in profiles. It is
  lexical like the other profile directives, and a nested `disabled` policy
  overrides an inherited `enabled` policy. Failed, cancelled, or early-closed
  native iterator/stream calls do not commit a partial turn. Successful
  prompt/result history, adapter continuation, cleanup ownership, and cache-epoch
  changes commit atomically. In parallel execution, calls sharing one
  conversation execute their complete stateful transactions in source order;
  independent conversation sessions may still run concurrently.

  A conversation goes on when its tools, MCP servers, effort, settings or
  instructions change: a call after a `> use:` or an `> effort:` still knows the
  calls before it. It belongs to an agent and a model, and to where the model
  runs (`base_url`, `api_key`, `organization`, `model_provider`). Kedi carries no
  messages from one model or agent to another: the first call on another one
  knows nothing of the conversation, and Kedi warns about it.

  Pydantic AI and LangChain replay their complete message sequences, including
  tool calls and tool results. Reasoning that Anthropic binds to the tools and
  the instructions is left out once those change. Claude Code resumes its native
  session, and Codex the App Server thread that Kedi starts for the conversation
  and deletes when it closes. Both keep the instructions they started with, so
  changed instructions go in front of the request. Changed Codex settings go to
  a fork of the thread. Two changes start the conversation over, with a warning:
  the tools on Codex, which fixes them when a thread starts (outside code mode),
  and the working directory on Claude Code, which keeps a session where it ran.
  Selecting `enabled` with an adapter that does not advertise stateful-history
  support is an LSP error and a runtime error.

  Kedi also assigns each adapter lane an opaque, stable cache identity. OpenAI
  integrations use it as the prompt-cache key and may reuse the previous
  response where supported. Pydantic AI's OpenRouter integration receives its
  native instruction, message, and tool-definition cache settings. LangChain's
  OpenRouter integration receives its native sticky-session identity plus
  ephemeral cache-control content blocks on the stable system prompt and latest
  user message. Replayed LangChain history has prior Kedi-generated markers
  removed before the latest marker is placed, so marker metadata does not grow
  on every turn and message order remains unchanged. Anthropic integrations use
  their framework-native cache settings or content blocks without rewriting the
  ordered message prefix. Google Gemini integrations preserve the same ordered
  prefix but add no cache setting: Gemini 2.5 and newer use provider-managed
  implicit caching and report cache-read tokens in usage metadata. Explicit
  Google cached-content resources have a separate lifecycle and are not created
  automatically. Explicit model settings always override Kedi defaults. History
  and cache identities remain append-only within a cache epoch: ordinary
  artifact release or expiry never deletes or reorders prior messages.

  On Anthropic models a typed output belongs to the cached prefix: its schema
  goes at the head of the request, as an output tool or as
  `output_config.format`. A conversation turn that asks for other fields than
  the turn before therefore reads nothing from the prompt cache, however long
  the shared history is, and it also writes a new cache entry at 1.25 times
  the input price. Turns that ask for the same fields, and text turns, read
  the history from the cache. When a conversation keeps resending a long
  document, keep each turn's output fields the same, or ask for text.

  Direct-provider prefix caching follows each provider's native contract:

  | Provider | Kedi integration |
  | --- | --- |
  | Moonshot AI | Reuses the conversation cache identity as `prompt_cache_key`. |
  | Alibaba Cloud Model Studio | Preserves the ordered prefix and relies on provider-managed implicit caching. |
  | Z.AI | Preserves the ordered prefix and relies on provider-managed implicit caching. |
  | Amazon Bedrock | Enables Pydantic AI's instruction, message, and tool-definition cache points. LangChain uses `BedrockPromptCachingMiddleware`. |
  | Azure OpenAI | Reuses the conversation cache identity as `prompt_cache_key`; Responses models may also continue from the previous response. |
  | DeepSeek | Preserves the ordered prefix and relies on provider-managed implicit caching. |
  | xAI | Preserves the ordered prefix and relies on provider-managed automatic prefix caching. |

  These integrations do not emulate a provider cache in Kedi. Alibaba,
  DeepSeek, Z.AI, and xAI require no request flag for their implicit cache.
  Moonshot and Azure receive only their supported stable routing key. Bedrock
  receives explicit framework-native cache points; with LangChain this requires
  the `kedi[langchain-aws]` optional dependency group. Preconstructed LangChain
  `ChatOpenAI` models using the official Moonshot, Alibaba, DeepSeek, or Z.AI
  base URLs are recognized without changing their configured endpoint.

  Use the expanded history form to configure conversation compaction alongside
  history ownership:

  ```kedi
  > history:
      enabled: true
      compaction_mode: native
      compaction_threshold: `100_000`
  ```

  `enabled` is required in the expanded form. `compaction_mode: native`
  delegates compaction to the selected provider. `compaction_threshold` is an
  optional positive input-token count; omit it to use that integration's native
  default. Native compaction requires history to be enabled. The supported paths are:

  - Pydantic AI with `OpenAIResponsesModel` (an `openai/<model>` ID), through
    `OpenAICompaction`;
  - Pydantic AI with `AnthropicModel`, through `AnthropicCompaction`;
  - LangChain with an OpenAI chat model, through OpenAI
    `context_management`;
  - LangChain with an Anthropic chat model, through Anthropic
    `context_management` and the required compaction beta;
  - Codex App Server, through its persistent thread and
    `model_auto_compact_token_limit` configuration;
  - Claude Agent SDK, through its native automatic session compaction;
  - a JSON-RPC bridge that declares `compaction`, such as the `pi` package's agent,
    through its backend's own session compaction. It runs in the bridge's session
    mode, so a program that also processes or replays history is refused. Each
    summary request the bridge makes is admitted and counted like any other.

  Codex accepts `compaction_threshold` as an explicit thread token limit, and so does
  a JSON-RPC bridge that declares `compaction: {threshold: true}`.
  Claude Agent SDK does not expose an exact compaction threshold: omit
  `compaction_threshold` to use its native policy. Supplying a threshold in a
  Claude scope fails before the model call. `compaction_mode: disabled` stops
  Kedi from adding a compaction policy; it does not override compaction already
  owned internally by an agent harness.

  Kedi does not silently replace an unsupported native provider with a
  summarizer. Selecting `native` with another model or adapter raises a clear
  runtime error. Disable an inherited compaction policy while retaining
  stateful history with:

  ```kedi
  > history:
      enabled: true
      compaction_mode: disabled
  ```

  `compaction_threshold` is invalid together with `compaction_mode: disabled`.
  Existing unrelated provider context-management entries and caller-supplied Pydantic
  capabilities are preserved; Kedi replaces only the native compaction entry
  it owns. With stateful Pydantic history, a newly emitted provider compaction
  checkpoint seals the current cache epoch. Kedi rotates the opaque cache key,
  drops stale continuation state from other adapter lanes, and retains the
  provider's compacted messages as the first state of the new epoch. Replayed
  checkpoints do not rotate the epoch again. LangChain currently owns its
  provider continuation internally because its public message result does not
  expose a stable cross-provider compaction marker.

  Pydantic and LangChain also support an opt-in native history processor:

  ```kedi
  @keep_recent(ctx: Any) -> list[Any]:
      = `ctx.keep_recent_groups(4)`

  > history:
      enabled: true
      processor: `keep_recent`
  ```

  A predicate can gate processing without disabling history:

  ```kedi
  @needs_compaction(state: Any) -> bool:
      = `state.estimated_tokens >= 80_000`

  > history:
      enabled: true
      processor: `keep_recent`
      processor_condition: `needs_compaction`
  ```

  `processor_condition` receives a frozen `HistoryProcessorState` before each
  logical model request, including tool-loop requests. Its exact `bool` result
  determines whether the processor runs. `estimated_tokens` describes candidate
  history, not the complete wire request. The state also carries
  `adapter_shortname`, `model_id`, one-based `request_index`, `cache_epoch`, and
  opaque `history_version`; a true result gives the processor the same history
  revision. A false result skips processor cloning and rewrite validation but
  not ordinary request validation. The predicate may be sync or async;
  exceptions and non-boolean results fail before model transport. Without a
  condition, processing remains unconditional. A condition-only lexical
  override inherits the effective processor. Selecting a new processor without
  a condition clears an inherited condition; a non-null condition without any
  effective processor is invalid.

  The callable receives detached `HistoryProcessorContext` native messages before
  each logical model request, including tool-loop requests. It may be sync or
  async and returns a sequence of the same framework's native message types.
  `keep_recent_groups(n)` retains the last `n` closed, unprotected groups plus all
  protected, unfinished, and current-request groups, without breaking tool
  lifecycles. `n` must be a nonnegative integer, not a boolean. `group.origins`
  exposes known run/source/tool lineage outside the model-visible message content.
  Unknown lineage remains absent; it is not inferred from assistant text.

  The `processor` field is lexical: omission inherits, and an explicit value
  must evaluate to a callable. Python constructor
  `history_processor=` defaults are not mutated. `enabled` still controls
  conversation continuity; disabled history does not disable processing of an
  invocation's ephemeral tool loop. Only adapters advertising `history_processing`
  accept an active processor. No-op callbacks preserve native message identity
  and cache generation. A validated rewrite invalidates stale continuation and
  stages a new cache generation; outer failure/cancellation does not commit it.
  Rewriting earlier history may reduce provider prefix-cache reuse. Kedi warns
  about this at processor configuration sites, including external callables.
  A condition can reduce how often processing runs but cannot guarantee prefix
  preservation or a provider cache hit. A semantic no-op preserves native
  message identity and cache generation.

  Kedi also contains an adapter-neutral, deterministic history processor and
  transactional checkpoint foundation for future Kedi-owned compaction; `kedi`
  is not yet a public `compaction_mode` value.

  Tool calls and tool results remain native causal messages in adapter history;
  Kedi does not flatten them into user-prompt text. `stateful_history` means an
  adapter can continue successful turns. `history_replay` additionally means
  Kedi can inspect and replay the adapter's complete message representation.
  `native_artifacts` is separate again: it is true only when adapter-native and
  MCP tool results are guaranteed to cross Kedi's artifact-admission boundary.
  Pydantic AI and LangChain provide that guarantee. Their native tool results
  are admitted before model-visible history is committed, while native tool-call
  IDs, error results, approval flow, and existing Kedi artifact wrappers remain
  intact.
- `> settings:` — set active adapter/model configuration for subsequent procedure
  captures and prompt calls. Values are `name: value` lines; plain values are
  parsed as simple scalars (`true`, `false`, numbers) and backtick
  expressions are evaluated as Python for complex values. Kedi keeps the merged
  settings in the active profile, then filters them at adapter boundaries:
  Pydantic AI receives only supported `ModelSettings` keys, and LangChain receives
  its supported model settings. Agent harnesses receive their supported
  settings, such as `cwd`, `env`, and `timeout` for ACP. `cwd` is passed as
  the agent process working directory where supported, including ACP, Codex,
  and Claude. Claude enables the Claude Code built-in tool and system prompt
  presets by default; `> instructions:` is appended to the Claude Code preset so file
  tools remain part of the agent behavior. Non-interactive Claude runs default
  to `permission_mode: acceptEdits`, allowing those built-in file tools to
  complete; set `permission_mode` explicitly to override it. Set `tools`
  explicitly if you want a narrower Claude tool surface. Claude Code reads
  nothing of its own unless the program names it. Its settings files (with their
  hooks, plugins, MCP servers and logins), skills, agents, `CLAUDE.md` and
  `AGENTS.md` come with ``setting_sources: `["user", "project", "local"]` ``, or
  the ones of these you want; its memory of the directory comes with
  ``env: `{"CLAUDE_CODE_DISABLE_AUTO_MEMORY": "0"}` ``, and the connectors of a
  claude.ai account with ``env: `{"ENABLE_CLAUDEAI_MCP_SERVERS": "true"}` ``.
  Codex exposes its harness tools through its own `sandbox`, `approval_policy`,
  and `cwd` settings; its default sandbox is `workspace-write` so read/write
  harness tools are eligible unless narrowed by settings. Unknown setting names
  are parser/LSP errors.

  Accepted setting names per adapter (from `kedi.agent_profile.settings`):

  | Adapter | Settings |
  |---|---|
  | Kedi (every adapter) | `context_limit`, `early_fields`, `media_limit`, `realtime`, `request_retries`, `tool_reason`, `voice` |
  | Pydantic AI | `decision_boolean_threshold`, `decision_tool_call_threshold`, `extra_body`, `extra_headers`, `frequency_penalty`, `logit_bias`, `max_tokens`, `parallel_tool_calls`, `presence_penalty`, `response_cache`, `response_cache_ttl`, `seed`, `service_tier`, `stop_sequences`, `store`, `temperature`, `thinking`, `timeout`, `tool_choice`, `top_p` |
  | LangChain | `api_key`, `base_url`, `callbacks`, `configurable_fields`, `configurable_prefix`, `decision_boolean_threshold`, `decision_tool_call_threshold`, `disable_streaming`, `extra_body`, `extra_headers`, `frequency_penalty`, `logit_bias`, `max_retries`, `max_tokens`, `metadata`, `model_kwargs`, `organization`, `parallel_tool_calls`, `presence_penalty`, `rate_limiter`, `reasoning`, `reasoning_effort`, `response_cache`, `response_cache_ttl`, `seed`, `stop`, `stop_sequences`, `store`, `stream_usage`, `streaming`, `tags`, `temperature`, `timeout`, `tool_choice`, `top_p` |
  | Claude | `allowed_tools`, `cwd`, `disallowed_tools`, `env`, `fallback_model`, `max_budget_usd`, `max_turns`, `permission_mode`, `setting_sources`, `tools` |
  | Codex | `approval_policy`, `config`, `cwd`, `model_provider`, `personality`, `sandbox`, `service_tier`, `summary`, `timeout` |
  | ACP | `cwd`, `env`, `timeout` |

  `tool_reason` is a Kedi-owned approval setting for Pydantic AI and LangChain,
  accepting `enabled`, `disabled`, or a backtick Python boolean expression:

  ````kedi
  ```
  import os
  ```

  > settings:
      tool_reason: `os.getenv("TOOL_REASON_FOO_BAR") is not None`
  ````

  Use backticks when the setting value should be a real Python object instead
  of a string or simple scalar:

  ```kedi
  > settings:
      parallel_tool_calls: `False`
      stop_sequences: `["END", "DONE"]`
      extra_body: `{"mode": "json"}`
  ```

  OpenRouter's gateway-owned exact response cache is available as an explicit
  opt-in and is separate from prompt caching:

  ```kedi
  > settings:
      response_cache: true
      response_cache_ttl: 3600
  ```

  The settings are provider-neutral Kedi API names. The current implementation
  supports OpenRouter and translates them to `X-OpenRouter-Cache` and
  `X-OpenRouter-Cache-TTL`. The TTL is optional and must be between 1 and 86400
  seconds. The setting is rejected for non-OpenRouter models. It is disabled by
  default because replaying a cached assistant response that contains a tool
  call can cause the local tool to execute again; Kedi does not yet journal
  side-effecting tool results. This cache is owned by OpenRouter and should not
  be confused with the opt-in `cache=True` Python API cache.

  Cache efficiency must be evaluated from provider usage rather than hit ratio
  alone. Kedi telemetry records logical input, cache-read, cache-write,
  uncached-input and output tokens, plus provider-reported USD cost when the
  adapter exposes it. Cache-write tokens describe the cached portion of the
  logical input and are not an additional input-token category.

  CodeMode is an explicit Kedi-owned capability directive:

  ```kedi
  > adapter: pydantic
  > codemode: enabled
  ```

  The expanded form enables CodeMode and configures its bounded discovery and
  execution surface. `enabled` is optional in the block and defaults to `true`:

  ```kedi
  > codemode:
      preload_tools:
          lookup_release
          list_versions
      default_search_limit: 10
      max_search_limit: 50
      max_hydrated_tools: 64
      max_nested_calls: 64
      max_concurrent_calls: 8
      max_memory_bytes: 268435456
      max_feed_seconds: 60
      request_timeout: 60
  ```

  `preload_tools` accepts one exact exposed tool name or an indented list. Kedi
  resolves these names atomically before the first model request, hydrates their
  schemas into the run-local sandbox, and includes those schemas in the first
  CodeMode instruction. Preloading never executes a tool and does not expose
  its result. Unknown or ambiguous names, duplicate catalog names, and
  `max_hydrated_tools` overflow fail before model I/O without partially
  hydrating the run. Aliased tools use their exposed names. Preloaded tools
  count toward `max_hydrated_tools` and remain hydrated after a sandbox restart.
  The LSP warns when a static list exceeds five unique names by default; editor
  configuration may change this lint threshold without changing runtime limits.

  It replaces the model-facing application tool catalog with
  `search_tools`, `get_tool_schema`, and `execute_code`. Search returns only
  exact tool names and an opaque pagination cursor. Schema hydration makes
  selected tools callable inside a per-run Monty sandbox; only hydrated tools
  may execute. Each schema carries the tool's `callable_name`, the name sandbox
  code calls: invalid characters become `_`, a leading digit gets a `_` prefix,
  and a Python keyword or builtin name, or `asyncio`, gets a `_` suffix (`type`
  becomes `type_`), so every tool stays reachable and builtins keep working.
  Tool functions are async. A call whose coroutine is discarded or used as a
  value without `await` (a bare statement, subscripted, iterated, tested,
  formatted, or passed to a builtin) is rejected before any tool runs;
  assigning the call or passing it to `asyncio.gather` leaves it to be awaited
  later in the cell. So is a call assigned only to names the cell never reads,
  since no later cell can await it. A call the cell never awaited that is still
  running when the cell ends is cancelled, and the cell fails. Calls gathered this way overlap on every adapter: a synchronous tool
  body runs in a worker thread, so it does not block the others, while tools
  marked sequential still run one at a time. A sandbox error about a coroutine adds the `await` hint. The error of
  a snippet that fails names the calls that already ran in it, with their
  arguments, and those that were cancelled while they ran. The sandbox preserves Kedi argument validation, approval,
  required-tool tracking, tool telemetry, sequential constraints, and local
  MCP lifecycle behavior. Nested tool outputs remain outside model history
  while code filters or aggregates them. Only the final `execute_code` result
  crosses normal artifact admission.

  Monty language failures return captured standard output and the traceback
  message as separate fields, for example
  `{"output": "loaded 3 rows", "error": "AttributeError: ..."}`. Output emitted
  before the failure therefore remains available for recovery without being
  mixed into the traceback. Variables assigned before the failure remain in
  the run's sandbox. A final value with no JSON form, such as a class like
  `int`, is returned the same way, as a `TypeError` in `error`, so the model can
  correct it. Application-tool failures, approval denials, and Kedi
  execution limits remain failed tool calls rather than successful sandbox
  results.

  Some failures end the sandbox, which then restarts by itself: a cell stopped
  at `max_memory_bytes` or `max_feed_seconds`, a delivered tool result that
  pushes the worker over its memory ceiling, a worker crash, and
  `request_timeout`. The error ends with "The sandbox restarted, so the
  variables of earlier cells are gone", and the next cell starts empty. A tool
  call is awaited in the cell that makes it; awaiting its coroutine in a later
  cell ends the sandbox the same way.

  `max_tool_result_bytes` (default `256000`) and `max_total_tool_result_bytes`
  (default `1000000`) stand in for the memory ceiling, because a nested result
  takes several times its JSON size inside the sandbox. At the 256 MiB default
  one result of rows fits up to about 8.5 MB of JSON, and a session keeps about
  20 MB of rows across cells. A result over either limit is a result delivery
  error whose message names the setting to raise.

  A run budget, Kedi execution, or result delivery error raised while a cell
  runs ends the call on Pydantic AI, LangChain, Claude Agent SDK and Codex App
  Server. Code in the cell cannot catch it, and the model is not asked to
  continue.

  CodeMode is disabled by default. It supports Pydantic AI, LangChain, Claude
  Agent SDK, and Codex App Server. All four paths use
  the same control names, Monty subset, limits, approval composition, and
  artifact boundary. On a JSON-RPC bridge whose backend has a code mode of its
  own (its handshake declares `codemode {language}`), `> codemode: enabled`
  turns that one on instead: the run carries `codemode: true`, Kedi's tools
  reach the model only through the backend's code, and each call takes Kedi's
  hooks, approval and budgets. CodeMode settings are refused there. CodeMode requires inline Kedi approval resolution because
  a deferred approval cannot safely suspend and replay a partially executed
  snippet.

  Pydantic local `MCPToolset` tools, LangChain `MultiServerMCPClient` tools,
  and Claude-declared stdio/SSE/HTTP MCP tools are materialized into the
  CodeMode catalog. Pydantic provider-native MCP is rejected, and Codex MCP
  remains unsupported by that adapter. Claude and Codex keep their own
  filesystem, shell, and other harness control-plane tools native; CodeMode
  hides application tools, not the harness controls needed to operate them.
  `> codemode:` is lexical and may appear at top level, inside a profile, or
  inside a procedure. `> settings:` accepts only adapter/model settings and
  does not accept `codemode`. A name Kedi does not know is the selected adapter's
  to take: a package adapter or JSON-RPC bridge that declares it takes it, and any
  other adapter refuses it before the first model request. Where no package
  adapter or bridge can be selected (no `> import:`, no `> agent: rpc:`), the
  parser warns with `K-SETTING-KEY`.

  `submit_outputs: enabled` in the block has code fill typed captures (default
  `disabled`):

  ```kedi
  > codemode:
      submit_outputs: enabled
  >> Find order <order_id>. Summarize it as [summary: str] and give its lines as [lines: list[OrderLine]].
  [note] << Write a delivery note for <lines>.
  ```

  Templates with outputs and typed raw invokes (`[x: T] << ...`) in that scope
  run as CodeMode text turns with no structured output. Their prompt keeps its
  text and ends with the fields in Python notation, declared types as
  `TypedDict` classes. Code fills each field with
  `await submit_output_field(name, value)`, then calls `await finalize()`:

  ```python
  order = await get_order(order_id="ord_8Kq2Zp")
  await submit_output_field("lines", order["lines"])
  await submit_output_field("summary", f"{len(order['lines'])} lines")
  await finalize()
  ```

  - A submitted value is validated at once, as the model's answer for that field
    would be: its JSON form against the field's type, model fields, enums and
    media names. A rejected value raises a `ValueError` in the script with the
    reason, the field's type, and which fields are accepted and still missing.
  - An accepted field is final, and stays accepted across `execute_code` calls.
    Resubmitting it with an equal value returns "already accepted, unchanged";
    a different value raises. An unknown name raises and lists the fields.
  - `finalize()` returns `True` when every required field is filled and every
    tool the call captures (`[x @tool]`) has returned, and raises naming what is
    missing otherwise. When it returns `True`, the run ends
    after that cell, even if the cell later fails, with no further model
    request: Pydantic AI takes the run's output from the cell, LangChain ends
    the agent, Claude Agent SDK stops after the cell, and Codex App Server ends
    the turn once the cell's result is sent. A model that ends its turn without
    `finalize()` is done too; its final message is not the result.
  - With artifacts enabled, `await submit_output_field(name, artifact=ref_id)`
    fills a field from an artifact the run can see, such as a field an earlier
    turn recorded as an artifact or a cell result admitted as one. Kedi reads
    and validates it, so the value enters neither the sandbox nor the prompt,
    and the history keeps that reference. A call takes a value or `artifact=`,
    not both. The prompt names this form only where artifacts are enabled. A
    nested tool result over the sandbox's size limits is a result delivery
    error rather than a value: code in the cell cannot catch it, and its
    message names the `> codemode:` setting to raise.
  - A turn that ends with required fields missing gets a correction naming
    them, in the same conversation and sandbox, within the output retry limit:
    Pydantic AI's output retries (`retries={"output": n}`) and `output_retries`
    on LangChain, Claude Agent SDK and Codex App Server (default `1` on each).
    Past it, the call fails with `missing outputs: ...`. An optional field never
    submitted is `None`.
  - Both functions count toward `max_nested_calls`. Neither is a tool: they are
    not searched, hydrated, approved or retried, and a tool whose callable name
    is `submit_output_field` or `finalize` is refused.
  - With parallel execution, each field resolves when it is accepted, so work
    that needs only that field starts before the call ends. A call that fails
    after a field was accepted is not rerun; the fields not yet accepted carry
    its error.
  - With `> history: enabled`, each `execute_code` result lists the fields its
    cell submitted under `submitted`, so later turns see them: name, type and
    size, and the value under the artifact policy. A value under the artifact
    threshold is inline (`value`); a larger one is an artifact reference
    (`artifact`) that a later turn reads with the artifact tools; with
    artifacts disabled the entry holds a value of up to 1 KB, and only the type
    and size of a larger one. After a call to a `sensitive` tool an entry never
    shows its value. The conversation's stored turn holds the same entries. Only these copies are artifacts: the capture holds
    the native value. Without history, the cell result is unchanged.

  Plain text calls (`[reply] << ...`) are unchanged. A `Stream[...]`, speech or
  image capture in such a scope is refused. `submit_outputs` runs on Pydantic AI,
  LangChain, Claude Agent SDK and Codex App Server (adapter capability
  `codemode_submit_outputs`); other adapters refuse it before the first model
  request. It is set in a program or an agent profile; an adapter's own
  `codemode=` argument does not take it.

  `snapshots: enabled` in the block gives each sandbox an id that lasts
  (default `disabled`):

  ```kedi
  > history: enabled
  > codemode:
      snapshots: enabled
  ```

  - Every `execute_code` result is an object that names its sandbox as
    `snapshot_id`, next to the cell's `result`, `output` and `error`:
    `{"result": 200, "snapshot_id": "snap_3f2aQ0vLx1Yd"}`. The id is stable:
    running code in a sandbox changes its state, not its id.
  - `execute_code(code, snapshot_id=...)` continues that sandbox, with its
    variables and definitions in place. A call without `snapshot_id` always
    starts a new, empty sandbox. `restart=True` empties the named sandbox and
    keeps its id.
  - `execute_code(code, snapshot_id=..., fork=True)` runs the code in a copy of
    that sandbox. The copy gets a new id and the original stays as it was, so
    the model can try something it may abandon. A copy holds variables only: it
    does not undo what tools did, and it does not take back a submitted output
    field. `fork` needs `snapshot_id` and cannot be combined with `restart`.
  - A snapshot lasts for the conversation with `> history: enabled`, so a later
    turn continues it, and for the call otherwise. With `submit_outputs`, a
    missing-fields correction names the id of the last cell.
  - An unknown or expired id is an error that tells the model to call
    `execute_code` without one.
  - A tool failure inside a cell is a failed call with no result fields. The
    sandbox is saved all the same, and the failure's text names the
    `snapshot_id` to continue with.
  - Snapshots are held on the host as Monty's dump of the sandbox, saved after
    each cell. A conversation keeps its 8 most recently used ones, each up to
    16 MiB. A sandbox whose state is larger is not saved: it stays the run's
    sandbox, as without snapshots, and its result carries a `snapshot_note`
    next to its `snapshot_id`. That id continues it in the same run only; it
    cannot be forked, and starting or continuing another sandbox ends it.
  - After a failure that ends the sandbox, the snapshot is back at the state
    its last cell left, and the error says so.
  - A snapshot is bound to the `max_memory_bytes` and `max_feed_seconds` it was
    saved under: a run under other limits cannot continue it, and the snapshot
    stays for a run under its own. Closing a conversation frees its snapshots,
    and a subagent child keeps its sandboxes in a store of its own run.
  - A conversation checkpoint holds the most recently used snapshots whose
    states fit 8 MiB together, so a restored conversation continues them; the
    others expire. This covers the A2A session store and interactive session
    snapshots. A portable session snapshot restores them only when it is loaded
    as trusted (`trusted=True`, `--trust-snapshot`), because Monty does not
    authenticate a dump; otherwise their ids are expired. A portable snapshot
    exists only for a conversation without artifact history, and a cell of a
    program with application tools leaves it: such a session is dumped in the
    Python format. A checkpoint with no room left for them leaves them out
    rather than fail.
  - With `snapshots` disabled, `execute_code` keeps its schema, its results and
    the run's one implicit sandbox.

  `snapshots` runs on Pydantic AI, LangChain, Claude Agent SDK and Codex App
  Server.

  ACP always requires an explicit stdio command, either in a
  `> agent: acp:` body or through `ACPAdapter(command=...)`. Kedi does not resolve
  ACP commands from CLI options or environment variables.

  A2A leaves model selection, tools, MCP, CodeMode, approvals, and execution
  policy to the remote agent. Plain HTTP is accepted only for loopback
  endpoints; remote endpoints require HTTPS and cannot contain credentials,
  query strings, or fragments. Generic peers provide raw text. Typed template
  output requires the peer to advertise Kedi's versioned structured-output
  extension. Local observation timeouts do not cancel remote work. Serving an
  exported profile with `kedi a2a serve --state-dir PATH` opts into single-process
  persistent task results and committed sessions; without it, state is in memory.
  Restart marks admitted but unfinished tasks failed with `server_interrupted`
  metadata and never replays their model or tool effects automatically. Native
  history checkpoints are supported for Pydantic AI and LangChain profiles.
  Artifact-producing tools and artifact readers are bound to the remote session's
  own store, not the shared compiled program. Durable sessions checkpoint that
  store and rebind their tools after restoration; separate sessions cannot use
  each other's artifact references.
  A failed checkpoint write rolls back both the database transaction and the
  SDK's in-memory task view. A transient storage failure can therefore become a
  failed task without waiting for a client timeout. If storage remains unwritable,
  no durable failure update can be promised: the operation errors, and restart
  reconciliation marks the unfinished task interrupted once storage is writable.
  Neither path automatically repeats model or tool effects.
- Multiline `> instructions:` bodies are newline-joined like `>>` blocks, but they
  are read-only: literal text, `<name>` substitutions, and inline Python
  substitutions such as ``<`args.name`>`` are allowed; LLM outputs and procedure
  calls are not. Use `<``>` when the instruction text needs to mention a
  literal code fence marker.
- `> profile: name:` — define a reusable profile with nested `> agent:`,
  `> adapter:`, `> model:`, `> effort:`, `> approval:`, `> instructions:`,
  `> settings:`, `> requires:`, `> budget:`, `> mcp:`, `> output:`, `> subagent:`,
  `> workflow:`, and/or `> use:`
  members. A profile that delegates may also set `> max_agents: N`.
- Profile docstrings: if the first statement inside a profile body is a block
  comment, its body becomes profile documentation and is shown in editor hovers.
  A block comment after any other profile statement remains a normal comment.
- Profiles merge when applied: later members override earlier ones of the same kind.
- Adapter selection follows normal lexical scoping. A direct source directive in
  the current scope overrides an active profile, which overrides CLI defaults.
  Sequential `> agent:` and `> adapter:` directives replace the active backend
  for following calls; CLI/environment defaults do not lock that selection.
  Nested scopes restore the outer selection on exit, and procedures retain their
  definition-site selection. A declarative profile may contain only one selection
  kind, not both.
  `> adapter:` selects direct mode on a framework; `> agent:` selects agent mode
  on a framework or a harness.
- Switching between frameworks preserves an explicit `> model:` or, when absent,
  the initial framework's string model ID. The destination must support that ID;
  framework-specific Python model objects are not converted. An implicit
  framework model is not transferred to a harness. Explicit model directives
  remain in scope, so set a harness-compatible model when changing backend kinds.
- Editor diagnostics use adapter capability metadata. An explicit
  `> requires:` mismatch is an error. If the selected adapter
  does not currently support structured template outputs, the LSP reports an
  error on the relevant output field and the adapter raises when that template
  runs. `> use:` tool registration and `> mcp:` servers remain capability
  warnings: when an adapter later advertises support for that feature, the same
  Kedi code stops warning without syntax changes.

### Model fallback

`> fallback:` supplies ordered alternatives to the effective primary model for
Pydantic AI and LangChain. It is independent of `> model:`: the primary may come
from an enclosing scope, an applied profile, Python configuration, or the
environment. No immediately preceding model directive is required.

```kedi
> adapter: pydantic
> model: openai/gpt-6-luna
> fallback: openai/gpt-6.1-sol

>> The capital of Turkey is [capital: str].
= <capital>
```

Use a block for multiple alternatives, in attempt order:

```kedi
> fallback:
    openai/gpt-6.1-sol
    openai/gpt-6-luna
```

Entries are model IDs, not profiles, agents, or adapters. A whole backtick
expression may return a nonempty model ID or a list/tuple of nonempty model IDs;
block entries follow the same rule. Invalid computed values fail before model
I/O rather than being coerced to strings. An unresolved primary is an error;
the first alternative never becomes an implicit primary.

Fallback declarations work at top level, inside procedures, and in profiles,
including conditional profile members and subagent profiles. Each declaration
replaces the effective list instead of appending. Procedures capture the list
at their definition site; local overrides leave the caller unchanged. Changing
`> model:` later changes only the primary, not the fallback list. Omitting the
member inherits; ``> fallback: `[]` `` explicitly clears the chain. There is no
generic `none`/null reset literal. Capabilities cannot own fallback selection,
even through an unselected conditional member. Harness adapters and other
unsupported adapters reject fallback configuration rather than ignoring it.

Each candidate gets the active `request_retries` policy (two additional attempts
by default) for HTTP 408, 429, and 5xx failures and connection failures before advancing to the next
candidate. An excessive `Retry-After` prevents another early attempt against that
candidate; another configured candidate may still run within the shared limits.
Authentication, refusals, argument/output validation, tool-body errors, budget
exhaustion, and cancellation do not trigger fallback. Exhausting the chain
propagates a terminal failure with attempt context, not an empty result.

Every provider attempt must pass admission and spends the same request budget;
usage limits and deadlines are shared. Changing models does not restart a
template, agent, child, or program, replay completed tools or approvals, or consume
another child-start slot. Only stream-opening failures can recover: partially
delivered output is never replayed or combined with another model's stream.

Model changes preserve portable history and completed tool results, not stale
provider-specific response IDs, server conversation IDs, or incompatible cache
settings. A model's reasoning stays with the provider that wrote it: on LangChain the next
model goes on without it, and Kedi warns. The model that wrote it still gets it back when its
turn comes again. History-processor continuation resets remain in effect. Incompatible
server-owned state, output/tool/media contracts, or explicit model settings must
fail rather than silently degrade requirements. Selection is invocation-local
and does not change concurrent calls' primary models. See
[Model Request Retries](MODEL_REQUEST_RETRIES.md) for retry delays, SDK retry
composition, admission, and native fallback integration.

### Run budgets

```kedi
> budget:
    request_limit: 10
    tool_attempt_limit: 20
    input_token_limit: 500000
```

Each field is optional, but at least one is required. Values are nonnegative
integers; `0` prohibits new operations of that kind. A request is counted at
each actual model generation, including tool-loop and output-repair turns.
An attempt is counted when a Kedi-managed tool body starts; each body retry
counts again. Argument validation and approval denial do not consume attempts.
Nested procedure and subagent budgets add ceilings without resetting or
relaxing ancestor ceilings. A `> budget:` that a block sets after some of its requests counts
those requests too: `request_limit: 1` below the first ask leaves no room for a second. Budgets do not intercept arbitrary provider calls
made directly from embedded Python or unobservable remote tool executions.
Fallback model generations are charged separately. With a finite request limit,
provider SDK retries must be disabled (`max_retries=0`); an enabled or opaque
provider retry policy is rejected before generation rather than undercounted.
Kedi disables them on every model it builds from an ID (`> model:`,
`> fallback:`); a native model passed in from Python needs `max_retries=0`.
CodeMode control calls do not count as application tool attempts; each nested
application body and each of its retries counts once on both framework adapters.

`input_token_limit` bounds the input tokens that the requests read, without those the
provider had cached. What a request reads is known once it was answered: requests go out
while tokens are left, and the one that crosses the limit is the last. A failed request
counts nothing. Where a provider does not say how many tokens a request read, the next
request is refused. Pydantic AI and LangChain keep this limit; another adapter refuses it.

#### Ceilings without a budget

A program without a `> budget:` has ceilings of Kedi's own. They stop a call that never
ends, and each call has them for itself: a loop over a thousand rows makes a thousand
requests.

- One `<<` or `>>` may make 128 model requests and read 1,000,000 uncached input tokens,
  with all that its tools ask.
- One run of an agent may make 50 of these requests.
- One run of a subagent, and one task of a program served with `kedi a2a serve`, may make
  8 requests and 16 tool calls.

A `request_limit`, a `tool_attempt_limit` or an `input_token_limit` that is in force, higher
or lower, stands in for the ceilings of its kind. One in a subagent's own profile is in force
for that subagent only: the `<<` that started it still counts its requests among its 128. A
served program runs no top-level statement, so its budget belongs in the exported profile.
The limits a Python host gives subagents (`SubagentUsageLimits`) hold next to a budget.

#### Request size ceiling

Before each model request, Kedi estimates its size and rejects a request that
would not fit the model's context window, without sending it. The estimate is
deliberately conservative: text counts one token per byte, which is three to
four times the real count for English text. A request is admitted while the
estimate stays within 85% of the context window minus a 16,384-token output
reserve.

On Pydantic AI and LangChain the window is the model's own when Kedi knows it:
a LangChain model's profile names it, and for a Pydantic AI model Kedi reads it
from genai-prices, the price data Pydantic AI already uses. Claude Opus 5.5,
Sonnet 5.5 and Haiku 5.5 have 1,000,000 tokens. For a model Kedi does not know,
including one behind a provider prefix genai-prices does not list (such as
`codex/`), the window is 200,000 tokens: 153,616 estimated tokens, about 150 KB
of prompt, history and tool definitions.

`context_limit` in `> settings:` sets the window in tokens for the requests in
its scope (at least 32,768), over the model's known window. Set it to the
model's real context window when Kedi does not know it, to send larger
documents or longer histories:

```kedi
> settings:
    context_limit: 1000000

>> Summarize <<report>> as [summary: str].
```

The setting is not sent to the model provider and does not change the
provider's own limit.

### Subagents

The subagent surface is available with the Pydantic AI, Claude Agent SDK,
Codex App Server, and LangChain adapters. A profile may expose other
profiles as direct children:

```kedi
~ResearchReport(summary: str, sources: list[str])

> profile: researcher:
    ###
    Investigates one focused question and reports its findings.
    ###
    > agent: pydantic
    > model: openrouter/google/gemini-3-flash-preview
    > instructions: Inspect the evidence before answering.
    > output: ResearchReport
    > use: web_search

> profile: coordinator:
    > agent: pydantic
    > subagent: researcher
    > max_agents: 5

> use: coordinator
[answer] << Delegate the research task, inspect its result, and answer briefly.
= <answer>
```

`> subagent: researcher` registers a `delegate_task` tool for `coordinator`.
The parent may delegate only to profiles named directly in its own body.
Forward references are supported, while unknown profiles and cyclic profile
graphs are rejected.

A child profile that names neither `> model:` nor `> agent:` runs on its
caller's model and agent, with the caller's `> effort:`, `> settings:` and
`> fallback:`. An effort, a setting or a fallback of its own replaces the
caller's. `tool_choice` is about the caller's own tools and stays with the
caller. A child that names a model or an agent takes none of these, and neither
does the child of an A2A agent.

A child profile may declare a default structured result type with
`> output: Type`. Kedi accepts the same native type expressions used by fields
and procedure signatures, including generic and custom types. When
`delegate_task` or a dynamic child call omits `final_schema`, Kedi converts the
profile output type to JSON Schema and returns the validated value in
`final_result`. An explicit `final_schema` takes precedence. If neither is
present, the child keeps the text-only `task_summary` behavior.

All three schema sources (explicit `final_schema`, profile `> output:`, and task
captures) support document-local JSON Pointer references such as
`#/$defs/Person`. Kedi expands them before wrapping the child result, preserving
nested model, list, union, and repeated-definition constraints without mutating
the input schema. External references, `$id`, dynamic references, unresolved
targets, and recursive expansion are rejected. The 32 KiB size and nesting-depth
16 limits apply to both the source schema and its expanded form.

#### Native task and await

`> task` admits a direct child immediately, without a coordinator model call.
Its body is exactly one ordinary `>>` template block; same-indent continuation
rows belong to that block. A second `>>` is an error. Explicit `<inputs>` are
rendered once when the task starts; parent variables and conversation history
are not implicitly sent to the child. `<<x>>` in the task prompt attaches media to the
child's first request; the child's adapter must take media input, which `> task` checks
before the child starts and the editor reports statically. A restarted or interrupted child
keeps them in its session; a continued conversation on an adapter without native resume
(LangChain, Codex, ACP) replays earlier turns as text, without their media.

```kedi
> profile: reviewer:
    > agent: pydantic
    > instructions: Review only the supplied change.

> profile: summarizer:
    > agent: pydantic

> profile: coordinator:
    > agent: pydantic
    > subagent: reviewer
    > subagent: summarizer
    > max_agents: 2

> use: coordinator

[change] = Add an export endpoint with unit tests but no integration coverage.

> task [review_job]: reviewer:
    >> The main issue in <change> is [issue: str].
    The recommended fix is [recommendation: str].

> task [summary_job]: summarizer:
    >> Summarize <change>.

> await [review]: review_job
> await [summary]: summary_job
= <`review.output.recommendation`>
```

Both children may run before the first await. A `> task` that would exceed the
subagent concurrency limit (four running children by default) waits at its
statement for a running child to finish, so a fan-out larger than the limit
runs in waves within the invocation deadline. `> max_agents` still bounds the
total number of starts. Model-driven `delegate_task` calls and Python
`runtime.subagents(...).start()` calls are not queued: they are rejected at the
limit, and a model sees the rejection as its tool result. `> await [result]: job` blocks at
that statement and binds a `SubagentResult`. `> await: job` also blocks and
propagates errors but creates no binding. Repeated awaits return the same
result without starting another child. `SubagentResult` exposes `output`,
`task_summary`, `run_id`, and `subagent` as attributes. Task captures define
a validated result model with attribute-accessible fields; they do not bind
names in the parent. Do not combine task captures with the child's `> output:`
declaration. Without task
captures, the child's `> output:` applies; without either schema, `output` is
`None` and the response is in `task_summary`.

Task handles belong to one invocation. Unawaited work is cancelled and the
invocation fails closed; a child failure, timeout, or schema error raises at
await, including binderless await. Pydantic AI, LangChain, Claude, Codex, and
A2A adapters support background tasks.
Python callers can use the same coordinator without model-generated delegation:

```python
async with runtime.subagents(parent="coordinator") as agents:
    job = await agents.start("reviewer", task=change)
    result = await job.wait()
    print(result.output)
```

A child failure or cancellation observed and handled at `wait()` is not raised
again on scope exit. The admitted call still consumes invocation budget.
Cancelling a waiter while its child is still running does not observe or cancel
that child; the unawaited-work rule remains in effect.

#### Live Task Input and Redirection

`> send` queues additional input for a running task without cancelling its active
model request or tool. `> interrupt` atomically requests interruption and supplies
the updated task. Both keep the same task handle and output contract:

```kedi
> task [review_job]: reviewer:
    >> The security concerns in <change> are [concerns: list[str]].

> send: review_job:
    >> Include the migration evidence from <migration_notes>.

> interrupt: review_job:
    >> The user changed the scope. Review only authentication and authorization.

> await [review]: review_job
> show: <`review.output.concerns`>
```

The input body contains exactly one `>>` template, optionally continued on later
lines. Inputs are rendered once when sent. Output captures, nested directives,
and a second template are parse errors. A rejected input raises at the directive.
Task input cannot change the child's profile, tools, model, permissions, or schema.

Python task handles expose `await job.send(message, interrupt=False)`. It returns
an `InputReceipt` with `message_id`, `target_id`, `revision`, `status`, and `reason`.
Status is `queued`, `interrupt_requested`, or `rejected`. Admission is not proof
of delivery or understanding. Finished tasks reject input rather than restarting.

Pydantic AI (with native enqueue support), LangChain, Codex, and Claude support
this input contract. A2A and ACP do not currently support live task input.
Interruption preserves native conversation state, completed tool results, and
cumulative usage. It does not consume a new delegation slot or reset a deadline.
The old attempt must stop before replacement work starts; non-quiescent tools
produce a cleanup error instead of overlapping attempts.

Input delivery is confirmed only after request-budget admission, not when a
prompt is assembled. A request rejected by native usage limits or Kedi's run
budget leaves its input undelivered. Requests started before interruption remain
charged, and caller-supplied cumulative usage is retained across continuations.
Delivery does not imply a successful response or model comprehension.

Models use `send_subagent_input(task_id, message, interrupt=False)` for their own
direct children, and children use `send_parent_message(message)` to report to
their direct parent. Routing and sender identity are runtime-owned: the text a
model reads begins with who sent it, the parent agent (whose message is part of
the child's task) or a subagent. A parent model receives updates at its next
input boundary. Its `wait_subagent` tool may
wake with `status="running"` and `input_available=true`; this is not a final child
result. Native `> await` and Python `job.wait()` remain terminal-only waits.
A Python owner can explicitly await `agents.receive_messages()` without an
implicit parent model request. Input queues are bounded by count and UTF-8 bytes;
overflow is rejected without evicting accepted messages.

#### Concurrent Result Processing

`> task_group:` registers all of its awaits before waiting. Each optional
`> process:` belongs to the immediately preceding await and runs when that
child is ready and the execution engine has capacity:

```kedi
> task_group:
    > await [review]: review_job
    > process:
        >> The action for <`review.output.recommendation`> is [action: str].
        > show: <action>
    > await [summary]: summary_job
    > process:
        > show: <`summary.task_summary`>
```

The second process may start before the first child finishes. Waiters use
completion notifications rather than occupying engine workers. Processing
concurrency is bounded by the existing engine; a sequential engine admits one
ready body at a time. Nested groups also work with one engine worker.

Each arm has a private lexical scope. Its result binder, local values, types,
and procedures do not escape or become visible in sibling arms. Processing
inherits the parent's active agent configuration and budget lineage, not the
child's profile. Explicit mutation of shared Python objects or outer bindings
is not transactional; synchronize shared mutations when necessary.

The group joins all children, process bodies, scheduled model work, and owned
descendants before the following statement executes. A failure cancels queued
work and owned children and drains running work before propagating the original
error. Synchronous Python already running cannot be forcibly interrupted or
rolled back. Descendants started inside a process must be awaited there.

Direct `=` returns in a process, including its nested control-flow blocks,
are parse errors. Procedures declared or called inside it retain their own
normal return semantics. A group never chooses the enclosing return value.
Use `> show:` for display. Bare awaits without a process are valid; an orphan
or duplicate process clause is not.

#### Dynamic Workflows

Subagent orchestration has three profile-level modes. Omitting `> workflow:` is
equivalent to `> workflow: delegate` and preserves the delegation and lifecycle
tools described below. `> workflow: blocking` keeps only a synchronous
`delegate_task`: it has no `background` argument and no continuation, wait,
cancel, status or live-input tools, and its children get no channel back to it.
It suits fan-out work that needs none of those controls and leaves their schemas
out of every request. `> workflow: dynamic` instead exposes one sequential
`run_workflow(code: str)` tool, and likewise no live-input tools. The parent must call it
before it answers: an answer without a `run_workflow` call is sent back once with "Call
required tool run_workflow and use its result before you answer.", and a second such
answer fails the call with `RequiredToolCallError`.

`> workflow:` also takes a block of two sub-directives. `> mode:` holds the mode
above, and `> tools:` chooses which control tools a delegate-mode model sees besides
`delegate_task`, which is always offered:

```kedi
> profile: coordinator:
    > agent: pydantic
    > subagent: researcher
    > workflow:
        > mode: delegate
        > tools:
            wait_subagent
            cancel_subagent
```

`tools` lists any of `continue_subagent`, `wait_subagent`, `cancel_subagent`,
`subagent_status` and `send_subagent_input`, one per line or a single name on the
`> tools:` line; `tools: all` is the default. Omitting `> mode:` means `delegate`.
`delegate_task` offers `background` only when `wait_subagent` is listed, so the
result can be awaited, and `cancel_subagent` and `subagent_status` require
`wait_subagent`. Children can message the parent only when `send_subagent_input`
is offered. `mode` and `tools` are one setting: a later `> workflow:` replaces both.
`tools` is an error with `mode: blocking` or `mode: dynamic`, which offer no
control tools to choose from; remove `tools` or use `mode: delegate`.

Direct children can be declared with `> subagent:` or contributed through a
capability used by the profile. A deferred capability's children stay unavailable
until it is loaded. A dynamic profile with no resolved direct child is rejected
before inference.

```kedi
> profile: coordinator:
    > agent: pydantic
    > subagent: researcher
    > subagent: reviewer
    > workflow: dynamic
    > max_agents: 8
```

The parent model writes restricted Python orchestration code for that tool.
Each direct child is available in the code as an async keyword-only function:

```python
import asyncio

research, review = await asyncio.gather(
    researcher(task="Collect evidence for the claim."),
    reviewer(task="List the acceptance criteria."),
)
{
    "research": research["task_summary"],
    "review": review["task_summary"],
}
```

The last expression becomes the workflow result. A child call returns
`run_id`, `subagent`, `task_summary`, and `final_result`. Passing a validated
JSON Schema as `final_schema` populates `final_result`; otherwise the raw child
response is carried by `task_summary`. Independent calls may use
`asyncio.gather`, while ordinary `await` preserves sequential dependencies.

Dynamic code runs in Monty, not host Python. It cannot access Kedi runtime
objects, adapters, credentials, environment variables, the filesystem,
network, processes, or arbitrary imports. Real child work still passes through
the normal coordinator, so profile isolation, model/tool resolution, approval
ceilings, cwd/sandbox limits, usage accounting, cancellation, concurrency, and
ancestor budgets are identical to delegate mode. Dynamic workflows cannot
nest. A child may still use ordinary delegation within the existing depth and
budget ceilings.

Syntax and type errors happen before a child starts. A child failure appears to
the workflow as a sanitized `RuntimeError`, which the generated code may catch
and recover from. Completed identical calls are retained in a bounded retry
salvage table so a corrected workflow does not pay for the same successful
child twice. Exhausting `max_agents` returns a terminal structured error;
canceling `run_workflow` cancels and joins every owned child before returning.
Workflow output and printed diagnostics are bounded, and only JSON-safe values
cross the Monty boundary.

`> max_agents: N` limits how many descendant subagent invocations one
invocation of that profile may start. Repeated calls to the same child count
separately, failed or cancelled calls still consume budget, and rejected calls
do not. Nested descendants consume both their immediate parent's budget and
every active ancestor budget. Kedi also applies a hard runtime ceiling of 100
descendant starts per profile invocation.

Each `delegate_task` call starts a fresh child conversation. The child uses its
own model, system instructions, tools, MCP servers, skills, and approval
policy; parent tools and local variables do not leak into it. The parent must
include all required context in the delegated `task`.

The generated tool accepts:

- `subagent`: one of the direct child profile names,
- `task`: a self-contained instruction,
- `final_schema`: an optional JSON Schema for a validated structured result;
  when omitted, the selected child profile's `> output:` type is used.
- `background`: when supported by the active adapter, start the child without
  blocking and return a run handle.

Without an explicit or profile-derived schema, the child runs through the raw
text `invoke` seam. With either schema source, Kedi asks for a short
`task_summary` plus the schema-conforming result and validates the response
again before returning it. The tool result
always includes `run_id`, `subagent`, `task_summary`, and `final_result`.

Any failure of a subagent tool is returned to the calling model as a tool error
instead of ending the run: malformed arguments (reported against the tool's
schema), a child failure, or a child exceeding its usage limits. The model can
correct the call or give up. Run budgets and cancellation still end the run.

In delegate mode, every subagent-capable adapter also exposes
`continue_subagent`. It accepts a
completed `run_id`, a new `task`, and an optional `final_schema`, then creates
a new run in the same bounded child conversation. Only the latest completed
run may be continued, the calling profile must own that conversation, and one
conversation may contain at most eight completed turns. Native adapter resume
state is used when available; otherwise Kedi supplies the child with bounded,
verified prior results.

Pydantic AI, Claude, Codex, and LangChain profiles also expose
`wait_subagent`, `cancel_subagent`, and `subagent_status`. A background child
must be observed with `wait_subagent` before the parent returns; fail-closed
profiles reject unobserved work and unrecovered failures. A delegation refused
because the parent already spent its `max_agents` invocations needs no
recovery: it never started, and no retry in that invocation could start it. Runtime timeouts start when the child starts,
not when it is first waited. Completed results may be waited more than once,
and cancellation is idempotent.

Cancelling a foreground `delegate_task` or `continue_subagent` call also
requests cancellation of its child and waits up to the cleanup deadline.
Repeated cancellation does not skip that wait. If cleanup cannot be confirmed,
the run remains unresolved rather than being reported as safely stopped.
Cancelling an observer of an explicitly background child does not cancel that
child. Cancelling one deduplicated workflow follower likewise leaves the shared
child available to its other callers.

Live background tasks are process-local and runtime-owned. Old terminal
handles may expire after bounded retention.

Python callers may opt into restart persistence with
`compile_program(..., subagent_state_path=...)` or
`KediRuntime(..., subagent_state_path=...)`. Kedi stores terminal run records,
validated results, bounded conversation turns, and serializable native resume
state in a versioned owner-only JSON file. Completed results and continuations
then survive a process restart. A run that was still pending or running when
the process stopped is restored as failed with `InterruptedError`; Kedi does
not claim to resume an in-flight provider request.

Adapters without child-execution support reject subagent delegation through
capability validation instead of silently ignoring it. Child execution uses
the same Kedi contract across supported adapters: isolated profile state,
scoped tools and approvals, generic usage limits, raw `invoke` output, and
schema-validated structured output.

### `> mcp:` semantics

Use `> mcp:` to load tools from an MCP server for the active agent scope:

```kedi
> mcp:
    transport: stdio
    command: vsh
    args: `["run", "--mcp"]`
    env: `{}`
```

String fields can be plain Kedi strings or inline Python expressions:

```kedi
> mcp:
    transport: `os.getenv("MCP_TRANSPORT")`
    command: `os.getenv("STDIO_COMMAND")`
    url: https://example.com/mcp
```

- `transport` must be `stdio`, `sse`, `http`, or `streamable-http`. If omitted
  and `command` is present, Kedi treats the directive as `stdio`. `http` is an
  alias for `streamable-http`; both use the same streamable HTTP transport.
- `stdio` servers require `command`; `args` must evaluate to a list of strings
  and `env` must evaluate to a string dictionary when present.
- `http` / `streamable-http` and `sse` servers require `url`; `headers` must
  evaluate to a string dictionary when present.
- MCP directives follow the same scoping model as `> model:` and `> instructions:`:
  top-level directives are captured by following procedures, profile members
  are applied when the profile is used, and procedure-body directives affect
  following prompt calls in that procedure.

### `> use:` semantics

`> use: name` takes a Kedi procedure, a Python function or callable object, a profile,
or a capability. A class is callable but is not a tool: `> use:` refuses one by name,
in a file, in the editor's hover and in a notebook.

Procedures may declare model-facing tool metadata before executable body
statements. A leading procedure docstring may appear before this declaration:

```kedi
@read_release(version: str) -> str:
    ###
    Read one release from the local index.
    ###
    > tool:
        name: lookup_release
        description: Read notes for one exact release version.
        risk: read_only
        retries: 2
        retry_on:
            TimeoutError
            ConnectionError
    = `release_index[version]`

> use: read_release
```

`name` changes only the exposed tool name; the source procedure remains
`read_release`. `description` overrides the model-facing description while the
procedure docstring remains available to introspection. `risk` is one of
`read_only`, `mutating`, or `sensitive` and defaults to `mutating`. `retries`
is a nonnegative integer and means that at most `retries + 1` body attempts are
made. `retry_on` is an indented list of visible `Exception` class names; when
omitted, ordinary `Exception` failures are eligible.
Exception classes are resolved when the procedure is defined. Rebinding an
exception name later cannot change that procedure's retry policy.

Retries cover only failures raised while the procedure body executes. Argument
validation, approval, hooks, result validation, cancellation,
`KeyboardInterrupt`, and `SystemExit` are never retried. Each native retry
receives a fresh copy of the validated arguments, so mutations from a failed
attempt do not leak into the next one. Only one `> tool:` declaration is
allowed per procedure.

When the last attempt raises `ValueError`, `LookupError` or `OSError` (a rejected
argument, a missing record, a timeout), the calling model receives the exception's
message as a tool error and can correct its arguments or continue without the result;
the framework's tool retry limit and the run budget bound how often. Any other
exception, such as `TypeError` or `RuntimeError`, ends the run.

Single-line form:

```kedi
> use: foo
> use: `web_fetch`
```

1. If a procedure named `foo` exists, register it as an **agent tool** for the
   current indentation block.
2. Otherwise merge the agent profile named `foo`.
Backticks on the single-line form are accepted for symmetry with `> model:`.

Multiline form always lists tools (never profiles):

```kedi
> use:
    web_browse
    `web_fetch`
```

Each entry names a Kedi procedure to expose as an agent tool. Backtick entries
are accepted for symmetry with `> model:`.

### One-file skills

Skills are opt-in instructions stored as one plain file per skill:

```text
.agents/skills/<skill-name>/SKILL.md
```

Enable them at top level, in a procedure, or in a profile:

```kedi
> skills: enabled
```

Use the expanded form to configure discovery:

```kedi
> skills:
    enabled: true
    cwd: workspace
    max_skills: 40
    include_registry: true
    include_all: false
    exclude_paths: `["~/.agents/skills"]`
```

Fields:

| Field | Default | Meaning |
| --- | --- | --- |
| `enabled` | required in expanded form | Enables or disables inherited skill discovery. |
| `cwd` | program source directory | Base directory used for the project-local `.agents/skills` source. Relative paths resolve from the program source directory. |
| `max_skills` | `20` | Maximum number of skill names exposed by this scope; valid range is 1 through 100. |
| `include_registry` | `true` | Includes `$KEDI_HOME/registry/skills` (normally `~/.kedi/registry/skills`). |
| `include_all` | `false` | When false, use the first source containing valid skills. When true, merge all sources while retaining precedence for duplicate names. |
| `exclude_paths` | `[]` | Files or directories excluded after `~` and relative-path resolution. Use an inline Python list. |

Sources are considered in this order:

1. `$KEDI_HOME/registry/skills`;
2. `<cwd>/.agents/skills`;
3. `~/.agents/skills`.

With `include_all: true`, names are merged and sorted for deterministic listing.
If the same name exists in more than one source, `read_skill` reads the copy
from the highest-priority source. `include_registry: false` removes only the
first source. `exclude_paths` can remove an entire source or one skill path.

This registers two read-only agent tools:

- `list_skills(all: bool = false, limit: int = 20)` returns available skill
  identifiers in deterministic order. Source merging is controlled by
  `include_all`; the `all` argument is retained for API compatibility.
- `read_skill(skill_name: str)` returns the exact UTF-8 `SKILL.md` content for
  one listed identifier.

Names outside the active scope's deterministic `max_skills` set cannot be read
by guessing their identifiers.

Skill instructions are never inserted into the model context automatically.
The agent must first list relevant skills, then explicitly read the one it
needs. Skill names are limited to one directory name; path traversal, absolute
paths, symlink escapes, and files larger than 256 KiB are rejected.

`> use:` remains exclusively a procedure-tool or profile-selection directive.
It does not enable skills. A real procedure or profile named `skills` retains
normal `> use: skills` behavior.

Install a local or GitHub-hosted one-file skill into the user Kedi registry:

```bash
kedi skills add --path ~/my-skill
kedi skills add --repo owner/skill-repository
```

The source directory or repository must contain `SKILL.md` at its root. Kedi
copies only that file into `~/.kedi/registry/skills/<name>/SKILL.md`. Repository
input is the credential-free `OWNER/REPOSITORY` form and records the checked-out
commit. Installation never writes into the current project.

### Large values and artifacts

Artifacts keep large generated fields and tool results out of model prompts
without changing their native Kedi or Python value. Agent mode enables them by
default; direct mode rejects an enabled policy and accepts `artifacts=False`.
Configure them at top level, inside a procedure, or in a profile.

The artifact contract is attached statically: when the adapter supports it, every
model request of an enabled profile carries the artifact tools and their
instructions, whether or not any value is ever large, so the prompt prefix stays
stable for caching. That costs on the order of a thousand input tokens per
request. A profile that never produces large values, for example a short-lived
subagent that reads small files, can drop it with an `> artifacts:` block whose
only entry is `enabled: false`.
Keep it enabled wherever a tool may return a large result, because a disabled
profile sends that result to the model in full.

```kedi
> artifacts:
    query_artifacts: disabled
    store: memory
    threshold: 100kb
    ttl: 1h
    idle_ttl: none
    preview_chars: 1200
    read_max_chars: 4000
    session_quota: 256mb
    max_artifacts: 128
    cleanup_interval: 1m
```

Artifact fields and defaults:

| Field | Default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Enables artifact conversion in the current agent scope. |
| `query_artifacts` | `disabled` | Enables bounded lexical retrieval with the `query_artifact` tool. |
| `exclude_tools` | `[]` | Exact exposed tool names exempt from automatic result conversion; inline size limits still apply. Lists require a backtick Python expression; a plain list is a parse error. |
| `store` | `memory` | Uses the process-local `memory` store or the bounded `file` store. |
| `path` | `.kedi/artifacts` | File-store root. It is ignored by the memory store. |
| `threshold` | `100kb` | Minimum serialized byte size converted into an artifact. |
| `ttl` | `1h` | Fixed lifetime measured from artifact creation. |
| `idle_ttl` | `none` | Optional lifetime measured from the last successful read. |
| `preview_chars` | `1200` | Maximum model-visible preview length. |
| `read_max_chars` | `4000` | Hard maximum returned by one `read_artifact` call. |
| `session_quota` | `256mb` | Maximum active payload bytes owned by one session. |
| `max_artifacts` | `128` | Maximum active artifact records owned by one session. |
| `cleanup_interval` | `1m` | Background and lazy expiry-check interval. |

Byte fields accept `b`, `kb`, `mb`, `gb`, `kib`, `mib`, and `gib`. Duration
fields accept `ms`, `s`, `m`, `h`, and `d`. Inline Python is supported where a
runtime value is needed:

```kedi
> artifacts:
    enabled: true
    threshold: `args.artifact_threshold`
    ttl: `timedelta(minutes=30)`
```

To keep selected tool results inline, use exact exposed names:

```kedi
> artifacts:
    exclude_tools: `["read_status", "lookup_region"]`
```

The list replaces an inherited exclusion list; an empty list clears it. Duplicate
names are normalized, and wildcard patterns are rejected. Exclusions do not
disable approval, hooks, tracing, or the 100,000-byte inline tool-result limit.
Oversized excluded results are rejected rather than inserted into model history.
Existing artifact references are unchanged. Output captures are never artifacts: artifacts
are what an agent session creates for its own tool results, and a capture is the program's
value.

Pydantic AI and LangChain warn about exclusion names absent from the resolved
tool catalog. This is a diagnostic, not a run failure. Validation uses MCP's
exposed names and CodeMode's underlying tools, not only `execute_code`. Known
deferred tools are valid targets before activation. Pydantic checks the union of
catalogs observed during the run; if deferred capabilities remain inactive, an
unmatched name is reported as unverified rather than definitively unknown.
Diagnostics do not load capabilities or execute tools. Native MCP discovery may
still open sessions before activation; deferral is not a no-connection promise.

The policy is lexical. A nested directive changes subsequent calls in that
scope. `query_artifacts: enabled` exposes lexical artifact retrieval only in
that scope, while `query_artifacts: disabled` removes it again. Likewise,
`enabled: false` explicitly disables an inherited artifact policy:

```kedi
> profile: compact:
    > agent: pydantic
    > artifacts:
        enabled: true
        threshold: 64kb

@small_response():
    > artifacts:
        enabled: false
    >> Return a short [answer].
    = `answer`
```

#### Native values and model-visible references

Artifact conversion occurs only after a generated field has passed its normal
Kedi type validation. Each output field is measured independently. A large
successful tool result is handled after approval and tool execution:

```text
approval -> tool call -> validation/measurement -> artifact store -> compact ref
```

The backing Kedi environment keeps an internal lazy handle. Native Kedi and
Python reads resolve that handle to the original typed value:

```kedi
> agent: pydantic
> artifacts:
    enabled: true
    threshold: 1b

>> Produce a detailed [report].

# Python receives the complete native string, not ArtifactRef.
= `report.upper()`
```

Substituting the same value into another model prompt does not load the payload.
The model sees an `ArtifactRef` containing only its ID, logical/media types,
bounded summary and preview, size, timestamps, and sensitivity flag:

```kedi
>> Produce a detailed [report].
>> Extract the conclusion from <report> as [conclusion].
```

The second call receives the compact reference. The artifact instructions tell
the agent that previews are incomplete and that it must read missing content
instead of guessing. A tool result containing a `ref_id` means the source tool
already succeeded: the agent reads that exact ref instead of retrying the
source tool. Reference IDs are opaque. Their numeric suffix reflects storage
order, which can differ from call order when tools run concurrently, so agents
must copy the exact `ref_id` returned by each tool rather than predict IDs or
derive their identity from a suffix. Once enough content has been read, the
agent completes the original task.
Large values returned from `run_main()`, `@kedi.query`, or `@kedi.bind` remain
their original native values.

The separate Python `ArtifactHistory` diagnostic log retains the latest 4,096
events by default (`max_events=None` explicitly disables retention). Its event
sequences remain lifetime-monotonic; `retained_events` and `dropped_events`
report retention. Checkpoints preserve the cursor and limit and accept legacy
event-list checkpoints. Eviction does not alter provider messages, cache epochs,
artifact payloads, or reference lifetimes. Compaction derives live-reference
protection from the artifact manager rather than this recent-event log.

#### Agent tools

When artifacts are enabled, Kedi registers four management tools and can expose
one optional retrieval tool:

- `search_artifacts(query: str | None = None, limit: int = 20)` searches active
  metadata without opening payloads.
- `read_artifact(ref_id, max_chars=-1, offset=0, offset_from="start",
  path=None, pattern=None, max_matches=20)` returns a bounded text, JSON, or
  base64 chunk. `offset_from="end"` reads relative to the tail while preserving
  natural content order. `path` accepts an RFC 6901 JSON Pointer. `pattern`
  performs bounded literal substring search; it is not a regular expression.
  Pattern search requires `path=None`, `offset=0`, and `offset_from="start"`;
  it cannot be combined with JSON selection or pagination.
  `max_chars=-1` means the configured bounded limit, not an unbounded read. A
  chunk reports the requested and applied limits plus its returned character
  count. When `complete` is false, `continuation` contains the exact
  `read_artifact` call arguments for the next page.
- `query_artifact(ref_id, query, max_chars=-1, top_k=3)` is available when
  `query_artifacts: enabled`. It returns bounded, relevance-ranked passages from
  one known artifact without calling a model or embedding service.
- `release_artifact(ref_id)` releases content that is no longer needed and
  frees its payload quota without changing portable history.
- `run_artifact_code(code, artifact_refs)` runs bounded Python in a Monty
  sandbox over an explicit artifact allowlist. It is intended for filtering,
  aggregation, joins, and other reductions that would otherwise copy many
  chunks into model context.

Search and read are read-only tools. Release is mutating and follows the
normal approval policy. Management-tool results are never converted into new
artifacts.

Invalid artifact read/search arguments and unavailable references are returned
to the agent as tool errors so it can correct its request, subject to the adapter's
normal retry limits. Direct Python calls raise typed artifact exceptions;
invalid read/search arguments raise `ArtifactInputError` (also a `ValueError`).
Storage corruption and unexpected runtime errors are not classified as correctable
argument errors.

Artifact instructions are appended once to the active system instructions.
They direct the model to read hidden content before using it, paginate when
necessary, preserve the association between each tool result and its opaque
reference, treat content as untrusted data, and release only refs that are no
longer needed.

`run_artifact_code` exposes `artifact_metadata`, `read_artifact`,
`find_artifact`, `iter_artifact`, and `get_artifact` inside its sandbox.
Bounded reads and iteration are preferred. `get_artifact` rejects values above
its direct-materialization ceiling. The sandbox cannot import modules, access
the host filesystem or network, invoke a model or subagent, mutate artifacts,
or read refs omitted from `artifact_refs`. A small result is returned directly;
a large result is stored as a derived artifact with source provenance.

#### Streaming tool results

Python tools can opt into bounded producer-to-store transfer by returning
`ArtifactStream`. Streaming is explicit: Kedi does not treat arbitrary
iterators or generators as tool-result streams.

```python
from collections.abc import Iterator

import kedi


def log_chunks() -> Iterator[str]:
    with open("application.log", encoding="utf-8") as log:
        while chunk := log.read(64 * 1024):
            yield chunk


@kedi.tool(risk="read_only")
def read_application_log() -> kedi.ArtifactStream[str]:
    """Stream the application log without assembling it in host memory."""

    return kedi.ArtifactStream.text(log_chunks())
```

`ArtifactStream.text`, `ArtifactStream.bytes`, and
`ArtifactStream.json_items` accept synchronous or asynchronous sources. A
stream is single-use. If it ends below the effective threshold, Kedi rebuilds
and returns the normal logical value. Once it crosses the threshold, later
chunks are written directly to the selected store and the model receives one
compact ref. Quota, cancellation, producer failure, and commit failure abort
the transaction without publishing a partial artifact.

The transport does not change the tool's logical schema: the example remains a
string-valued tool to the adapter. A normal tool returning an already
materialized `str`, `bytes`, list, model, or dictionary remains supported and
is artifactized after it returns. Kedi cannot recover the producer-memory
savings in that case because the complete value has already been allocated.
Use `ArtifactStream` when producer memory matters.

Kedi's bundled `filesystem.read_text_file` and skill `read_skill` tools already
use this transport. Direct Kedi/Python calls still receive their declared
native `str` value; only adapter tool execution switches to the incremental
transport. Bounded metadata and directory-listing tools stay materialized
because their outputs are capped, while sandbox and subagent tools are admitted
after completion because those producers expose only a completed result.

File-backed artifacts provide actual payload memory offload. Agent reads,
literal search, and CodeMode iteration use bounded store operations and do not
materialize the complete payload. The memory store intentionally retains the
native value and is best for smaller process-local sessions.

Even when `enabled: false` is selected explicitly, Kedi does not permit an
unbounded tool result to enter model history. Small results remain inline;
oversized results fail with a compact `ToolOutputTooLargeError` that asks the
caller to narrow the operation or enable artifacts. The rejected payload is
not included in the error or telemetry.

#### Storage, lifetime, and history

The memory store accepts JSON-compatible values and process-local opaque Python
objects. Serializable mutable values are snapshotted when stored; an opaque
object remains a live process-local value and cannot be persisted.

The file store persists only supported text, bytes, JSON, Pydantic, and
dataclass snapshots. It does not use pickle or import arbitrary classes while
loading data. Paths are confined to the configured root, symlink escapes are
rejected, and payload/metadata writes are atomic.

Every ref belongs to one artifact session. A different session cannot read it.
Admitting the same content again from the same source while its artifact is
active, for example the same variable in a later turn, returns the same ref with
its original expiry instead of a new copy. A released or expired artifact, other
sensitivity, or a derived artifact gets a new ref.
Fixed TTL never moves; optional idle TTL is refreshed by successful access.
Release is idempotent. A read already holding a lease may finish while release
is pending, but later reads receive a precise released or expired error.
Expired records are removed lazily and by one process-level cleanup service;
Kedi does not create one cleanup thread per runtime.

Portable conversation history stores compact refs and bounded read chunks, not
raw artifact payloads. History is append-only within a cache epoch: releasing
or expiring a ref removes its payload and quota usage, but does not delete,
rewrite, or reorder earlier messages and does not invalidate provider-native
checkpoints. The store retains lightweight metadata so stale refs still produce
precise released or expired errors. A newly emitted Pydantic provider-compaction
checkpoint starts a new cache epoch while preserving the compacted state;
artifact lifecycle operations never do. Kedi-owned summarizing compaction is a
separate future feature.

Kedi remains stateless by default. DSL programs can opt into runtime-owned
history with `> history: enabled`. Python callers can instead use an explicit
session when they need direct lifecycle control over model history and artifact
ownership:

```python
import kedi

kedi.configure(
    agent="pydantic",
    artifacts={"enabled": True, "threshold": "100kb", "ttl": "1h"},
)

with kedi.session() as conversation:
    first_result = create_report()
    second_result = review_report()
```

The same `ConversationState` can be supplied to another `kedi.session(state)`
scope while it remains open. Exiting the session closes its owned artifact
manager. A DSL `> history: enabled` conversation is bounded by its
`KediRuntime`; it is not persisted between separate CLI processes.

#### Adapter support

All artifact-aware adapters use the same compact ref and management-tool
schemas. Stateful replay is a separate capability:

| Adapter | Compact Kedi artifacts | Native/MCP admission | Stateful history |
| --- | --- | --- | --- |
| Pydantic AI | Yes | Yes | Yes |
| Claude Agent SDK | Yes | No | Yes |
| Codex App Server | Yes | No | Yes |
| LangChain | Yes | Yes | Yes |
| WebGPU | Yes | No | No |
| ACP | No | No | No |
| A2A | No | No | Yes |

The LSP derives diagnostics from these capability flags. Enabling artifacts
with an adapter that cannot carry compact refs and register the bounded
management tools produces a targeted capability diagnostic rather than
silently leaking the full value. Stateful history is independent: adapters
without it can still use artifacts within one run, but cannot resume compacted
conversation state across calls.

For Pydantic AI and LangChain, native constructor tools and local MCP tools use
the same admission policy as Kedi `ToolSpec` tools. Large successful values are
replaced by compact refs before the framework records its tool-result message.
The framework's original call ID remains the artifact-history call ID. Error
messages are not converted into artifacts, and tools already wrapped by Kedi are
not admitted a second time.

Artifact metadata, summaries, and bounded chunks may appear in traces when
instrumentation is enabled. Raw stored payloads are not attached to artifact
events. Sensitive application data still requires an appropriate store root,
TTL, approval policy, and telemetry configuration.

### Scoping rules

- Tool registrations apply only inside the indentation block where `> use:` appears.
- When a procedure exits, the previous tool frame is restored.
- An inner `> use: bar` overrides an outer `bar` tool for that inner block only.
- Procedure names take precedence over profile names for single-line `> use:`.

Example:

```kedi
@bar():
    = something

> use: bar

@foo():
    > use: bar
    >> inner scope uses the inner bar tool
    = done

>> outer scope still uses the top-level bar procedure as a tool
```

Agent tools require an adapter that supports tool registration (for example
Pydantic AI). Adapters without tool support surface capability warnings in the
LSP; harness adapters that cannot accept external tools may ignore registrations
until their underlying protocol gains tool support.

### Tool results

A tool result that is not text reaches the model as JSON written by Pydantic, on every
adapter: models and dataclasses by their schema, dates in ISO form, sets and tuples as lists,
bytes as base64. A value without a JSON form, such as a client object, is a tool error; its
`__str__` or `__repr__` never reaches the model.

### Tool approval and sensitive files

Kedi classifies tool calls as `read_only`, `mutating`, or `sensitive`. Custom
tools default to `mutating`; choose a different classification with `> tool:`
for a Kedi procedure or the Python API for a Python callable:

```python
@kedi.tool(risk="read_only")
def list_public_files() -> list[str]:
    ...
```

The bundled filesystem module treats normal reads as read-only, but refuses
`.env` and `.env.*` files by default. Requesting one requires
`secret_files=True`, which upgrades that call to sensitive and therefore needs
an explicit `allow` policy or a dynamic approval decision.

Filesystem paths are restricted to the process working directory by default.
Leave `KEDI_WORKSPACE_POLICY` unset or set it to `strict` to retain that
boundary. Set `KEDI_WORKSPACE_POLICY=none` only in an already isolated runtime
when filesystem tools must access paths outside the working directory. This
does not disable secret-file approval, read-size limits, path normalization, or
protected-root deletion checks. Any other value is rejected.

## Python API

Kedi can be embedded in Python without creating a separate CLI entrypoint. The
Python API keeps the same DSL semantics: templates, `> use:`, profiles,
settings, typed outputs, Python substitutions, and custom Kedi types still work.

### `@kedi.query`

Decorate a Python function whose docstring starts with a standalone `kedi`
header. Function arguments become runtime globals for the Kedi program.

```python
import kedi


@kedi.type
class Review:
    decision: str
    summary: str


@kedi.query(
    cache=True,
    settings={"temperature": 0.2},
    requires=("structured_output",),
)
def review_snippet(language: str, code: str) -> Review:
    """kedi
    >> Review this <language> snippet.
    Return [review: Review].
    = `review`
    """
    ...
```

Rules:
- The Python function body is not executed; it exists for signature, type, and
  docstring metadata.
- Use backtick returns for native typed values. ``= `review` `` returns the
  `Review` object; ``= <review>`` stringifies it.
- Function parameters, defaults, configured `env`, registered tools, and
  auto-injected `@kedi.type` classes are available to inline Python
  substitutions such as ``[output: `output_type`]``.
- `cache=True` enables response caching for identical source, arguments, and
  env. Parse caching is always keyed by the exact source hash.
- `model=`, `adapter=`, and `agent=` override the configured backend only for
  that callable. `adapter=` selects direct mode on a framework (`pydantic`,
  `langchain`); `agent=` selects agent mode on a framework or a harness
  (`claude`, `codex`, `acp`, `a2a`). The `rpc` bridge is selected in Kedi
  source with `> agent: rpc:` and an indented `command:` field.
- A scope that does not name a model keeps the enclosing scope's model, also for an
  adapter instance.
- Each entry into a `context()` restores the previous configuration on exit, including
  a reused scope object and concurrent tasks. An active `session()` owns its conversation
  and cannot be entered again until it exits.
- Skills, hooks, MCP servers and enabled artifact policies need agent mode.
- `requires=` on `query` and `bind` accepts canonical adapter capability names.
  Unknown names are rejected when the decorator is configured; unsupported
  capabilities fail before that callable performs model I/O.
- `approval=` accepts `"allow"`, `"deny"`, an `ApprovalPolicy`, or a callable.
  `query` and `bind` apply it only to that callable's registered tools.
- `skills=True` on `kedi.configure`, `kedi.context`, `@kedi.query`, or
  `@kedi.bind` enables the same explicit `list_skills` / `read_skill` tools as
  `> skills: enabled`. Pass `SkillsSettings(...)` instead of `True` to configure
  the same source, limit, and exclusion policy from Python.
- Artifact handling is enabled by default. A mapping such as
  `artifacts={"threshold": "100kb", "ttl": "1h", "query_artifacts":
  "enabled"}` applies the same policy fields as `> artifacts:`. Pass
  `artifacts=False` in a nested
  context or callable to disable an inherited policy.
- `conversation=` accepts a `ConversationState` when calls must reuse portable
  history and artifact ownership. Prefer `with kedi.session():` for bounded
  lifecycle management.
- `@kedi.approval` registers a callable as the current Python API's default
  dynamic policy, equivalent to configuring that handler for subsequent calls.
  An explicit `approval=` on `query`, `bind`, or `kedi.context(...)` takes
  precedence in that scope.
- `@kedi.on("event")` registers a lifecycle handler in the current Python API
  configuration. The first argument may be one event name or a sequence, so
  one observer can handle multiple events. Adapter instances expose the same
  decorator through `@adapter.on(...)`; their constructors also accept one
  catch-all `hook_handler=` callable.

  ```python
  import kedi


  @kedi.on(("post_tool_use", "post_tool_use_failure"))
  def audit_tool_terminal_event(event):
      record(event.event, event.tool_name, event.tool_call_id)
  ```

  Events include `run_id`, monotonic per-run `sequence`, adapter identity, and
  optional parent/agent/profile identity. Tool events additionally include
  `tool_call_id`, logical/native names, origin, immutable arguments,
  description, and immutable metadata. Success events carry `result`; failure
  events carry the exception type and message, observed execution duration,
  and interruption state. These payloads are available to handlers but are
  excluded from event repr and default telemetry.

Dynamic output types can be passed as normal Python values:

```python
from typing import TypeVar

T = TypeVar("T")


@kedi.query
def extract_output(*, text: str, output_type: type[T]) -> T:
    """kedi
    >> Extract [output: `output_type`] from <text>.
    = `output`
    """
    ...
```

Low-level adapters expose the same structured-output operation directly through
`produce()` / `produce_sync()`. Here, `template` is ordinary prompt text; it does
not need to contain Kedi output placeholders. Pass either a field mapping through
`output_schema` or one prebuilt Python type through `output_type`:

```python
from typing import Annotated

from pydantic import BaseModel


class Review(BaseModel):
    accepted: bool
    reason: str


fields = await adapter.produce(
    template="Evaluate whether this proposal is safe.",
    output_schema={
        "accepted": Annotated[bool, "Whether the proposal is safe"],
        "reason": Annotated[str, "Short justification for the decision"],
    },
)
review = await adapter.produce(
    template="Evaluate whether this proposal is safe.",
    output_type=Review,
)
```

For `output_schema`, `Annotated[type, "description"]` keeps `type` as the field
type and publishes the second argument as the model-facing field description.
Adapters with structured-output support accept both forms; supplying a schema
takes precedence over a prebuilt type. An adapter must receive at least one output
specification. ACP advertises no structured-output capability, so its
`produce()` surface raises `NotImplementedError` for either form. A2A support is
endpoint-specific: `produce()` requires a peer advertising Kedi's versioned
structured-output extension and otherwise fails before sending the task.

### Python Capability Definitions

`kedi.Capability` defines an adapter-neutral contribution of tools, guidance,
and owned policies. Bind the descriptor through the existing query `env` or
runtime globals, then apply it with `> use: name`. The alias in the environment
does not change the descriptor's stable identity.

- Required `name` is an identifier; optional `identity` should be qualified for
  published bundles and otherwise defaults to `python:<name>`.
- `instructions` contributes additive guidance, unlike a profile instruction
  override. `capabilities` composes nested descriptors after that guidance.
- `tools` accepts callables or `ToolSpec`; `mcp_servers` accepts `McpServerSpec`.
  `subagents` binds existing `ProfileDefinition` values by matching name.
- Optional `approval` is an `ApprovalPolicy`; `hooks` contains only owned tool
  lifecycle handlers. Host model/settings/history/artifact/reason policy and
  `user_prompt_submit` are not capability configuration.
- `defer` is a boolean, default false. `requires` validates canonical adapter
  requirements. Unsupported use fails before model I/O, including deferred use
  on LangChain.
- `as_profile()` lowers through the same additive patch/merge contract as Kedi
  source. It does not run tools, activate a capability, or register tools on a
  standalone adapter without the normal runtime binding path.
- Input collections and mutable schema/MCP data are snapshotted; executable
  tool identity is preserved. Shared definitions do not own mutable run state.
  Exported profiles retain private Python capability dependencies across imports.
- `kedi.Capability.wrap(name=…, pydantic=…, langchain=…)` makes a descriptor of a
  ready-made framework object: a Pydantic AI capability, a LangChain middleware, or
  one of each. `> use: name` applies it wherever a capability can be used, and the
  agent in use takes its own side. `wrap` takes nothing else; put the result inside
  another capability to add guidance, approval or hooks.
  - Its tools pass `> approval:`, `> hooks:` and CodeMode as any other tool,
    with the policy of the capability around it first. A tool the model provider
    runs itself needs `> approval: allow`. `tool_attempt_limit` refuses an object
    with tools.
  - Kedi alone decides about approval: an object that only asks for it, such as
    `HumanInTheLoopMiddleware`, is refused.
  - An agent without a side for it fails before the first request, and so does a
    wrapped object inside a capability with `> defer: true`.
  - The object is the program's own and is shared by its runs: Kedi neither copies it
    nor stores it, so a session that uses one cannot be saved.
- Native framework `capabilities=` forwarding through `configure` and `context`
  remains native. It is not reinterpreted as this portable descriptor API;
  `query` uses `env` and `> use:` rather than a new constructor parameter.
  Approval stays with Kedi: every tool such a capability brings or adds asks
  through `> approval:`, a capability is never asked to answer an approval
  request, and a tool the model provider runs itself (web search, say) needs
  `> approval: allow`; under another policy its local tool is offered and asked
  about, and a call without one fails. `tool_attempt_limit` refuses a capability with tools,
  whose attempts Kedi cannot count.

The descriptor uses the same adapter support checks as Kedi source. Being
importable does not make an unsupported adapter accept capability composition.

### Agent adapter capability contract

An adapter instance passed to `configure`, `context`, `query` or `bind` needs `kind`,
`shortname` and at least one request method (`invoke_sync`, `produce_sync`, `invoke`,
`produce`; `direct_sync` for `adapter=`); a method a request does not use may be missing.
An explicit requirement for profile overrides, tool registration, stateful history or
subagents checks the capability flag and the protocol's methods on the adapter that serves
the request, after nested lazy wrappers resolve. Subclassing the protocol provides its
defaults; for the request methods themselves, an inherited Kedi stub does not count.
A JSON-RPC bridge has no name to select it by from Python: the Python API rejects
`agent="rpc"` and `adapter="rpc"` when they are given. Pass a `JsonRpcAdapter(command)`
instance as `agent=`, or select it in Kedi source (`> agent: rpc:` with a `command:`). A
program's own `command:` launches its own bridge even when an instance is configured.

Custom adapters must advertise behavior they enforce, not only methods they
expose:

- `stateful_history` requires a conversation scope. The adapter reads only the
  supplied resume state, stages the next continuation and cleanup in that scope,
  and marks the scope completed only after a terminal successful result has been
  captured. Failure, cancellation, deferred handoff, and an early-closed native
  iterator or stream must leave the last committed continuation unchanged.
- `history_replay` additionally requires a complete replayable native history.
  Tool calls and results retain their causal IDs and ordering; a provider session
  or thread ID alone is stateful continuation, not replay support.
- `artifacts` means the adapter can carry compact Kedi artifact references and
  register their management tools. `native_artifacts` is stronger: every
  successful adapter-native and MCP tool result crosses artifact admission before
  model-visible history is committed. Error results remain errors, and native
  tool-call IDs are preserved.
- Native run, iterator, and stream methods keep their framework input types and
  call-specific keyword arguments. Adapter lowering must not coerce those public
  APIs into Kedi's string-only template path.
- Continuation payloads, live clients, cleanup callbacks, and provider messages
  stay in the adapter conversation scope. They are not inserted into prompts,
  request diagnostics, or telemetry attributes.

Changing the adapter, the model or where it runs starts another continuation
lane. Within a lane a turn can come with other tools, MCP servers, effort,
settings and instructions than the one before it; `tools_changed` of the
adapter conversation says that the tools did. Adapter authors should test
successful commit, failure and cancellation rollback, early close, tool-call
causality, cleanup replacement, and cache-epoch rotation before enabling the
corresponding capability flags.

### `@kedi.bind`

Use `bind` when the Kedi implementation should live in a `.kedi` file while
Python owns the call signature.

```python
@kedi.bind(file="summarize.kedi", cache=True, reload=True)
def summarize(topic: str) -> str:
    ...
```

`summarize.kedi`:

```kedi
>> Summarize <topic> for <audience>.
Return [summary].

= <summary>
```

The Python body is only a stub; the `.kedi` file is the implementation.

Rules:
- Relative files resolve from the Python source file that defines the bound
  function.
- The bound function body is ignored.
- `reload=True` rereads and reparses the file on each call when the source hash
  changes. Without `reload=True`, the file is read when the decorator runs.
  The response key tracks the bound file. After editing only an imported
  module, clear the response cache or use `cache=False`.
- `bind` accepts the same profile override parameters as `query`: `model`,
  `adapter`, `agent`, `system`, `effort`, `settings`, `tools`, `env`,
  `mcp_servers`, `approval`, `skills`, `artifacts`, `conversation`, and
  `cache`.

### Native Pydantic AI integration

`PydanticAdapter` is also a native `pydantic_ai.Agent`. Calls through its
`run`, `run_sync`, `iter`, `run_stream`, and `run_stream_sync` methods retain
the active Kedi profile instead of bypassing it. Profile instructions, model
and effort overrides, model settings, scoped tools, MCP toolsets, required-tool
validation, approvals, and adapter telemetry therefore behave the same way on
the native surface.

Constructor `model_settings` retain native provider-specific Pydantic AI options,
including `openai_prompt_cache_key` and `openai_reasoning_effort`. They are not
filtered through the DSL's provider-neutral settings list. The selected model
and endpoint determine which native options are supported.

The native precedence rules are explicit:

- per-call instructions override the profile system instruction;
- profile model settings override conflicting per-call settings;
- per-call Pydantic toolsets are retained and active Kedi/MCP toolsets are
  appended;
- caller capabilities are retained and each required Kedi capability is
  appended at most once.

Unless `retries` is supplied explicitly, `PydanticAdapter` allows three
bounded retries for correctable tool-call failures. This changes only the tool
retry category; Pydantic AI's output-validation retry budget is unchanged.
Passing an integer or `AgentRetries` value to the adapter keeps that explicit
policy intact.

Codex-authenticated Pydantic models can also be built directly. The returned
object is a normal Pydantic AI `Model`, so native `PydanticAdapter` tools,
structured outputs, profiles, and effort settings remain active:

```python
from kedi import codex_responses_model
from kedi.agent_adapter import PydanticAdapter

model = codex_responses_model("gpt-6-luna", adapter="pydantic")
adapter = PydanticAdapter(model)
```

This bridge requires Python 3.11+ and is installed with
`uv add 'kedi[codex-model]'`. Authentication comes from the user's Codex login;
Kedi does not accept or persist a second token for this path. The extra pins
`codex-auth-helper[websocket]==2.15.1`, including its required WebSocket SDK support.

The Pydantic and LangChain paths can explicitly keep one Responses WebSocket for an adapter
run when the installed helper includes its `websocket` extra:

```python
model = codex_responses_model(
    "gpt-6-luna",
    adapter="pydantic",
    connection="websocket",
    fallback="error",
)
adapter = PydanticAdapter(model)
```

Kedi owns the connection lifecycle around the complete logical run, including
its model/tool turns. HTTP remains the default. The pinned helper retries
transient WebSocket failures for non-streaming model responses, rebuilding full
history without rerunning completed local tools. The client `max_retries`
controls reconnects (default two); `fallback="http"` additionally permits HTTP
after those retries or an initial handshake failure. Lost provider work can
still incur cost. Public streams, cancellation, permanent auth errors and
provider-hosted tools are not blindly replayed. LangChain's WebSocket factory
uses automatic stream selection; explicit streaming settings/callbacks can
select the non-replaying stream path.
Responses Lite does not support this connection mode.
`transport_observer=` can be supplied to the factory for
content-free physical request metrics without adding prompt, tool, auth, or raw
response-ID data to records.

For several sequential calls in the same async task, explicitly keep the
connection open with `PydanticAdapter.responses_session()` or
`LangChainAdapter.responses_session()`:

```python
async with adapter.responses_session():
    first = await adapter.run("Inspect the deployment record.")
    second = await adapter.run(
        "Check whether the selected release needs a rollback.",
        message_history=first.all_messages(),
    )
```

The selected model must support Responses sessions. This context owns the
connection, not the message history: pass native `message_history` or use Kedi
stateful history as usual. It closes on normal exit, exceptions, and cancellation.
Child tasks receive isolated sessions, and models selected inside the context
that differ from its model retain their own run-scoped sessions. Synchronous
calls still use individual run-scoped connections.

Without this explicit context, the existing per-run lifecycle is unchanged.

With the updated helper, each Pydantic/LangChain run also owns a fresh server
routing turn, separate from the connection. Tool round-trips within that run
echo the first server-provided `x-codex-turn-state`; a later run starts fresh even
inside `adapter.responses_session()`. This applies to HTTP and WebSocket without
changing prompt history, cache keys, or response-ID continuation. The opaque
value is not persisted in Kedi history or transport metrics. It does not guarantee
provider cache hits. Older helper builds remain usable without this feature.

The helper reloads same-account credentials before refreshing, and bounds recovery
from an explicit HTTP or handshake 401 to reload followed by one refresh. It does
not replay uncertain sends or accepted streams. Permanent auth failures and
exhausted 401s do not cause HTTP fallback. Account changes require a new client;
same-file refresh serialization is in-process, not a cross-process lock.
Connection reuse can preserve cache across agent calls, but it does not guarantee
lower latency. Edited history, including the last model output, must be sent as a
full request rather than continuing from stale server state. A WebSocket closing
handshake is limited to 250 ms by the updated helper; generation and tool execution
are not subject to that closing deadline.

If a WebSocket is already known to be closed before the next model request,
the helper opens a new connection and sends full history instead of continuing
from an unavailable response. Changed handshake headers also replace the
connection. This does not retry a request whose send or stream failed; those
errors still propagate. Consuming a stream through `response.completed` keeps
its completed response even when iteration stops on that event.

### Shared Framework Run Policies

Both adapters accept `fallback_models=` as an ordered sequence of model IDs or
framework-native model objects. The primary remains the normal `model` argument:

```python
from kedi.agent_adapter import LangChainAdapter, PydanticAdapter

pydantic_adapter = PydanticAdapter(
    "openai/gpt-6-luna", fallback_models=["openai/gpt-6.1-sol"], request_retries=2,
)
langchain_adapter = LangChainAdapter(
    "openai/gpt-6-luna", fallback_models=["openai/gpt-6.1-sol"], request_retries=2,
)
```

The shared profile field is `AgentProfile.fallback_models: tuple[str, ...] | None`:
`None` leaves fallback selection inherited, a tuple replaces the list, and `()`
clears it. Profile model IDs are strings; native objects belong in adapter
construction, not this shared field. A scoped profile list overrides the adapter
default without mutating its clients. Fallback uses the request-level policy
described above; output and tool correction budgets remain independent.

Both framework adapters accept `default_usage_limits=UsageLimits(...)` and
`history_archive=HistoryArchiveSettings(...)`. Per-call `usage_limits` overrides
the constructor default; explicit `None` selects the normal run defaults rather
than inheriting a custom constructor limit.

LangChain enforces request and successful tool-call limits before dispatch, and
input/output/total/per-request input token limits against provider-reported usage.
Parallel tool calls reserve their slots before execution. Request counts are not
approximated by graph recursion: `recursion_limit` and caller `config` go to
LangGraph's configuration, not message state. Provider-exact preflight token
counting and USD `cost_limit` are not supported by this LangChain bridge; requesting
either fails explicitly before a model request. Cached tokens are included in
native input limits; Kedi's separate request-budget accounting uses uncached input.

Filesystem, terminal, dynamic-workflow, subagent and artifact tool corrections
share the same Kedi error classification. LangChain returns native failed tool
messages and permits three corrections per tool per run by default
(`tool_retries=3`); parallel failing calls of a tool in one model turn count as
one. It does not automatically repeat a side-effecting operation.
Unclassified application exceptions and cancellation remain failures.

Structured output gets a bounded correction on both adapters. When native output
fails parsing or validation, including Kedi's JSON Schema check of a subagent
result, the failed response and the validation feedback go back to the model for
another turn: Pydantic AI through its output retries (one by default,
`retries={"output": n}`), LangChain through `output_retries` (default `1`). A program's
`> retries: n` replaces either for the calls in its scope. Each
correction is an actual model request, counted by `request_limit` and usage limits.
A truncated response is reported as incomplete, not corrected; when corrections run
out, the original validation error ends the run. When the rejected response also
called business tools, those calls still run first on both adapters, and the
correction follows with their results. A tool that returns an empty list reaches
the model as the text `[]` on both adapters; the program and hooks still see the
native value. The Codex harness sends the feedback in another turn of its thread,
at most `output_retries` times (`CodexAdapter(output_retries=1)` is the default).

Exact history archival is opt-in and requires an active artifact manager/policy:

```python
from pydantic_ai import UsageLimits
from kedi.agent_adapter import LangChainAdapter, PydanticAdapter
from kedi.agent_adapter.compaction import HistoryArchiveSettings

archive = HistoryArchiveSettings(
    threshold_tokens=32_000,
    preserve_recent_tokens=12_000,
    minimum_reduction_tokens=8_000,
)
pydantic_adapter = PydanticAdapter(
    default_usage_limits=UsageLimits(request_limit=100), history_archive=archive,
)
langchain_adapter = LangChainAdapter(
    default_usage_limits=UsageLimits(request_limit=100), history_archive=archive,
)
```

This stores old, completed tool exchanges exactly and retains a bounded checkpoint
with their artifact reference. The checkpoint names each archived call with how it
ended, so the model does not make it again: arguments are shortened to 240
characters, the newest 40 distinct calls keep them, and those of a `sensitive`
call are left out. It is not a semantic summarizer and does not add a
DSL compaction mode. User instructions, unresolved tool lifecycles, earlier
checkpoints and the recent tail remain intact. Missing/disabled artifact storage
or storage/quota errors leave history unchanged. Configure an appropriate retention
policy: exact archived transcripts can contain sensitive tool output.

Pydantic uses its history capability; LangChain persistently replaces native graph
message state. Both use the same selection, storage and checkpoint policy. Existing
Pydantic capability/processor names remain supported. Cache keys advance once per
checkpoint, and replay does not repeatedly append epochs. Invocation usage is
collected independently of retained LangChain history, so archival cannot erase
usage already incurred.

Applications that need their own deterministic retention or summarization policy
can pass `history_processor=` to either framework adapter. The callback receives
detached framework-native messages and read-only metadata before every logical
model request:

```python
from typing import TypeVar

from kedi.agent_adapter import (
    HistoryProcessorContext,
    LangChainAdapter,
    PydanticAdapter,
)

MessageT = TypeVar("MessageT")


def keep_recent_cycles(ctx: HistoryProcessorContext[MessageT]) -> list[MessageT]:
    editable = [group for group in ctx.groups if group.closed and not group.protected]
    retained = {group.group_id for group in editable[-4:]}
    retained.update(group.group_id for group in ctx.groups if group.protected)
    return [
        message
        for group in ctx.groups
        if group.group_id in retained
        for message in ctx.messages[group.entry_start : group.entry_end]
    ]


pydantic_adapter = PydanticAdapter(history_processor=keep_recent_cycles)
langchain_adapter = LangChainAdapter(history_processor=keep_recent_cycles)
```

`HistoryProcessorContext` includes `adapter_shortname`, `model_id`, the one-based
`request_index`, the active `cache_epoch`, a conservative `estimated_tokens`
value, entry metadata, and validated atomic groups. Its `messages` are native
Pydantic AI or LangChain messages, not Kedi's portable conversation turns and
not the entire wire request. System instructions, tool schemas, model settings,
approval state, and routing metadata outside history are not editable here.

The callback may be synchronous or asynchronous and must return a non-empty
sequence of native messages. Synchronous callbacks run in a worker thread so a
costly local policy cannot block the adapter event loop. Returning `ctx.messages`
or a semantically equivalent fresh sequence is a no-op. Kedi clones callback
input and accepted output, rejects split tool-call/result lifecycles, orphan
results, protected-barrier crossings, changed current request tails, and removal
or mutation of pending/provider-required records before model I/O. Callback
failures do not fall back to unprocessed history.

Signed reasoning from Gemini, Bedrock Converse and other providers is
provider-required and pins its group. Anthropic thinking and OpenAI's encrypted
reasoning do not: a finished group whose replies carry it may be removed whole,
though the callback can neither edit such a reply nor add one. In LangChain this
covers ChatAnthropic and ChatOpenAI replies, which name their provider. OpenAI's
reasoning still pins the tool exchanges of the running cycle. Anthropic binds
each thinking block to every message before it, so after an accepted edit Kedi
drops the Anthropic thinking from the first changed message on, the open tool
turn included, and drops a reply left empty. The history archive does the same
after its checkpoint.

Atomic groups represent user/assistant cycles, including their tool exchanges.
In the running cycle, the prompt and each finished tool exchange are groups of
their own. Only entire eligible groups can be removed, reordered within
protected boundaries, or replaced by native text summaries; `history_archive=`
provides exact archival for long tool loops. Serialized message dictionaries are
rejected. Deep copying preserves native classes and typed tool payloads, but an
enabled no-op still has copying/inspection overhead. Cancelling a sync callback
discards its result without forcibly stopping its worker thread or side effects.

Accepted history replaces the framework's durable in-run history, so later tool
steps and the next successfully committed Kedi turn observe the same edit.
Incompatible edits disable stale response-ID continuation for the affected
request and stage one bounded cache generation per actual rewrite. Failed or
cancelled turns do not commit those staged generations. With `history_archive=`,
exact archival runs first and the custom callback receives its checkpointed
native result. A configured Pydantic `ProcessHistory` capability conflicts with
this API; compose that policy inside `history_processor` instead. This is a
Python adapter API in v1 and does not add a DSL history/compaction mode.

Within a Kedi conversation lane, the fact that history was rewritten persists
after success so an old server-owned conversation ID cannot reactivate on the
next turn. Automatic response-ID continuation can resume from new responses;
fixed stale IDs remain disabled. Model-level defaults are overridden for these
requests without mutating the original model. Native Pydantic callers managing
`message_history=` themselves must reuse `result.all_messages()` and compatible
settings; appending `new_messages()` to unprocessed old history restores deleted
messages. Nested native runs use independent processor counters and pending
transport resets.

### Native LangChain settings and Codex sessions

`LangChainAdapter(model, model_settings=...)` preserves native settings rather
than applying the DSL settings filter. For an existing chat model, request fields
such as `reasoning` are applied to a copy, and `model_kwargs` merge in the order
native model, constructor kwargs, constructor `model_settings`, active profile.
The caller's model and dictionaries are not mutated. Explicit native cache keys
take precedence over generated conversation keys. Profile `effort` overrides the
existing reasoning effort while preserving other reasoning options.

Transport construction settings, such as endpoint, credentials, client timeout
and retries, must be configured on the native model constructor when passing an
already initialized model. They cannot be changed by copying its fields while
retaining the old clients. String models still accept construction settings
through the adapter.

```python
from kedi import codex_responses_model
from kedi.agent_adapter import LangChainAdapter
from kedi.agent_adapter.conversation import ConversationState

model = codex_responses_model(
    "gpt-6-luna", adapter="langchain", connection="websocket",
)
adapter = LangChainAdapter(model, model_settings={"reasoning": {"effort": "high"}})
conversation = ConversationState(session_id="release-review")
try:
    async with adapter.responses_session():
        for prompt in ("Review release amber.", "Recheck the current release."):
            async with conversation.adapter_turn_async("langchain") as context:
                with adapter.conversation_scope(context):
                    answer = await adapter.invoke(prompt=prompt, instructions="Review the evidence.")
                context.record_exchange(prompt, answer)
finally:
    conversation.close()
```

Codex's LangChain model retains native tool, structured-output and stream-event
conversion. Active system messages become Codex `instructions`; when absent,
the factory instruction remains the fallback. HTTP responses are streamed even
for an `invoke` call because the Codex endpoint requires streaming.

WebSocket continuation is session-owned; do not enable LangChain's unchecked
`use_previous_response_id` or supply response IDs manually. History or request
contract changes send full input. Native synchronous LangChain model calls and
HTTP response-header capture are not supported over WebSocket; use async calls
or Kedi's sync wrappers. Closing a LangChain stream early invalidates its chain.

Enable the Kedi-owned CodeMode capability from any supported adapter
constructor. Native Pydantic runs additionally expose a single-run capability:

```python
from kedi.agent_adapter import (
    PydanticAdapter,
    PydanticCodeModeCapability,
)

adapter = PydanticAdapter(model, codemode=True)

# Equivalent for one native Pydantic run:
result = adapter.run_sync(
    "Inspect the available tools and complete the task.",
    capabilities=[PydanticCodeModeCapability()],
)
```

The capability wraps the fully assembled Pydantic toolset, including
constructor tools, caller toolsets, active Kedi tools, and local MCP tools.
Application schemas are disclosed only after an exact `get_tool_schema` call.
The Monty session is isolated to one agent run, persists across that run's
model steps, supports `restart=True`, and closes on success, error, early close,
or cancellation. Native provider tools that are not ordinary callable toolset
members remain framework-owned; provider-native MCP is rejected while CodeMode
is active.

`LangChainAdapter`, `ClaudeAdapter`, and `CodexAdapter` accept the same
`codemode=True` constructor argument. The native `PydanticCodeModeCapability`
class is intentionally Pydantic-specific; the DSL and adapter-level behavior
are not.

Use the public adapter-specific converters when a native Pydantic agent needs
Kedi `ToolSpec` values:

```python
from kedi.agent_adapter import (
    ToolSpec,
    pydantic_tool_from_spec,
    pydantic_toolset_from_specs,
)


def lookup(topic: str) -> str:
    return f"Result for {topic}"


spec = ToolSpec(
    fn=lookup,
    name="lookup",
    description="Look up a topic.",
    json_schema={
        "type": "object",
        "properties": {
            "topic": {
                "type": "string",
                "description": "Topic to look up.",
            }
        },
        "required": ["topic"],
    },
    metadata={"source": "docs"},
)
native_tool = pydantic_tool_from_spec(spec)
native_toolset = pydantic_toolset_from_specs([spec])
```

The conversion preserves the name, descriptions, JSON schema, metadata,
sequential-execution flag, Kedi argument validation, and sync or async callable
behavior. When the converted tool or toolset is supplied to a
`PydanticAdapter`, it also preserves Kedi run-level semantics such as dynamic
risk resolution, approval edits, and `required_before_output` validation.

Both `PydanticAdapter` and `LangChainAdapter` honor `ToolSpec(sequential=True)`
for native tool calls. Its body runs exclusively relative to other tool calls
in that invocation. Ordinary independent tools can still overlap; independent
agent runs do not share a global tool lock. This is not a transaction or a
guarantee that cancelling an await interrupts a running Python thread.

`PydanticAdapter(..., approval_resolution="kedi")` is the default and resolves
approval-required calls with the active Kedi policy. Set
`approval_resolution="external"` when an outer controller owns the permission
exchange. Tools remain approval-required, but the adapter returns Pydantic AI's
`DeferredToolRequests` instead of consuming them; the outer controller must add
that output type and resume the run with `DeferredToolResults`. This is the mode
used by integrations such as ACP runtimes. Deferred calls carry canonical Kedi
arguments plus resolved risk, description, and metadata. Use
`pydantic_approval_request_from_deferred()` to restore the typed
`ApprovalRequest`, then `pydantic_deferred_results_from_decisions()` to validate
allow, deny, or edited decisions before resuming the run. Edited arguments pass
through the original `ToolSpec.argument_validator` again. Conversation capture,
artifact ownership, skills discovery, and subagent coordination still require
an explicit `KediRuntime` owner.

An external controller should retain the exact `ToolSpec` values used for the
run and use the Kedi helpers for the complete permission round trip:

```python
from typing import cast

from pydantic_ai.tools import DeferredToolRequests

from kedi.agent_adapter import (
    PydanticAdapter,
    pydantic_approval_request_from_deferred,
    pydantic_deferred_results_from_decisions,
    pydantic_toolset_from_specs,
)
from kedi.agent_adapter.approval import ApprovalDecision

tool_specs = [spec]
toolsets = [pydantic_toolset_from_specs(tool_specs)]
adapter = PydanticAdapter(model, approval_resolution="external")

first = adapter.run_sync(
    "Look up the topic.",
    output_type=[str, DeferredToolRequests],
    toolsets=toolsets,
)
pending = cast(DeferredToolRequests, first.output)
call = pending.approvals[0]
request = pydantic_approval_request_from_deferred(pending, call.tool_call_id)

# Present `request` to the permission controller. It contains canonical
# arguments, resolved risk, description, and metadata.
decision = ApprovalDecision.edit({"topic": "Kedi language"})
results = pydantic_deferred_results_from_decisions(
    pending,
    {call.tool_call_id: decision},
    tool_specs=tool_specs,
)

resumed = adapter.run_sync(
    None,
    output_type=[str, DeferredToolRequests],
    message_history=first.all_messages(),
    deferred_tool_results=results,
    toolsets=toolsets,
)
```

Do not use `DeferredToolRequests.build_results()` directly for edited Kedi
tools. That generic Pydantic API cannot run the original Kedi
`argument_validator`; the helper needs the retained `tool_specs` list to do so
before constructing `DeferredToolResults`.

### Agent Stream Events

Kedi exposes an adapter-neutral event stream for completed semantic agent
messages. It is deliberately not a token stream: provider deltas, mutable
snapshots, and hidden reasoning remain private until the adapter identifies a
complete assistant message. Consumers therefore receive stable commentary and
final text without reconstructing provider-specific chunks.

Observation is a side channel and does not replace the adapter result:

```python
import asyncio

from kedi import AgentMessageEvent, AgentRunStateEvent, observe_agent_events
from kedi.agent_adapter import PydanticAdapter

events = []
adapter = PydanticAdapter("openai/gpt-6-luna")

with observe_agent_events(events.append):
    result = asyncio.run(adapter.invoke(prompt="Inspect the parser."))

for event in events:
    if isinstance(event, AgentMessageEvent):
        print(event.phase, event.content)
    elif isinstance(event, AgentRunStateEvent):
        print(event.state)
```

The result remains the authoritative return value. Event delivery does not
change prompts, tools, schemas, history, usage accounting, or exceptions.
`AsyncAgentEventQueue` is available when an async UI needs a thread-safe queue
sink instead of a callback.

For a tool-backed `invoke()`, a typical observable sequence is:

```text
started
commentary  Checking the registry.
final       The requested value is ready.
completed
```

The tool executes between the commentary and final messages. This API does not
publish a separate tool-call event: the tool boundary seals preceding completed
assistant text as commentary, while text produced after the tool result becomes
the authoritative final response. Tool execution remains available through the
adapter's normal tool and telemetry surfaces.

The public event contract is:

- every observed run emits `started` and exactly one terminal state:
  `completed`, `failed`, or `cancelled`;
- `AgentMessageEvent.phase` is either `commentary` or `final`;
- only completed semantic messages are published, never token deltas;
- `invoke()` may emit one authoritative final message after successful
  completion;
- structured `produce()` does not publish its schema payload as natural-
  language final text;
- tool boundaries can resolve earlier completed text as commentary;
- subagent events use the coordinator run ID and carry `parent_run_id`, so
  concurrent child runs can be rendered independently;
- sink failures are isolated from model execution, and a slow sink cannot
  block provider or SDK reader threads indefinitely.

In a program, `[answer: Stream[Commentary]] << ...` brings a call's commentary
into the language (see [Streams](#streams)).

Stream support is capability-driven. Pydantic AI, LangChain, Claude Agent SDK,
Codex App Server, and ACP currently expose semantic events. WebGPU does
not yet provide trustworthy completed-message boundaries and advertises
`supports_stream_events=False`. `LazyAdapter` reports the capability of the
adapter it resolves.

### Configuration and Context

Configure defaults once:

```python
kedi.configure(
    model="openrouter/google/gemini-3-flash-preview",
    agent="pydantic",
    system="Use tools when they are relevant.",
    effort="low",
    settings={"temperature": 0.2},
    tools=[search_docs],
    approval="allow",
    skills=True,
    artifacts={"enabled": True, "threshold": "100kb", "ttl": "1h"},
    env={"audience": "maintainers"},
)
```

`adapter=` selects direct mode, `agent=` agent mode:

```python
kedi.configure(adapter="pydantic", model="openai/gpt-6-luna")

with kedi.context(agent="pydantic", model="openai/gpt-6-luna"):
    run_agent_task()

with kedi.context(agent="codex", model="gpt-6.1-sol"):
    run_task()
```

`adapter=` takes a framework (`pydantic`, `langchain`); `agent=` takes a framework or a
harness (`claude`, `codex`, `acp`, `a2a`). Passing both is an error, and so is a harness instance
passed as `adapter=`. A program's own `> adapter:` or `> agent:` overrides the configured mode
in its scope. The `rpc` bridge is selected in Kedi source with `> agent: rpc:` and an
indented `command:` field.

If no backend is passed explicitly, `configure()` reads `KEDI_AGENT` or
`KEDI_ADAPTER` after loading `.env`; the two variables are mutually exclusive.
`KEDI_ADAPTER_MODEL` supplies the model for either selection. `kedi.context(...)`
temporarily merges the same options and restores the previous configuration
when the block exits. It supports both sync and async context managers.

### Incremental Execution

`kedi.interactive()` executes complete Kedi fragments in one process-local
runtime. Values, procedures, types, imports, profiles, directives, conversation
state, and artifacts remain available to later fragments. A procedure is defined
under the directives of the fragments before it, as at that point of a file.
Earlier fragments are not concatenated or replayed. A fragment rejected by
validation changes nothing, so its source name stays free and the session can
still be saved; one that fails during compilation can leave partial state and
blocks saving:

```python
import kedi


with kedi.interactive() as session:
    session.execute("[base: int] = `40`")
    session.execute(
        """
@add_two() -> int:
    = `base + 2`
""".strip()
    )
    session.execute("> show: `add_two()`")  # displays 42
```

`execute()` returns `None`; interactive root returns are forbidden. Use
`> show:` for output and bindings for persistent values. From Python,
`session.value(name)` reads a top-level binding as a fragment would: a capture
whose model call is still running is waited for, and an unknown name raises
`KeyError`. Procedure returns
retain their native type; display does not replace their return contract.

A fragment that starts with a Python block runs in the session's Python
namespace, where prelude functions live: its new names (imports, functions,
other values) stay available to later fragments until the session closes. Its
assignments to existing Kedi variables are written back under their type
contracts, all or nothing: a value that does not match raises, and none of the
fragment's assignments to Kedi variables apply. In a program file only a first
block is a prelude; a later block keeps its new names local.

Every fragment receives a distinct traceback identity such as
`<interactive:1>`. Pass `source_name=` when an editor or notebook has a better
identity. A real source path also becomes the base for relative imports;
otherwise imports resolve from the session's `cwd` (the process working
directory by default):

```python
with kedi.interactive(cwd="examples/cells") as session:
    session.execute(
        "> import: helpers\n> show: `answer`",
        source_name="answer.kedi",
    )
```

The execution model is synchronous and intentionally non-transactional. State
and external side effects completed before an error remain visible, while the
failed fragment is never retried automatically. A session rejects concurrent
or re-entrant `execute()` calls and cannot execute after `close()`.

#### Local Notebook

`kedi notebook` serves a local browser notebook backed by `InteractiveSession`.
The web package is optional and currently runs from a Kedi source checkout:

```bash
uv run --extra notebook kedi notebook
```

This one command resolves the checked-out `notebook` submodule, installs the
local extra, and starts the server. It does not depend on a published notebook
distribution.

The command listens on `127.0.0.1:8788` and opens the notebook in the default
browser. Use `--host`, `--port`, `--cwd`, or `--no-open` to change the local
serve behavior. Binding a non-loopback host requires `--token` or
`KEDI_NOTEBOOK_TOKEN`; all notebook API and bridge requests then require that
token.

The notebook server loads `.env` from `--cwd` at startup without overriding
existing process variables. Configure `KEDI_ADAPTER_MODEL` there or select a
model with `> model:` in an earlier Kedi cell. Calling `load_dotenv()` inside a
host Python cell changes only its isolated worker process, not the server that
owns agent adapters; browser Python cannot read the host project's `.env`.

A function defined in a notebook cell's Python is a `> use:` tool, as in a file:
the notebook sends its name, docstring and parameters to Kedi, each call runs it
where it was defined, and module values it changes stay changed for later cells.

Missing native Pydantic AI provider SDKs are installed on demand in the notebook
server environment, using only the provider group requested by Pydantic AI.
Other provider groups are not installed. Existing package versions are preserved,
and earlier cell statements are never replayed after installation. First use
requires package-index access; installation failures or dependency conflicts
surface as cell errors. This behavior is notebook-specific and does not change
ordinary CLI or Python API model construction.

Use **Secret Manager** in the notebook top bar to configure model names,
provider credentials, and other environment values without placing them in a
notebook. It stores values in `~/.kedi/notebook/secrets.json` with user-only
permissions and exposes only configured names to the browser. Values may be
entered individually or imported from an explicit `.env` path; relative paths
resolve from `--cwd`. Secret Manager values override process and project `.env`
values. Any change closes active runtime sessions so subsequent cells inherit
the updated environment. Values and imported `.env` contents do not enter
browser storage.

Browser-owned Pyodide 3.14 is the default Python executor. The notebook also
discovers compatible Python installations on the host and lists them in the
runtime selector. An explicit executable can be prioritized at startup; pass
`--python` more than once to add multiple paths:

```bash
kedi notebook --python /opt/homebrew/bin/python3.11
kedi notebook --python ~/.pyenv/versions/3.12.4/bin/python --port 8899
```

Selecting host Python does not install packages into that interpreter. Kedi
creates a persistent virtual environment named `kedi-notebook-py...` under
`~/.kedi/notebook/venvs`, keyed by the selected interpreter and notebook
working directory. The first host session installs Kedi and its runtime
dependencies: the active Kedi checkout when the notebook runs from one,
otherwise the notebook's Kedi version from PyPI. Later sessions reuse the
environment while it is valid. Set `KEDI_NOTEBOOK_ENV_HOME` to move this
environment store.

The package action beside a selected host runtime lists installed distributions
and installs one or more requirement strings into the managed environment.
Installation output streams in the dialog. `!python` and `!pip` terminal cells
use the same managed environment, so packages installed by either surface are
available to later cells and later notebook server runs for that project.

The Kedi compiler and `InteractiveSession` remain in the notebook server. In
browser mode embedded Python operations are bridged to one persistent Pyodide
worker. In host mode they are bridged to one persistent worker launched by the
managed environment's executable, so Python objects remain available to later
cells without modifying the selected base interpreter.
Python in either worker calls Kedi procedures as it does in a `.kedi` file. The
procedure runs in the notebook server while the calling Python waits, so its
arguments and result must cross the bridge as JSON values. A failed call raises
an exception that Python can catch; if it is not handled, the cell reports the
procedure's Kedi error.
The bundled `filesystem` module uses Pyodide's temporary virtual filesystem in
browser mode and the notebook working directory on disk in host mode.

The browser runtime begins loading when the page opens rather than when the
first cell is run. Its worker and installed packages remain available for the
life of the runtime session. Resetting the runtime deliberately creates a new
worker and discards that browser-owned Python state. The Pyodide interpreter,
standard library, Micropip, and Pydantic wheels are vendored with Kedi Notebook,
so core browser-runtime startup does not depend on jsDelivr. Packages installed
later with Micropip can still require network access.

The download action offers **Just notebook** and **Save progress**. The first
stores sources and cell layout without execution output or environment values.
The second additionally stores retained outputs/results and a strict,
pickle-free snapshot of the current Kedi `InteractiveSession`, including its
KediEnv. Secret Manager and process environment values are never included.
Opening a progress file restores the logical Kedi session on the next
execution. If a live session value cannot be represented without changing its
semantics, saving progress fails instead of writing a partial snapshot.

A source cell whose first non-whitespace character is `!` is a terminal cell.
In host mode commands run in the notebook working directory. `!python` and
`!pip` are bound to the selected host interpreter; other commands use the local
shell. In browser mode there is no operating-system shell. The supported
commands are `!pip install`, `!uv add`, `!pip list`, `!echo`, and `!pwd`.
Browser `!uv add` installs into the current Pyodide worker and does not modify
project dependency files.

Kedi cells run in source order. A successful cell keeps its source editor and
shows its output immediately below the source. It can be edited and run again;
each rerun is a new incremental execution against the current runtime state.
Execution never appends an empty cell automatically. Only one active cell is
sent to the runtime at a time. Markdown cells do not alter runtime state.
Terminal cells share the selected Python runtime with Kedi cells. Displayed
cell numbers follow notebook order and remain stable across reruns; inserting,
moving, or deleting cells recomputes the affected positions. Terminal cells
stream standard output and standard error into their output area while running.
Creating or opening a notebook document does not execute its cells, and the UI
has no hidden replay or implicit run-all path. The downloaded `.kedinb` document
contains source cells, not a serialized Python process.

Moving focus does not collapse cells or replace their editors with plaintext;
all visible cells remain editable, highlighted, and independently runnable.
Each cell header can convert that cell between Kedi, Markdown, and Terminal.
The eye control explicitly hides a cell when compact presentation is wanted;
the remaining row shows its hidden state and provides the corresponding show
action. This explicit hidden state is persisted in local drafts and `.kedinb`
documents.

The interrupt action terminates and replaces the current worker; source remains
editable, but the interrupted runtime state is intentionally discarded. Host
execution also has a 120-second limit, and abandoned sessions expire after 30
minutes. Notebook files, cell source, and retained inline output have explicit
size limits so a local document or verbose command cannot grow the browser
state without a bound.

The Kedi editor provides live Kedi and embedded-Python diagnostics, completion,
hover, references, rename, signature help, definition navigation, and runtime
error markers. A rename that would cross into an earlier notebook cell is
rejected rather than applying a partial edit. `Shift+Enter` runs the active cell;
save, insert, delete, and move commands are available from both the toolbar and
keyboard. Markdown rendering supports common text, list, quote, link, and code
constructs while keeping raw HTML disabled.

Execution is non-transactional, just like direct `InteractiveSession.execute()`.
If a cell performs a side effect or creates a binding before a later statement
fails, that completed state can remain in the session. Rerunning a successful
or failed cell is a new execution attempt rather than a rollback.
Starting a new runtime session clears live execution state and marks Kedi cells
as unexecuted.

#### Durable Session Snapshots

`kedi.dump_session(session, path)` defaults to a complete, pickle-free
`format="portable"` snapshot when the logical session can be restored without
replaying executable fragments. `kedi.load_session(path)` reconstructs
declarations and native values, then continues with the next cell.
`InteractiveSession.dump()` and `InteractiveSession.load()` expose the same
operations:

```python
from pathlib import Path

import kedi


snapshot = Path("work.kedi-state")
with kedi.interactive() as session:
    session.execute("[base: int] = `40`")
    session.execute(
        """
@add_two() -> int:
    = `base + 2`
""".strip()
    )
    kedi.dump_session(session, snapshot)

with kedi.load_session(snapshot) as session:
    session.execute("> show: `add_two()`")  # displays 42
```

Snapshots are strict and all-or-nothing. Before touching the destination,
`dump()` validates every fragment, environment binding, active profile,
conversation, and artifact boundary. If any value is not portable,
`SessionDumpError` lists the rejected state and no partial snapshot is
published. An existing destination remains unchanged. Successful writes use a
same-directory temporary file, `fsync`, and atomic replacement with mode
`0600`.

The value codec preserves scalar values, bytes, complex and decimal numbers,
UUIDs, dates and times, paths, regular expressions, lists, tuples, sets,
frozen sets, dictionaries with typed keys, and instances of source-backed Kedi
types. Procedure, type, and profile definitions are rebuilt from the source
stored in the snapshot. Fragment source digests and a document integrity hash
are verified during load. Snapshot format and Kedi versions must match.

An interactive session shares one conversation across its fragments, and a portable
snapshot keeps it: the completed turns and the native history of Pydantic AI and
LangChain lanes, so the restored session's next model call continues that
conversation.

Portable mode rejects the following state rather than silently dropping it:

- arbitrary Python callables, classes, generators, file/socket handles,
  threads, locks, tasks, futures, and unknown object instances;
- shared or cyclic mutable object graphs whose identity would be lost;
- dynamic approval handlers, non-importable lifecycle hook handlers,
  process-bound tool/profile bindings, active artifacts, artifact history, and
  native continuation state of other adapters, such as a Codex thread;
- imports of user modules and inline Python preludes, because rebuilding them
  would rerun module or Python initialization. Imports of Kedi's bundled
  modules (`filesystem`, `media`, `decisions`, ...) are allowed: they are part
  of Kedi, so the restored session replays them and binds their names again;
- runtime-scoped procedure/type declarations and type defaults that require
  Python execution.

Importable lifecycle hook handlers are stored by module and qualified name.
Restoring one imports its module, which runs that module's import-time code, so
a portable snapshot with hook handlers loads only with
`kedi.load_session(..., trusted=True)` or `kedi --idle --load PATH
--trust-snapshot`; without trust, loading stops before importing anything.

Adapters and executors are infrastructure rather than serialized state. Pass
them explicitly when restoring a snapshot that needs them:

```python
session = kedi.load_session(
    "work.kedi-state",
    adapter=adapter,
    executor=executor,
)
```

`load_session()` also accepts a keyword-only `session_type=` factory, which
defaults to `InteractiveSession`. Pass an `InteractiveSession` subclass when
the restored object needs application-specific session behavior.

Portable lifecycle hooks use module and qualified-name descriptors rather than
pickle. Only importable top-level functions are restorable in that mode;
lambdas, local functions, closures, bound methods, and handlers from `__main__`
reject the portable dump. Restoring hook handlers requires `trusted=True`
(`--trust-snapshot` in the CLI); without it, loading rejects the descriptors
before importing their modules. Resolving a trusted hook may run its Python
module's ordinary import-time code, although the hook itself is not called.
Portable snapshots without hook handlers do not require trust.

`dump()` also rejects an executing or closed session. Apart from resolving
documented import-addressable hooks, loading never executes old top-level
initializations, template calls, tool calls, or other side effects; only
source-backed declarations are compiled before saved values are installed.

For supported local Python object graphs, install `kedi[snapshots]` and explicitly
select Python mode:

```python
with kedi.interactive() as session:
    session.execute("[step: Any] = `(lambda n: lambda: n + 2)(40)`")
    session.dump("python-session.kedi-state", format="python")

with kedi.load_session("python-session.kedi-state", trusted=True) as session:
    session.execute("> show: `step()`")  # displays 42
```

Python mode uses one cloudpickle graph for user values and session-local
reconstruction of Kedi-owned objects. It preserves supported dynamic Python
classes/functions, shared closure cells and captured builtins, shared/cyclic
references, prelude namespaces, evaluated defaults, and initialized Kedi module state without replaying saved
prelude/module initialization or model/tool calls. Existing name-based procedure
wrappers retain their normal lookup behavior after redefinition.

The archive can also include completed Pydantic/LangChain single-lane history
and persistable artifacts. Artifact payloads are included, their original
expiry/release state is retained, and extracted files live with their owning
session or explicitly supplied conversation. Unsupported lanes and opaque
artifacts fail instead of being replaced with empty state.
Reserved or unfinished conversation turns also reject dumps. Failed restoration
attempts release all newly owned resources without closing caller-supplied owners
or replacing the original failure with a cleanup error.

**Python snapshots are executable code, not a safe data interchange format.**
Loading requires `trusted=True` before deserialization. User reducers, Python
package imports, and custom schema reconstruction hooks may execute; graph
values may contain credentials. Hashes detect corruption, not authenticity.
Archive member counts, directory boundaries, safe names and resource digests are
validated before executable graph deserialization; these checks do not sandbox it.
Python implementation/full version and Kedi/cloudpickle versions must match.
The snapshot also pins every installed distribution whose modules the graph
imports by reference, their runtime dependencies, and Pydantic; those versions
must match exactly. Unrelated packages may differ, be added, or be removed.
Local modules without an installed distribution are not version-checked. No
packages are installed automatically; external resources and compatible native dependencies
must already exist. This is not arbitrary cross-platform or cross-version migration.

Only the default local Python executor is supported for Python snapshots.
Notebook/bridged executors keep their existing portable behavior and never trust
uploaded Python snapshots implicitly. Open files/sockets, running tasks, threads,
generators, and other unsupported live resources reject Python dumps.
Adapters, executors, transports and thread pools are reconstructed or supplied,
not copied from the old process. Normal noninteractive execution is unchanged.

Interactive fragments do not accept package metadata, export directives, or
`@test`/`@eval` suites. Those constructs describe whole files or package/test
surfaces rather than an incremental runtime cell. The existing
`compile_program(...).run_main()` and normal file-execution paths are unchanged.

#### Terminal REPL

`kedi --idle` exposes the same incremental runtime as a Python-style terminal
REPL:

```console
$ kedi --idle
 /\_/\
( o.o )
 > ^ <
Kedi <version> on darwin
Type "help" for interactive help, ":show" to inspect a value, ":multiline" for a multiline fragment, ":dump" to save, or ":exit" to leave.
+++ [base: int] = `40`
+++ @add_two() -> int:
...     = `base + 2`
...
+++ :show `add_two()`
42
+++
```

While an input runs, the REPL shows what the agent says before each tool call, as it says it,
on a line marked `·`. These lines are progress, not output: they go to standard error, dimmed in
a color terminal, and a subagent's line starts with its name. They are the commentary that
Agent Stream Events publish, so adapters without commentary show none. The final answer stays
the program's own, and a stream shown with `> show:` prints its messages again as output.

A header ending in `:`, an open delimiter, an open Python fence, or an explicit
line continuation switches the next prompt to `... `. Tab inserts indentation
at that prompt. An empty continuation line submits the complete buffered
fragment; it is then executed exactly once. Simple complete lines execute
immediately.

`:multiline` opens a one-shot multiline editor even when the first line would
be a complete fragment. Press Enter once to start an empty line and Enter again
to submit the complete fragment. If the fragment still has an open block,
delimiter, inline expression, or Python fence, the editor keeps accepting
input. `Alt+Enter` forces submission so an invalid fragment can be returned to
the parser and diagnosed. After execution or an error, the REPL returns to the
normal `+++` line mode. Meta commands inside the multiline editor are treated
as Kedi source rather than terminal commands. Terminal copy and paste is
supported; pasted newlines, indentation, and blank lines remain part of the
fragment and do not submit it. Press Enter twice after pasting to execute it.

`kedi --idle` enables live syntax highlighting for Kedi and embedded Python
input by default. It does not start a language server and falls back to plain
input for unusually large fragments so typing remains responsive. Use
`kedi --idle --no-color` to disable input highlighting and REPL error colors;
a nonempty `NO_COLOR` environment variable also disables them. Redirected input
or output uses plain line input. The existing `--highlight` flag remains
supported. Highlighted, multiline, and ordinary input share the same REPL history.

`:show <expression>` is an IDLE alias for native `> show:`. It displays once
and continues without returning or introducing output captures. For example,
`:show <name>` renders a substitution, while ``:show `value` `` displays a
Python/Kedi value. Saved fragment sources use the native form.

`:dump` atomically saves the current interactive session. The first dump uses
an automatically generated path under `~/.kedi/sessions`; later dumps in the
same process update that path. On success the REPL prints the exact command for
resuming the snapshot:

```console
To resume session, run -- kedi --idle --load <session_path>
```

Start with `--record` to dump automatically before the process leaves through
`:exit`, `Ctrl+C`, `Ctrl+D`, or a `SystemExit` raised by inline Python. The dump
happens before session resources close, and a `SystemExit` status is preserved.
`--load <session_path>` restores the session and keeps recording subsequent
changes back to the same snapshot:

```bash
kedi --idle --record
kedi --idle --load ~/.kedi/sessions/idle-20260826T120000-ab12cd34.kedi-state
```

For Python snapshots, use `kedi --idle --snapshot-format python` (optionally with
`--record`) and resume with `kedi --idle --load PATH --trust-snapshot`.
`:dump` prints the required trust option and a code-execution warning. A loaded
Python session keeps Python recording mode unless `--snapshot-format portable`
is explicitly supplied; an unsupported conversion fails without overwriting the
existing snapshot. `--snapshot-format` requires `--idle`; `--trust-snapshot`
requires both `--idle` and `--load`.

Top-level results use `repr()` so native values remain visible without changing
their runtime semantics. `:exit` is the only textual exit command; Python's
`exit()` and `quit()` calls have no special meaning. `Ctrl+C` exits silently,
including during active execution, and `Ctrl+D` also closes the session.
Readline history is stored in `~/.kedi_history`; set `KEDI_HISTORY` to
choose another path. Adapter selection remains available through
`--adapter` (direct mode), `--agent` (agent mode) and `--adapter-model`. Interactive mode does not accept a source
file, `-c/--command`, program arguments, or test/eval/optimization modes.
`--record`, `--load`, `--highlight`, and `--no-color` are valid only with `--idle`.

For a dynamic policy, decorate a Python handler and return one explicit
decision. The decorator registers it as the default policy. Kedi passes an
immutable request; only `edit` may replace arguments:

```python
import kedi


@kedi.approval
def protect_writes(request: kedi.ApprovalRequest) -> kedi.ApprovalDecision:
    if request.tool_name == "write_report":
        return kedi.ApprovalDecision.edit(
            {**request.arguments, "path": "reports/latest.md"}
        )
    return kedi.ApprovalDecision.deny(reason="tool is outside this task")


with kedi.context(approval=protect_writes):
    run_task()
```

`McpServerSpec` is available from the root package for Python configuration:

```python
from kedi import McpServerSpec

kedi.configure(
    agent="pydantic",
    mcp_servers=[
        McpServerSpec(transport="http", url="http://127.0.0.1:8000/mcp"),
    ]
)
```

Runtime env precedence is:
1. configured tools and query/bind-local tools
2. Python call arguments
3. auto-injected `@kedi.type` classes
4. `kedi.configure(env=...)`
5. `kedi.context(env=...)` or query/bind `env=...`

Later entries override earlier entries. This lets explicit env values override
call arguments when you intentionally want to force a runtime type or value.

### Types and Tools

`@kedi.type` registers Python classes for Kedi type resolution:

```python
@kedi.type
class Person:
    name: str
    age: int


@kedi.type(inject=False)
class InternalPayload(BaseModel):
    raw: str
```

- Existing Pydantic models, Pydantic dataclasses, and standard dataclasses are
  registered as-is.
- Bare classes are converted with `dataclasses.dataclass` and then registered.
- `inject=True` is the default and makes the class available to Kedi programs
  in the same Python module. Use `inject=False` and pass `env={"Name": Type}`
  when you want explicit control.

`@kedi.tool` wraps Python callables for adapter tool registration. The callable
signature and docstring are used for schema and description metadata.

```python
@kedi.tool(
    name="search_docs",
    description="Search local project notes.",
    retries=1,
    retry_on=(TimeoutError,),
)
def search_docs(query: str) -> str:
    return "..."
```

Register tools through `kedi.configure(tools=[...])`, `kedi.context(tools=[...])`,
or per-callable `@kedi.query(tools=[...])` / `@kedi.bind(tools=[...])`. A Kedi
program still uses `> use: search_docs` to expose that registered callable to
the active prompt.

`retry_on` accepts `Exception` classes rather than names in the Python API.
Passing an empty tuple disables retries even when `retries` is positive. As on
the native surface, only callable-body failures are retried.

### Cache Helpers

```python
info = kedi.cache_info()
kedi.clear_cache()
```

`cache_info()` returns the number of parse and response cache entries.
`clear_cache()` clears both memory caches. Response caching is opt-in with
`cache=True`; parse caching is always source-hash based. Each cache retains at
most 1,024 entries and evicts the oldest inserted entry when full. The key
covers what the program receives, in its order (tools, bound arguments with
their defaults, registered types, the environment; container iteration order;
which arguments share an object), plus the resolved backend and profile,
fallback models and guards included. Execution limits such as
`loop_iteration_limit` are not part of it, and changes between calls to objects
keyed by identity (a `deque`, a callable instance) are not seen. Cached results are copied where
possible so one caller cannot mutate another caller's cached value.

## Telemetry

Kedi exposes a dependency-free telemetry seam and performs no telemetry work by
default. Install and enable the separate
`opentelemetry-instrumentation-kedi` package to publish native OpenTelemetry
spans and metrics:

```python
from opentelemetry.instrumentation.kedi import KediInstrumentor

KediInstrumentor().instrument()
```

The application owns its OpenTelemetry SDK, resource, sampler, and exporter.
Use `service.name=kedi`; Kedi emits instrumentation under `kedi.runtime`,
`kedi.agent`, and `kedi.artifacts` scopes. Logfire can be used as the configured
OpenTelemetry backend without changing Kedi's instrumentation API.

Runtime telemetry covers parse, compile, program execution, procedure calls,
and embedded Python. Agent telemetry covers agent/model runs, tool calls, MCP,
approvals, subagents, and dynamic workflows. Artifact telemetry covers storage,
reads, releases, expiry, cleanup, quota rejection, and context bytes avoided.
Pydantic AI instrumentation is enabled by default; HTTPX instrumentation is an
explicit opt-in.

History telemetry uses `process history` for deterministic Kedi history
selection after the configured threshold is reached and `compact history` for
an actual native or Kedi-owned compaction attempt. Merely configuring native
compaction does not create a span. Compaction spans report message and token
counts, reduction ratio, retained-prefix validation, checkpoint state, and
cache-epoch changes without recording history, summaries, checkpoint IDs, or
artifact IDs. Cache-read and cache-write token usage remains on the agent/model
telemetry and is not counted again as compaction usage.

The default privacy policy does not capture prompt/output content, binary
content, source paths or snippets, model request parameters, tool definitions,
exception messages, or stack traces. Each class requires its own explicit
capture option. `runtime_detail` accepts `"off"`, `"lifecycle"`, or
`"detailed"`; agent and artifact telemetry can be disabled independently.

See the dedicated **Telemetry** guide in the Kedi documentation for the full
configuration, span hierarchy, attributes, metrics, privacy rules, and
instrumentation lifecycle.

## Terminal-Bench 2.1 with Harbor

Kedi includes an official Harbor custom-agent bridge for running reproducible
Terminal-Bench 2.1 jobs. Harbor requires Python 3.12 or newer; install the host
integration separately from the task-container runtime:

```bash
python3.12 -m pip install 'kedi[terminal-bench]'
```

The host extra pins `codex-auth-helper==2.15.1` for credential management.
For Codex routes, the isolated task runtime installs
`codex-auth-helper[websocket]==2.15.1`. Keep `terminal-bench` separate from
`codex-model` and the development group: Harbor's LiteLLM dependency requires
OpenAI `<3`, while the WebSocket runtime requires OpenAI `>=3.8.0`.

Daytona runs require `DAYTONA_API_KEY` in the host environment or the current
directory's `.env` file. Codex-backed model routes use the host's existing
`codex login` session. Kedi refreshes the host credential when needed, derives
a short-lived access-only credential without the reusable refresh token,
transfers that credential into the ephemeral agent sandbox outside the task
workspace and logs, and removes it when the agent command exits.

Build the exact Kedi source first, then create an immutable manifest before
running any tasks. The manifest records the declared Harbor revision and freezes
the exact Harbor package version, Kedi commit and wheel digest, pinned
`tree-sitter-kedi` gitlink revision, model route, effort, model settings,
selected tasks, concurrency, retry and timeout policy, history, artifacts, and
compaction policy:

```bash
uv build
kedi-terminal-bench manifest \
  --output runs/pilot.json \
  --harbor-revision 389bd4f8ce796ef4a97de4b62675021e262c8e76 \
  --model codex/gpt-6-luna \
  --effort high \
  --kedi-wheel dist/kedi-<version>-py3-none-any.whl \
  --timeout-multiplier 1 \
  --agent-timeout-multiplier 1 \
  --verifier-timeout-multiplier 1 \
  --max-retries 0 \
  --task task-a \
  --task task-b
```

The manifest targets the official
`terminal-bench/terminal-bench-2-1@6` Harbor dataset by default. Task names may
use the short form, such as `fix-git`; Kedi converts them to Harbor's canonical
`terminal-bench/fix-git` task identifier when starting the job. Model settings
may be supplied as a JSON object with `--model-settings`. The manifest rejects
credential-like keys and token values; provider credentials come from Harbor's
model connection, while Codex-backed routes use the isolated auth handoff
described above. A manifest is content addressed and cannot be replaced with
materially different settings at the same path.

The setup and environment-build timeout multipliers are also explicit manifest
options. When retries are enabled, use repeatable `--retry-include` and
`--retry-exclude` options to freeze the eligible Harbor exception classes.
`--retry-all-exceptions` intentionally clears Harbor's default exclusion list.

Pass the recorded wheel to the run. Its SHA-256 must match the manifest, which
prevents a different Kedi build from entering the official task container:

```bash
kedi-terminal-bench run runs/pilot.json \
  --kedi-wheel dist/kedi-<version>-py3-none-any.whl \
  --jobs-dir runs/jobs \
  --job-name pilot-1
```

The wrapper invokes Harbor's normal `run` command with
`kedi.integrations.harbor:KediAgent`; it does not replace the official dataset,
container, timeout, grader, lock file, or resume mechanism. If `--jobs-dir` or
`--job-name` is omitted, Kedi uses `./jobs` and a name derived from the manifest
digest. The manifest is copied to `kedi-manifest.json` in that Harbor job
directory. Harbor's generated `lock.json` remains authoritative for resolved
task hashes, image digests, resources, and grader inputs. Together these two
files define the reproducible run contract.

Resume an interrupted Harbor job through its native lifecycle:

```bash
kedi-terminal-bench resume runs/jobs/pilot-1
```

Rerunning the original `kedi-terminal-bench run` command with the same manifest,
jobs directory, and job name is also restart-safe. If Harbor's `lock.json` or
`config.json` shows that the job started, Kedi invokes Harbor's native resume
path instead of creating a second job. A job whose final result accounts for all
trials is a no-op. A different manifest is still rejected.

Run the Harbor controller on a durable host. Daytona may provide the isolated
task environments, but a long-lived controller should not itself live in an
ephemeral task sandbox: provider shutdown can interrupt the boundary between a
completed agent and its verifier. On a durable host, the persisted Kedi manifest
and Harbor lock are sufficient to continue after a process or machine restart.

Before starting a real job, Kedi verifies that the selected `harbor` executable
reports the manifest's pinned Harbor version. `--dry-run` only prints the exact
command and therefore does not perform this executable check.

Each task runs a benchmark-neutral Kedi coding profile with stateful history and
file-backed Tool Artifacts enabled by default. The task agent receives bounded
foreground and background process tools, exact argv and explicit shell paths,
incremental process output reads, full artifact-backed logs, verification state,
and the regular sandbox-rooted filesystem tools. Terminal subprocesses do not
inherit provider credentials. A command that cannot be started is returned to
the agent as a recorded terminal result with exit code `127` when the executable
is missing or `126` when it cannot be executed; it does not abort the agent run.
The agent runtime is installed into an isolated, uv-managed CPython 3.11
environment, so task images with older Python versions or without development
headers do not determine whether Kedi and `tree-sitter-kedi` can be installed.
The configured command timeout is a hard ceiling: a larger `timeout_seconds`
requested by the model cannot extend it. For single-step Harbor trials, Kedi
reads the task's agent timeout and the trial's override, cap, and multiplier.
An explicit `runner_timeout_seconds` may shorten but cannot extend that budget.
The deadline starts when Harbor calls the agent, before instruction and credential
handoff; an absolute UTC deadline includes handoff and runner launch latency
(host and sandbox clocks must be synchronized). Harbor's outer timeout remains
authoritative. Direct calls without Harbor metadata may still set an explicit
runner timeout; multi-step phase budgets are not inferred automatically.
Kedi stops admitting commands during the finalization reserve before the deadline
so terminal evidence and the result record can be flushed. Pydantic and LangChain
adapter calls are also cancelled at that boundary, allowing active conversation
turns to unwind before cleanup. The outer timeout remains a hard fallback for
work that does not cooperate with cancellation; this does not extend the task
budget or turn a timeout into a successful result. In the last 20% of
the remaining runner budget, capped at 120 seconds, one terminal dictionary result
includes `execution_budget` with the remaining seconds and finalization reserve.
This does not change the tool's output, request another model turn, or rewrite
the system prompt or history. It is a one-time notice, not a deadline extension.
The agent deadline is separate from the lifetime of a service explicitly retained
for verification. Such services keep their bounded retention lifetime after a
successful handoff; failure, cancellation, and sandbox teardown still terminate them.
Benchmark approval is non-interactive: read-only and declared task-container
operations are allowed, while sensitive requests and tools outside the
benchmark allowlist are denied.

Background processes are session-owned by default and are terminated with their
complete process group when the agent finishes, fails, times out, or is cancelled.
An agent may call `retain_process` after a successful health check when an external
verifier must reach a service after the final response. Retention transfers that
tracked process to the surrounding execution rather than detaching it: output
continues into the same bounded logs, a fixed lifetime still applies, and failure
or execution teardown terminates the complete process group.

When a tracked command exits, remaining descendants in its process group are
terminated before draining its output. A foreground shell cannot leave an
untracked background service holding its output pipes open. Use the background
process tools and retention for services; their tracked main process must remain
running. The original command's exit code and captured output are preserved.

Task logs include `kedi-result.json`, `terminal-events.jsonl`, bounded command
summaries, complete capped terminal logs, artifact payloads, and redacted error
or cleanup records. Trial states distinguish normal completion, agent failure,
integration failure, controlled model-budget exhaustion, timeout, and
cancellation; failures also retain whether they occurred during setup, agent
execution, or teardown. Budget exhaustion preserves the current workspace for
the external verifier and exits successfully, so Harbor does not retry an
otherwise verifiable task merely because the agent reached Kedi's host safety
ceiling. Kedi token usage and cache usage are projected into Harbor's
`AgentContext` only after Harbor has synced the task-container logs back to the
host. If timeout or cancellation interrupts the aggregate invocation callback,
Kedi reconstructs completed request counts and token usage from the append-only
`model-requests.jsonl` evidence. Per-request provider cost is retained when the
provider reports it; Kedi leaves cost unknown rather than estimating a partial
value when any completed request lacks measured cost.

`setup-runtime.log` is written while bootstrap, managed-Python creation and
runtime package installation run, so a cancelled installation keeps its partial
output and the last started phase. `runner-exit.json` records the actual runner
process exit separately from `kedi-result.json` and Harbor's host-side completion.
These timestamps distinguish runtime work from process shutdown and delayed
host observation. Cancellation cleanup has a 25-second host-side timeout as
well as a remote command timeout; an unavailable sandbox must not cause an
unbounded cleanup wait. These are cooperative transport bounds, not a guarantee
that an unreachable sandbox was successfully cleaned up.

Use `--no-history` to run statelessly and `--no-artifacts` to disable artifact
admission for a controlled comparison. Stateful history always applies Kedi's
provider-native prefix-cache placement where supported; it is not presented as
a separately disableable provider behavior. Native compaction is opt-in through
`--compaction-mode native`, with an optional positive
`--compaction-threshold`. Subagents and dynamic workflows are intentionally not
part of this fixed benchmark profile until separate capability experiments
justify enabling them.

This integration defines the execution and evidence surface only. It does not
embed task solutions, report a Terminal-Bench score, or make an unofficial run
leaderboard-comparable.

## Command-Line and Environment Reference

Every `kedi` flag and subcommand is listed in the
[CLI reference](https://docs.kedi-lang.org/reference/cli/), and every
`KEDI_*` variable in the
[environment variable reference](https://docs.kedi-lang.org/reference/environment-variables/).

## Durable Runs

`kedi program.kedi --durable` records each finished step of a run in a journal on disk: model
requests, tool calls and the program's Python. A run that stopped continues under its name, and
finished steps are read back, not done again. Without `--run-id` Kedi makes the name, and says it:

```bash
kedi program.kedi --durable --run-id report-monday
kedi durable --list
```

- The prelude runs on every start, and its data stays what it was at the first one. Keep effects
  (send, write, delete) in a tool or a Python line: a prelude line that opens a file for writing
  stops the run.
- A value that is used up (a generator, a queue, a file read bit by bit) cannot be in the prelude.
- A tool or Python the run died in runs again with a warning; `--interrupted-tools ask` asks first.
  A tool that only reads (`risk: read_only`) never asks.
- A program that was edited stops the run. `--lenient` goes on with it, and asks before finished
  steps run again; `--go-back` lets them.
- It needs `kedi[durable]`, on Linux or macOS. See
  [Durable Runs](https://docs.kedi-lang.org/runtime/durable-runs/), also for what it does not
  cover yet.

## Command-Line Parse Helpers

Use `-c` to run Kedi source from the command line and `-p` / `--parse` to parse
without compiling or executing:

```bash
kedi -c "= done"
kedi -p -c "@broken("
kedi parse program.kedi
kedi program.kedi --parse
```

## Prompt Optimization Blocks

Mark specific template spans in a procedure for optimization using the `> optimize: name:` directive:

````kedi
@solve_math_problem(problem: str) -> int:
  # This template span will be optimized by the optimizer
  > optimize: parse_problem:
    >> Given the math problem: <problem>
    Parse it and extract: [num1: int] and [num2: int] and [operator: str]
  
  # Another span to optimize
  > optimize: compute_result:
    >> Calculate <num1> <operator> <num2>.
    The answer is: [answer: int]
  
  = `answer`
````

Rules:
- `> optimize: name:` must contain one indented template block starting with `>>`. A bare prompt without `>>` is a parse error. Continuation lines at the same indentation belong to that block and do not need another `>>`; the span executes as one logical model operation. Blank lines between prompt paragraphs are preserved, while blank lines before or after the block are allowed as layout whitespace.
- Multiple optimize spans can be defined per procedure.
- Optimization requires:
  1. A matching `@eval: procedure_name` suite with training data (`> data:`)
  2. The `--optimize` flag, independently or together with `--eval`
  3. An optimizer selected via `--optimizer` (default: `mock`; select `gepa` explicitly)
- The optimizer uses training data to improve prompts iteratively.
- Test data (if provided) participates in validation and candidate selection. Keep separate untouched final evaluation data to measure generalization.

## Evolve Groups

`> evolve: name:` names a region of a procedure or of the top level whose body a
validated form can replace at run time. Without a form, the program runs as if the
directive were absent and sends the same model requests, byte for byte.

```kedi
@solve(problem: str) -> str:
  > evolve: planner:
    >> Break <problem> into steps: [steps: list[str]]
    [plan] << Turn <steps> into a short numbered plan.

  = <plan>
```

Rules:
- A group is scope-transparent: names its body binds stay visible after it, like
  `plan` above.
- The body may contain templates, raw invokes, bindings, control flow, tasks, and
  Python. It cannot return, define procedures or types, contain directives, or nest
  another group, including `> optimize:`.
- Group names are unique per module by qualified name, `<procedure>.<name>` or a
  top-level `<name>`, and share that name space with `> optimize:` spans.

Every group has an identity that does not depend on source lines:
`kedi:group:<module>:<qualified name>`. `<module>` is the module's import name as the
root program sees it: the root file's name without `.kedi`, a path such as
`services/profiles` for modules below it, or the package name. Adding lines above a
group keeps its identity. An `> optimize:` span is a group,
`kedi:group:<module>:<procedure>.<span>`, and so is a procedure that an `> auto:`
cache implements, `kedi:group:<module>:<procedure>`.

With telemetry enabled, each run records the group's active form as a `form` asset.
Its content is the body's canonical text: comments removed and indentation
normalized by nesting depth, template text kept exactly, since that is what the
model receives. Its fingerprint identifies the form, so comment-only and
indentation-only edits are not new forms. Each model call of the form is the
template `kedi:template:<module>:<qualified name>#<ordinal>`, numbered by its
position among the form's model calls, and links to the form.

### Forms

A form is a body for one group. The source body is the default form; a supplied form
runs in its place without changing the source file. A forms file maps group names to
forms. Groups of the root module are named by their qualified name, groups of an
imported module by `<module>:<qualified name>`:

```json
{
  "solve.planner": {"body": "forms/planner-3.kedi", "parent": "3fa2c19b...", "note": "one call"},
  "lib/helpers:helper.draft": {"text": "[answer] << Answer <x> in one word."}
}
```

- `body` names a file of unindented body statements, relative to the forms file;
  `text` holds them inline. Give exactly one.
- `parent` is optional: the 64-character fingerprint of the form this one derives from.
- `note` is optional: the producer's reason for the form.
- A form for a group or module the program does not have is an error.

```bash
kedi solve.kedi --forms forms.json
kedi solve.kedi --test --forms forms.json
```

From Python, pass the same mapping to `compile_program(program, forms=...)`, built with
`kedi.forms.load_forms(path)` or from `kedi.forms.Form(text, parent=..., note=...)`
values. `run_tests` and `run_evals` take `forms=` too, so a form can be checked against
the program's tests before it is used.

Before the program runs, each form passes a gate. A form that breaks a rule is
rejected with that rule, and nothing runs:

1. Parse: the form parses as the group's body under the same body rules. A form for
   an `> optimize:` span is exactly one template block, and a span that already runs a
   `.optimized.json` result takes no form.
2. Python: the form contains no Python, even when the source body does: no Python
   blocks or backtick statements, backtick expressions or types, Python conditions, or
   loops, whose iterables are Python. Kedi values are Python globals, so Python could
   bypass the interface rules. Move computation that needs Python out of the group.
3. Interface: the form binds every name that the source body binds and later code
   reads, with the same declared type. It reads only names visible at the group. It
   does not bind or reassign with `:=` a name visible before the group unless the
   source body does too.

The `form` asset records who produced the active form, as metadata `producer`:
`source`, `supplied`, `optimizer`, `codegen`, or `runtime`, together with `note` and
the declared parent as the asset's `parent_fingerprint`. None of them is part of the
form's identity: the same text is the same form whoever produced it. An optimizer
result runs as the optimizer's form, its prompt prefix ahead of the span's text, with
the span's source form as parent.

`runtime.propose_form(group, text, parent=..., note=...)` gates a form while the
program is loaded, for example one an agent or a search loop wrote. An accepted form
runs from the group's next execution in this process and returns its fingerprint; an
execution already inside the group finishes with the form it started with. A rejected
form raises `FormError` with the broken rule, and the active form keeps running. Saving
an accepted form, for example to a forms file, is the caller's job.

## AI-Generated Procedures

Define procedure signatures with an explicit `> auto:` block (replaces the old implicit `>` form):

```kedi
@summarize(texts: list[str]) -> str:
  > auto:
    Takes a list of text documents and produces a concise summary that preserves key information while reducing length by 80%
```

Spec lines are template text: `<`, `>`, `[`, `]` and backticks are syntax there, as in a `>>`
line, so `matches [0-9]+` or `when a < b` is an error that names the delimiter and its escape.
Rephrase such text (`a run of digits`, `when a is less than b`) or escape it (`\[0-9\]+`,
`a \< b`). The generator reads each spec line as written, escapes included.

The system will:
1. Generate test cases based on the specification
2. Implement the procedure iteratively until tests pass
3. Cache the implementation in `source.cache.kedi`

The generator is told that each argument is validated against its annotation before the body
runs, so its tests pass only values the annotations admit. When every stage fails, the error
names each failed procedure and its last failure (which step failed, and for failing tests the
first one with its error), also under `--quiet`.

Cache blocks become reusable only after tests pass and a completion marker is
written. Provisional or older unmarked blocks are regenerated. Exceptions and
cancellation clean up only the affected procedure's incomplete block; other
cached procedures are preserved.

Unknown `>` directives will raise a directive error. Valid directives include
`auto`, `data`, `test_data`, `metric`, `optimize`, `evolve`, `model`, `effort`, `skills`,
`instructions`, `mcp`, `profile`, `use`, `import`, and `export`.

## Complete Example with Explanations

````kedi
# Prelude block - runs once at startup, imports available everywhere
```
import random
import json

def format_result(value):
    return f"==> {value} <=="
```

# Top-level typed variable initializations
[threshold: float] = `0.5`
[max_items: int] = `10`

# Custom type definition
~SearchResult(query, score: float, items: list[str])

# Procedure with typed parameters and return type
@search(query: str, limit: int) -> SearchResult:
  >> Searching for "<query>" with limit <limit>...
  List relevant items for query "<query>" as [results: list[str]]
  
  # Python block for computation (note proper indentation!)
  [score: float] = ```
  # Calculate relevance score
  return min(1.0, len(results) / limit)
  ```
  
  # Side-effect Python line
  `print(f"Found {len(results)} results")`
  
  # Return native SearchResult object
  = `SearchResult(query=query, score=score, items=results[:limit])`

# Procedure using another procedure
@analyze(topic: str):
  # Call with native int argument
  [result: SearchResult] = `search(topic, max_items)`
  
  # Conditional logic in Python (properly indented with procedure)
  [status] = ```
  if result.score > threshold:
      return "Good"
  else:
      return "Poor"
  ```
  
  # Multiline return with continuation
  = Report complete for <topic> \
    with <`len(result.items)`> items \
    and score <`result.score`>

# Test definition with properly indented Python blocks
@test: search:
  > case: basic:
    ```
    result = search("test", 5)
    assert isinstance(result, SearchResult)
    assert result.query == "test"
    ```

# Evaluation with dataset-aware metric
@eval: search:
  > data: queries:
    = ```
    return [
      ("python", {"min_results": 3}),
      ("javascript", {"min_results": 2}),
    ]
    ```

  > metric: relevance(queries):
    = ```
    query = queries
    result = search(query, 10)
    meets_min = len(result.items) >= expected['min_results']
    return (result.score, f"Found {len(result.items)} items") if meets_min else (0.0, "Too few results")
    ```

# Main execution
= <analyze(Programming)>
````
