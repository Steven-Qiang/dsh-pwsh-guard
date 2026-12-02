# dsh-pwsh-guard

[![npm](https://img.shields.io/npm/v/dsh-pwsh-guard.svg)](https://www.npmjs.com/package/dsh-pwsh-guard)
[![release](https://github.com/Steven-Qiang/dsh-pwsh-guard/actions/workflows/release.yml/badge.svg)](https://github.com/Steven-Qiang/dsh-pwsh-guard/actions/workflows/release.yml)
[![license](https://img.shields.io/npm/l/dsh-pwsh-guard.svg)](LICENSE)

**English** | [简体中文](README.zh-CN.md)

A DeepSeek Harness plugin that makes one convention a hard constraint: **read files with `read`,
search with `grep`, locate files with `glob`** — not with shell text commands.

It registers a `ctx.tools.guard` over `pwsh`, `bash` and `ops_bash`. A call whose command line performs
file text I/O is rejected before it runs, and the rejection names the tool to use instead. Messages
follow the host locale, English or Chinese.

## What the model sees

```
[pwsh-guard] Blocked: `Get-Content` reads a file inside the shell
Matched: Get-Content README.md
Use the `read` tool (`offset` / `limit`); for server logs use the read-only MCP tools (`cat` / `tail` / `grep`).
(rule read.Get-Content; do not work around it with an equivalent construct; the user changes the pwsh-guard config if it must be allowed)
```

The rejection replaces the tool result, so the agent reads the alternative before it retries — the point
is to change the next call, not to fail gracefully.

## Rules

| id | group | blocks | use instead |
| --- | --- | --- | --- |
| `search.Select-String`, `search.sls` | textSearch | `Select-String`, `sls` | `grep` |
| `search.findstr`, `search.grep`, `search.rg` | textSearch | `findstr`, `grep`, `rg` | `grep` |
| `read.Get-Content`, `read.gc`, `read.cat`, `read.type` | textRead | `Get-Content` and its aliases | `read` |
| `read.more`, `read.head`, `read.tail` | textRead | `more`, `head`, `tail` | `read` |
| `bypass.node-eval`, `bypass.python-c`, `bypass.php-r`, `bypass.dotnet-io` | runtimeBypass | `node -e`, `python -c`, `php -r`, `[IO.File]::ReadAllText` that read files | `read`, `grep` |
| `wait.Start-Sleep`, `wait.sleep` | sleep | `Start-Sleep`, `sleep` | probe the port, read the job again later, `schedule_create` |
| `pipeline.stderr-merge` | stderrMerge | `2>&1` followed by a pipe | `$LASTEXITCODE`, `2>err.txt` |
| `job.wait` | jobWait | `job_output` called with `wait: true` | probe the port (`Test-NetConnection`, `curl`), or read the job again later |

Two matching rules keep false positives down:

- Short aliases match in command position only (`^`, `;`, `|`, `&`, `(`, `{`, `$(`), so
  `Get-ChildItem -Type f`, `git gc` and `git log --grep=x` pass.
- Quoted spans are ignored, so `git commit -m "stop using Select-String"` passes. Rules that inspect a
  script body (`node -e ...`) read the raw string.

## Configuration

All fields are optional.

```yaml
- id: pwsh-guard
  name: 'dsh-pwsh-guard'
  config:
    enabled: true
    language: auto          # zh | en | auto
    tools: [pwsh, bash, ops_bash]
    disabledGroups: []      # textSearch | textRead | runtimeBypass | sleep | stderrMerge | jobWait
    disabledRules: []       # rule ids switched off one by one; the configuration page keeps this list
    allowPatterns: []       # case-insensitive regexes run against the raw command; a match lets the call through
    rules: []               # extra rules, evaluated before the built-ins
```

`language: auto` follows `DSH_LOCALE`, then the host locale, then `LANG` / `LC_ALL`.

An extra rule takes a pattern plus optional metadata:

```yaml
    rules:
      - id: no-force-push
        pattern: 'git\s+push\s+--force'
        title: 'Force push is blocked'
        hint: 'Use --force-with-lease instead'
```

The page saves through the Host settings service; `cordis.patch.yml` stays the versioned record of the row.

### From the UI

The bundle ships a configuration page. Open **Plugins**, select `dsh-pwsh-guard`, then **Configure** on
its `pwsh-guard` row:

- toggle the guard and pick the message language;
- tick the inspected tools, and add another one by name as a tag;
- switch each rule on or off under its group heading, with a filter box, per-group **on**/**off** and a
  global pair; **Reset** fills the form with defaults until the next save;
- add extra rules — a regex, an optional title and optional flags;
- list allow patterns as tags.

An invalid regex is reported under the form and blocks the save, because the Host would otherwise drop
it silently. Saving writes through the Host settings service and applies to the next tool call — no
reload, no restart. The page also turns any earlier `disabledGroups` entry into the equivalent
`disabledRules` list, so after the first save the per-rule switches are the single source.

A rule added on the page carries one title for both languages. Use `cordis.patch.yml` when the English
and Chinese titles should differ.

## Install

In DSH, open **Plugins → Add plugin** and enter one of:

| What you have | What to enter |
| --- | --- |
| the npm package | `dsh-pwsh-guard` |
| the GitHub repository | `https://github.com/Steven-Qiang/dsh-pwsh-guard` |
| a local checkout | the absolute path of that directory |

An agent holding the plugin manager tool performs the same install:

```
plugin_manager action: install_bundle target: dsh-pwsh-guard
```

Requires DSH with `ctx.tools.guard` (`@deepseek-ai/cordis` 4) and, for the configuration page, the
settings service (`@deepseek-ai/dsh-settings`).

Reload after editing code or configuration, no restart needed:

```
plugin_manager action: set_plugin target: include:pwsh-guard enabled: false
plugin_manager action: set_plugin target: include:pwsh-guard enabled: true
```

Uninstall: `plugin_manager action: remove_bundle target: dsh-pwsh-guard`.

## Known gaps

- Command names inside quotes (`& "Select-String"`, `powershell -Command "Get-Content x"`) are not detected.
- `-EncodedCommand` is not decoded.
- `ops_bash --script_path` is checked by path only, not by script content.
- Directory listing (`Get-ChildItem`, `ls`, `dir`) is out of scope.
- Not a sandbox: protecting against destructive commands and secret reads is a different concern.

## Development

```
npm test
```

Builds with tsdown, then runs 36 command fixtures, 22 configuration assertions and 14 render checks
against the configuration page. `npm run typecheck` runs `tsc --noEmit`.

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). The release workflow derives
the package version from them and commits the bump together with `CHANGELOG.md`, so `version` in
`package.json` is not changed by hand. Issues and pull requests are welcome.

## License

MIT
