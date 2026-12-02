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

Every rule, a command shape it blocks, and why. The id is also the per-rule switch on the
configuration page and in `disabledRules`. Rules marked **(off)** ship switched off; the page switches
them on one by one and records them in `enabledRules`.

| rule | blocked sample | why |
| --- | --- | --- |
| `search.Select-String` | `Select-String -Path .\a.txt -Pattern foo` | Content search belongs to the `grep` tool; in the shell it walks the tree with no path scoping and no time budget. |
| `search.sls` | `sls foo` | `sls` is the `Select-String` alias, so it searches content the same way. |
| `search.findstr` | `findstr /s /n foo *.*` | The Windows-native equivalent of grep, run from the shell. |
| `search.grep` | `grep -rn foo src/` | GNU grep searches content in the shell; the `grep` tool applies a budget and path scoping. |
| `search.rg` | `rg -n foo .` | ripgrep from the shell escapes both the `grep` tool and the search budget. |
| `search.recursive-enum` **(off)** | `Get-ChildItem -Recurse .` | Recursive enumeration belongs to the `glob` tool. |
| `search.find` **(off)** | `find . -name "*.ts"` | The same walk through `find` / `tree`. |
| `read.Get-Content` | `Get-Content .\README.md -TotalCount 5` | Reading a file in the shell bypasses the `read` tool and its `offset` / `limit` control. |
| `read.gc` | `gc .\a.txt` | `gc` is the `Get-Content` alias. |
| `read.cat` | `cat .\a.txt` | `cat` is the `Get-Content` alias on Windows. |
| `read.type` | `type .\a.txt` | `type` is the cmd alias PowerShell resolves to `Get-Content`. |
| `read.more` | `more .\a.txt` | Pages a file inside the shell. |
| `read.head` | `head -5 .\a.txt` | Slices a file with an external tool. |
| `read.tail` | `tail -5 .\a.txt` | Same, at the end of the file. |
| `read.less` **(off)** | `less README.md` | Pages a file inside the shell. |
| `read.most` **(off)** | `most README.md` | Same pager through `most`. |
| `read.Import-Csv` **(off)** | `Import-Csv users.csv` | Reads and parses a file inside the shell. |
| `read.Import-Clixml` **(off)** | `Import-Clixml data.xml` | The same read for XML data. |
| `read.Import-PowerShellDataFile` **(off)** | `Import-PowerShellDataFile x.psd1` | The same read for PowerShell data files. |
| `write.cmdlet` **(off)** | `Set-Content -LiteralPath a.txt -Value x` | Writing files belongs to the `write` / `edit` tools. |
| `write.tee` **(off)** | `sed -i 's/a/b/' a.txt` | The same write through `tee` / `sed -i`. |
| `bypass.node-eval` | `node -e "const fs=require('fs');fs.readFileSync('a.txt')"` | Reads a file from a script body, where the filename stays hidden from the rules. |
| `bypass.python-c` | `python -c "print(open('a.txt').read())"` | The same read through Python. |
| `bypass.php-r` | `php -r "echo file_get_contents('a.txt');"` | The same read through PHP. |
| `bypass.dotnet-io` | `[IO.File]::ReadAllText('a.txt')` | The .NET file API reads the file without any shell command. |
| `bypass.invoke-expression` **(off)** | `iex 'Get-ChildItem'` | Evaluating a string hides the real command from every rule. |
| `bypass.nested-shell` **(off)** | `cmd /c "git status"` | A nested shell hides the command from every rule. |
| `wait.Start-Sleep` | `Start-Sleep -Seconds 5` | Blocks the tool call; probe the port or read the job later instead. |
| `wait.sleep` | `sleep 3` | `sleep` is the `Start-Sleep` alias. |
| `wait.blocking-api` | `[System.Threading.Tasks.Task]::Delay(20000).Wait()` | A .NET wait is the same spin written in another language. |
| `wait.cmdlet` | `Wait-Job -Id 1` or `timeout /t 5` | Both block until something else finishes. |
| `wait.spin-loop` **(off)** | `while ($true) { }` | Spins inside the shell; probe the port or register a job instead. |
| `pipeline.stderr-merge` | `go build ./... 2>&1 \| Select-Object -First 30` | PowerShell 5.1 turns native stderr into a terminating error the moment it is merged, and the pipe then keeps only a slice of the output. |
| `output.exitcode-only` | `go build ./... 2>$null; "build=$LASTEXITCODE"` | Throws the error output away and keeps only the exit code, so the log has to be re-fetched by re-running. |
| `job.wait` | `job_output` called with `wait: true` | Blocks the call; a job notifies when it finishes, so read it again later or probe the port. |

Two matching rules keep false positives down:

- Short aliases match in command position only (`^`, `;`, `&`, `(`, `{`, `$(`), so `Get-ChildItem -Type f`,
  `git gc` and `git log --grep=x` pass.
- A pipe does not open a command position for the readers and searchers (`head`, `tail`, `cat`, `more`,
  `grep`, `rg`): `git log | head -5` filters output, while `head -5 a.txt` is still blocked.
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
    enabledRules: []        # ids of the (off) rules switched on; the configuration page keeps this list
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

Builds with tsdown, then runs 62 command fixtures, 25 configuration assertions and 17 render checks
against the configuration page. `npm run typecheck` runs `tsc --noEmit`.

## Contributing

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). The release workflow derives
the package version from them and commits the bump together with `CHANGELOG.md`, so `version` in
`package.json` is not changed by hand. Issues and pull requests are welcome.

## License

MIT
