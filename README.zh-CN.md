# dsh-pwsh-guard

[![npm](https://img.shields.io/npm/v/dsh-pwsh-guard.svg)](https://www.npmjs.com/package/dsh-pwsh-guard)
[![release](https://github.com/Steven-Qiang/dsh-pwsh-guard/actions/workflows/release.yml/badge.svg)](https://github.com/Steven-Qiang/dsh-pwsh-guard/actions/workflows/release.yml)
[![license](https://img.shields.io/npm/l/dsh-pwsh-guard.svg)](LICENSE)

[English](README.md) | **简体中文**

DeepSeek Harness 插件，把一条约定变成硬约束：**读文件用 `read`，搜内容用 `grep`，找文件用 `glob`**，
不要用 shell 文本命令。

插件用 `ctx.tools.guard` 注册全局守卫，覆盖 `pwsh`、`bash`、`ops_bash`。命令一旦在用 shell 做文件
文本 I/O，就会在执行前被拒绝，拒绝原因里写明该换哪个工具。拒绝文案跟随宿主语言，中文或英文。

## 模型看到什么

```
[pwsh-guard] 已拦截: `Get-Content` 在 shell 内读取文件
命中片段: Get-Content README.md
改用 `read` 工具 (`offset` / `limit`); 服务器日志用只读 MCP 的 `cat` / `tail` / `grep`.
(规则 read.Get-Content; 不要改用等价写法绕过; 确需放行由用户调整 pwsh-guard 的 config)
```

拒绝会替换掉工具结果，模型重试前就能看到替代写法——目的是改变下一次调用，而不是优雅地失败。

## 规则

| id | 分组 | 拦截 | 改用 |
| --- | --- | --- | --- |
| `search.Select-String`、`search.sls` | textSearch | `Select-String`、`sls` | `grep` |
| `search.findstr`、`search.grep`、`search.rg` | textSearch | `findstr`、`grep`、`rg` | `grep` |
| `read.Get-Content`、`read.gc`、`read.cat`、`read.type` | textRead | `Get-Content` 及其别名 | `read` |
| `read.more`、`read.head`、`read.tail` | textRead | `more`、`head`、`tail` | `read` |
| `bypass.node-eval`、`bypass.python-c`、`bypass.php-r`、`bypass.dotnet-io` | runtimeBypass | 脚本里读文件的 `node -e`、`python -c`、`php -r`、`[IO.File]::ReadAllText` | `read`、`grep` |
| `wait.Start-Sleep`、`wait.sleep` | sleep | `Start-Sleep`、`sleep` | 探测端口、过一会儿再读任务、`schedule_create` |
| `pipeline.stderr-merge` | stderrMerge | `2>&1` 之后又接管道 | `$LASTEXITCODE`、`2>err.txt` |
| `job.wait` | jobWait | `job_output` 传 `wait: true` | 探测端口（`Test-NetConnection`、`curl`），或过一会儿再读任务 |

两条判定规则用来压低误报：

- **短别名只在命令位置判定**（`^`、`;`、`|`、`&`、`(`、`{`、`$(`），所以 `Get-ChildItem -Type f`、
  `git gc`、`git log --grep=x` 都会放行。
- **引号内的文字不参与判定**，所以 `git commit -m "stop using Select-String"` 会放行；检查脚本内容的
  规则（`node -e ...`）看原文。

## 配置

所有字段都可省略。

```yaml
- id: pwsh-guard
  name: 'dsh-pwsh-guard'
  config:
    enabled: true
    language: auto          # zh | en | auto
    tools: [pwsh, bash, ops_bash]
    disabledGroups: []      # textSearch | textRead | runtimeBypass | sleep | stderrMerge | jobWait
    disabledRules: []       # 按规则 id 逐条关闭，配置页保存的就是这一项
    allowPatterns: []       # 不区分大小写的正则，跑在原始命令上，命中则整体放行
    rules: []               # 追加自定义规则，排在内置规则之前
```

`language: auto` 依次看 `DSH_LOCALE`、宿主 locale、`LANG` / `LC_ALL`。

一条追加规则由正则和可选元信息组成：

```yaml
    rules:
      - id: no-force-push
        pattern: 'git\s+push\s+--force'
        title: '禁止强推'
        hint: '改用 --force-with-lease'
```

配置页通过宿主设置服务保存；`cordis.patch.yml` 仍是这一行在仓库里的版本记录。

### 在界面里改

本插件带配置页。打开 **Plugins**，选 `dsh-pwsh-guard`，在 `pwsh-guard` 那一行点 **Configure**：

- 总开关与提示语言；
- 受管工具勾选内置项，其它填名字变成标签；
- 按分组逐条开关规则，带过滤框、分组「全开/全关」和全局「全部开启/全部关闭」；**恢复默认**只改
  表单草稿，保存后才生效；
- 直接追加规则——正则 + 可选标题 + 可选 flags；
- 放行正则，回车变成标签。

正则写错会在表单下方报出来并挡住保存，否则宿主会静默丢弃。保存走宿主设置服务，下一次工具调用就
生效，不用重载或重启。保存时还会把先前 `disabledGroups` 里的分组展开成等价的 `disabledRules`，所以
第一次保存之后，逐条开关就是唯一来源。

配置页里加的规则，中英文共用同一个标题；需要两种语言分别写，用 `cordis.patch.yml`。

## 安装

在 DSH 里打开 **Plugins → Add plugin**，按手里有什么填：

| 手里有什么 | 填什么 |
| --- | --- |
| npm 包 | `dsh-pwsh-guard` |
| GitHub 仓库 | `https://github.com/Steven-Qiang/dsh-pwsh-guard` |
| 本地 checkout | 那个目录的绝对路径 |

有 plugin manager 工具的 agent 走同样的安装：

```
plugin_manager action: install_bundle target: dsh-pwsh-guard
```

依赖带 `ctx.tools.guard` 的 DSH（`@deepseek-ai/cordis` 4）；配置页还需要设置服务
（`@deepseek-ai/dsh-settings`）。

改完代码或配置，重载即可，不用重启：

```
plugin_manager action: set_plugin target: include:pwsh-guard enabled: false
plugin_manager action: set_plugin target: include:pwsh-guard enabled: true
```

卸载：`plugin_manager action: remove_bundle target: dsh-pwsh-guard`。

## 已知缺口

- 引号包住的命令名（`& "Select-String"`、`powershell -Command "Get-Content x"`）检测不到。
- `-EncodedCommand` 不解码。
- `ops_bash --script_path` 只看路径，不看脚本体。
- 目录列举（`Get-ChildItem`、`ls`、`dir`）不在管辖范围。
- 不是沙箱：防破坏性命令与密钥读取是另一件事。

## 开发

```
npm test
```

先用 tsdown 构建，再跑 36 条命令用例、22 条配置断言和 14 条配置页渲染断言。`npm run typecheck`
跑 `tsc --noEmit`。

## 参与

提交遵循 [Conventional Commits](https://www.conventionalcommits.org/)。发版流水线据此推导版本号，并把
版本与 `CHANGELOG.md` 一起提交，所以不要手改 `package.json` 里的 `version`。欢迎提 issue 与 PR。

## 许可证

MIT
