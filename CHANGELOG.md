# Change Log

All notable changes to the Kedi VS Code extension are documented here.

## [3.3.9] - 2027-01-02

### Changed

- The managed runtime installs Kedi 0.2.9: a conversation goes on when its tools, effort or settings
  change, a subagent that names no model runs on its caller's, and Claude Code reads only what the
  program names. Kedi has durable runs as a beta; they are started from the command line.

## [3.3.8] - 2026-12-27

### Changed

- The managed runtime installs Kedi 0.2.8: Kedi no longer turns OpenAI's storage off. OpenAI stores
  what its Responses API answers by default; `store: false` in `> settings:` turns that off.

## [3.3.7] - 2026-12-27

### Changed

- The managed runtime installs Kedi 0.2.7: `kedi.Capability.wrap` uses ready-made Pydantic AI
  capabilities and LangChain middleware; `> approval:` holds the tools of Pydantic AI capabilities;
  `openai/<model>` uses OpenAI's Responses API and stores nothing unless `store: true`; programs
  whose jobs waited for each other no longer hang.

## [3.3.6] - 2026-12-23

### Changed

- The managed runtime installs Kedi 0.2.6: a program run from the command line has artifacts on by
  default; `> auto:` tells the generator the parameter contract and names a failure's cause; a
  misused delimiter names its escape; a failure stops the jobs that have not started; fixes for
  Claude models (thinking under a changed system prompt, one harness session per conversation, tool
  arguments read as JSON). Backtick metadata in an `Annotated[...]` parameter is no longer reported
  as ignored.

## [3.3.5] - 2026-12-13

### Changed

- The managed runtime installs Kedi 0.2.5: OpenAI's, Google's and Cloudflare's decision models
  (`openai-decisions/`, `google-decisions/`, `cloudflare-decisions/`); a judge on a decision model
  guards and approves inside an agent run; `> guards:` holds a tool's result (`post_tool_use`) and
  the run's output (`output`); a judge or template that names the default model keeps it inside
  another model's run.
- The managed runtime installs Kedi 0.2.4 and tree-sitter-kedi 0.4.17: judges, guards and approval
  judges (`> judge:`, `> guards:`, `> approval: <judge>`).
- The managed runtime installs Kedi 0.2.3: a realtime session sends recorded audio at the pace it plays.

## [3.3.4] - 2026-12-09

### Changed

- The managed runtime installs Kedi 0.2.2, tree-sitter-kedi 0.4.15 and kedi-debugger 0.1.3.
- Highlighting for `> session` and `> close` (Kedi 0.2.2 sessions).
- Direct and agent mode (Kedi 0.2): the debug launch configuration takes `agent`, next to `adapter`.
- Highlighting for `> retries:` and `[x @tool]` captures. In the fallback grammar, arrows and comparisons such as `<-` and `<=` no longer start a substitution.

## [3.3.3] - 2026-11-30

### Changed

- The managed runtime installs Kedi 0.1.9 and tree-sitter-kedi 0.4.12.
- Releases reach Open VSX from the same tag workflow as the Marketplace.

## [3.3.2] - 2026-11-29

### Changed

- The Marketplace icon is the Kedi logo on a white tile, and `.kedi` files get a
  logo icon drawn for light and dark themes.

## [3.3.1] - 2026-11-29

### Changed

- The Marketplace listing is named Kedi Programming Language.

## [3.3.0] - 2026-11-29

### Added

- Debug Kedi programs from the editor through the integrated Kedi debugger;
  the managed runtime installs `kedi-debugger`.
- Run, test, evaluate and debug the current file from the editor title's run
  menu and the Command Palette. `@test:` and `@eval:` blocks have code lenses
  that run the file's tests or evaluations.
- Highlight capability, workflow and conditional profile members, and
  highlight Kedi files without a running language server.
- Show CodeMode preload diagnostics from the language server.

### Changed

- Published by the `kedi-lang` publisher as `kedi-lang.kedi`, named "Kedi".
  It replaces `dyigitpolat.kedi-vscode`; uninstall that one after installing
  this.
- The managed runtime installs `kedi==0.1.8`, `tree-sitter-kedi==0.4.11` and
  `kedi-debugger==0.1.2`, and reinstalls when these pins change.
- The README is written for the Marketplace; development notes moved to
  `CONTRIBUTING.md`.
- Harden the managed editor runtime and align it with directive value
  contracts.
- Bundle the current Kedi language specification, including typed raw invoke
  captures, workflow blocks, task groups and native tasks.

## [3.1.0] - 2026-09-20

### Added

- Provision a shared, managed Python 3.12 environment under
  `~/.kedi/editor-venv` on first activation.
- Add **Kedi: Select Python Interpreter** for switching between the managed
  runtime, the Microsoft Python extension's interpreter, and an explicit host
  Python executable.

### Changed

- Share installation locking and runtime validation with the Kedi Zed
  extension.
- Make the managed runtime the default and keep selected host environments
  read-only.
- Restart the language server when an opted-in Python interpreter changes.

## [2.1.0] - 2026-05-14

### Changed

- Package the VS Code extension without local Zed/tree-sitter build artifacts.
- Keep embedded Python feature documentation aligned with the implemented hover, go-to-definition, and references forwarding.
- Refresh README configuration guidance for the LSP-backed 2.x extension.
