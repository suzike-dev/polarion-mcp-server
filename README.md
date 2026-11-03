# Polarion MCP Server

![Polarion MCP 1.10.0](docs/images/hero.svg)

[![CI](https://github.com/suzike-dev/polarion-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/suzike-dev/polarion-mcp-server/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-1.10.0-087f8c)](https://github.com/suzike-dev/polarion-mcp-server/releases/tag/v1.10.0)
[![Node](https://img.shields.io/badge/Node.js-%3E%3D22.12-43853d)](package.json)
[![License](https://img.shields.io/badge/license-MIT-64748b)](LICENSE)

让 Codex、Claude Code、Z Code 和其他兼容 stdio MCP 的客户端直接读取、分析和维护 Polarion，并把需求变成可追溯的离线文档、知识库和原生 Simulink Requirements 工件。

**1.10.0 · 69 个 MCP 工具。** 在 V1.9.1 基础上补齐持久化分页、后台导出与恢复、历史附件/PDF、模块图片、复杂表格与 Excel 往返、章节子树移动、知识库三方合并、需求影响分析和既有 `.slreqx` 增量更新。完整参数由实际 MCP 接口生成：[69 个工具的 JSON Schema](docs/TOOL-SCHEMAS.md)；使用语义见[工具参考](docs/TOOLS.md)，实际验收范围见[验证记录](VERIFICATION.md)。

## 能力全景

![从需求发现到原生工程工件](docs/images/capability-overview.svg)

| 需求场景 | 可以完成的工作 | 入口 |
|---|---|---|
| 定位项目与需求 | 项目组、可读项目、LiveDoc 统计；多项目 SRS/SWR 发现、确定性选优及落选原因 | `polarion_list_accessible_projects`、`polarion_find_srs_documents`、`polarion_select_latest_srs` |
| 连续阅读大文档 | 文档上下文、章节父子关系、段间正文、字段与附件；捕获后游标跨进程续页 | `polarion_get_document_context`、`polarion_read_work_items_page` |
| 导出可追溯证据 | 原生 PDF、JSON、HTML、Markdown/Obsidian、DOCX、附件清单、质量与哈希报告 | `polarion_export_document`、`polarion_export_document_docx`、`polarion_generate_evidence_report` |
| 读取历史基线 | 固定数字 revision 的文档、需求、附件、模块图片、PDF 和 Simulink 包；拒绝回退 HEAD | `polarion_export_document_baseline`，以及支持 `baseline_revision` 的导出工具 |
| 批量长任务 | 计划预览、分段执行、独立后台进程、取消、检查点、同计划续跑 | `polarion_export_documents_batch`、`polarion_get_export_run`、`polarion_cancel_export` |
| 图片与下载恢复 | 准确匹配模块资源、同源登录、来源清单；支持强 ETag 的 HTTP 分块续传 | `polarion_recover_module_assets` |
| 表格与 Excel | 表格分页、单元格/行列编辑、合并拆分、富文本保留、XLSX 导出和回导 | `polarion_manage_work_item_table`、`polarion_export_table_xlsx`、`polarion_edit_complex_table` |
| 模型接口对照 | 显式 I/O 映射、单位换算、缩放偏置、范围及数值精度核对 | `polarion_validate_model_interface` + MATLAB 接口清单 helper |
| 文档结构调整 | SOAP 或显式 REST 移动章节子树，确认父级/同级顺序，回读内容与关系 | `polarion_move_document_part` |
| 工作项治理 | 创建/修改/删除、自定义字段、评论、负责人、审批、附件、流程动作、追踪关系 | 生命周期、评审及工作流工具 |
| 测试与追踪 | 批量结构化测试用例、需求关联，模型/测试外置链接与声明式同步 | `polarion_create_testcases_batch`、`polarion_sync_simulink_trace` |
| 知识库与影响分析 | 快照差异、受管 vault 三方合并、人工区保留、跨项目适用性与测试证据 | `polarion_sync_vault`、`polarion_analyze_requirement_impact` |
| 原生需求集更新 | 新建 `.slreqx`；保留 SID/链接的增量同步、冲突检查、删除标记和备份 | `polarion_export_simulink_requirements_package` + MATLAB helpers |
| 运行诊断与恢复 | 构建版本/摘要、分层权限探测、写操作记录与未知结果核对 | `polarion_diagnose`、`polarion_inspect_write_operation` |

![69 个工具的工作流分组](docs/images/tool-map.svg)

## 安装：先取得经过校验的版本

运行要求 Node.js **22.12 或更高版本**。Windows 的安全启动器使用 Windows PowerShell 5.1 和当前用户 DPAPI；Linux/macOS 使用进程环境注入凭据。MATLAB helpers 需要相应 MATLAB、Requirements Toolbox；模型/测试链接还需要对应 Simulink/Simulink Test 产品。本轮原生需求集增强以 **R2023b** 验证。

从 [GitHub Releases](https://github.com/suzike-dev/polarion-mcp-server/releases) 下载 `polarion-mcp-server-1.10.0.zip` 及 `.sha256`，核对 SHA-256 后解压到固定目录，例如 `C:/Tools/PolarionMcp/1.10.0`。归档包含预编译 `dist`、源码、锁文件、脚本、MATLAB helpers 和文档，不包含凭据、业务导出或 node_modules。

```powershell
Get-FileHash .\polarion-mcp-server-1.10.0.zip -Algorithm SHA256
Expand-Archive .\polarion-mcp-server-1.10.0.zip -DestinationPath C:\Tools\PolarionMcp\1.10.0
Set-Location C:\Tools\PolarionMcp\1.10.0
npm ci --omit=dev --ignore-scripts
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup-credentials.ps1 -AuthMode password
```

已有当前用户的 DPAPI 凭据时可跳过最后一步。密码/PAT 在交互提示中输入，配置只保存非秘密环境项。源码开发使用：

```powershell
git clone https://github.com/suzike-dev/polarion-mcp-server.git
cd polarion-mcp-server
git checkout v1.10.0
npm ci --ignore-scripts
npm run verify
```

![安装与四步校验](docs/images/install-flow.svg)

### Codex

Windows 自动注册脚本仅负责 Codex。先安装生产依赖、确认归档校验通过，再运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 `
  -BaseUrl "https://polarion.example.com/polarion" `
  -DefaultProject "MY_PROJECT" `
  -DefaultDocumentLocation "Design/SWR" `
  -ExportRoot "C:\PolarionExports" -SkipBuild -SkipCredentials
```

源码安装可省略 `-SkipBuild`，脚本会安装完整依赖、构建并测试。已有同名注册项时，先备份并核对项目、文档及写入限制；`-Force` 会用本次参数替换该项，**不会自动继承旧项的其他环境设置**。需要保留只读策略或白名单时，使用下面的手动配置方式。

Codex 用户配置通常在 `~/.codex/config.toml`（设置 `CODEX_HOME` 时以其为准）：

```toml
[mcp_servers.polarion]
command = "C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"
args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", "C:/Tools/PolarionMcp/1.10.0/scripts/start-secure.ps1"]

[mcp_servers.polarion.env]
POLARION_BASE_URL = "https://polarion.example.com/polarion"
POLARION_NODE_PATH = "C:/Program Files/nodejs/node.exe"
POLARION_PROJECT_ID = "MY_PROJECT"
POLARION_DOCUMENT_LOCATION = "Design/SWR"
POLARION_EXPORT_ROOT = "C:/PolarionExports"
```

### Claude Code 与 Z Code

使用同一个已校验安装目录。Claude Code 用户注册通常位于 `~/.claude.json` 的 `mcpServers`，项目注册也可能来自 `.mcp.json`；Z Code 的配置格式由所用版本决定，当前 CLI 配置使用 `~/.zcode/cli/config.json` 的 `mcp.servers`。应通过客户端配置入口确认实际生效位置，保留其他服务器和不同项目的独立注册项。

下面是共用的**单个服务器对象**，在相应配置容器中以 `polarion` 为键插入。不要用它覆盖整个配置文件。

```json
{
  "command": "C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe",
  "args": ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", "C:/Tools/PolarionMcp/1.10.0/scripts/start-secure.ps1"],
  "env": {
    "POLARION_BASE_URL": "https://polarion.example.com/polarion",
    "POLARION_NODE_PATH": "C:/Program Files/nodejs/node.exe",
    "POLARION_PROJECT_ID": "MY_PROJECT",
    "POLARION_DOCUMENT_LOCATION": "Design/SWR",
    "POLARION_EXPORT_ROOT": "C:/PolarionExports"
  }
}
```

修改后重新连接对应 MCP；新进程调用 `polarion_diagnose`（默认不访问远端），核对 `package_version=1.10.0`、工具数量 69 和编译摘要，再调用 `polarion_status` 与业务只读探针。只改磁盘配置不代表已有会话加载了新版本。

### Linux/macOS 或其他 stdio MCP Host

使用 `node /absolute/path/to/dist/index.js`。由系统凭据管理器/进程管理器提供 `POLARION_USERNAME`、`POLARION_PASSWORD`，或 `POLARION_AUTH_MODE=access_token` 与 `POLARION_ACCESS_TOKEN`。不要将秘密放进命令历史、版本库或共享 MCP JSON。Windows 启动器也支持 `-CredentialPath` 指定当前用户可解密的凭据文件。

![凭据只在进程启动时解密](docs/images/credential-flow.svg)

## 配置与权限

| 环境项 | 默认与含义 |
|---|---|
| `POLARION_BASE_URL` | 必填，Portal 根地址；包含实例使用的 `/polarion`，不含凭据、查询或片段 |
| `POLARION_AUTH_MODE` | `password`；也支持 `access_token` |
| `POLARION_PROJECT_ID` / `POLARION_DOCUMENT_LOCATION` | 可选读取默认上下文；业务写入仍需明确项目 |
| `POLARION_NODE_PATH` | Windows launcher 使用的 Node 绝对路径 |
| `POLARION_EXPORT_ROOT` | 默认系统临时目录下 `polarion-mcp-exports`；建议明确设置持久绝对目录 |
| `POLARION_TIMEOUT_MS` | 默认 30000；整数 1000–120000 |
| `POLARION_WRITES_ENABLED` | 默认可写；显式 `false` 将部署限制为 Polarion 只读 |
| `POLARION_WRITE_PROJECT_IDS` | 可选，逗号分隔的写入项目白名单 |
| `POLARION_WRITE_DOCUMENT_LOCATIONS` | 可选，逗号分隔的文档白名单；归属不能证明时拒绝写入 |
| `POLARION_ALLOW_INSECURE_HTTP` | 非本机 HTTP 测试服务器需显式 `true`；正常部署使用 HTTPS |

工具参数 `output_directory` 是导出根目录内的相对路径。相同内容可以复用，不同内容禁止覆盖；快照、附件和检查点使用字节数与 SHA-256 复核。`polarion_sync_vault` 是明确目标目录的受管同步入口，另有备份、冲突和恢复约束。

## 三条常用工作流

### 1. 大文档与历史证据

让 Agent 先定位文档、查看读取能力，再导出或分页：

```text
读取 MY_PROJECT 的 Design/SWR，按章节解释正文与附件来源。
每次只展示 30 条，保留游标，后续从上次位置继续。
将指定数字 revision 的文档导出为 JSON、PDF 和附件包，并报告缺图、覆盖率和哈希。
```

分页在首次调用捕获数据，续页不重读前页；HEAD 捕获不是服务器原子基线。历史导出必须指定数字 `baseline_revision`；文档和工作项 URI、附件及模块图片均固定同一 revision，不用 HEAD 内容补缺。服务器在指定版本上即时生成的 PDF，其版式与字体仍由当前导出引擎决定，不能称作当年归档文件的原始字节。

批量导出先 `execute=false` 取得 `request_digest`，再用同计划、`expected_digest`、`run_id` 执行；`background=true` 启动独立 worker。取消在文档/附件边界生效，之后按原计划续跑。HTTP Range 仅在服务端提供强 ETag 等必要条件时启用；SOAP Base64 附件按完整文件恢复。

### 2. 修改表格、章节和工作项

![预览、确认、写入与独立回读](docs/images/write-safety.svg)

业务写工具要求明确项目、与目标绑定的确认值；复杂表格、章节移动、批量操作还要求预览摘要。授权可以沿用用户已明确批准的范围，工具确认值用于绑定实际参数。Polarion 始终执行账号、工作流和业务必填字段权限。

章节移动默认 SOAP；显式 REST 失败后不会换通道重放。回读检查身份、正文、自由正文、父子层级、同级顺序和关系。表格编辑保留非目标内容；Excel 往返以隐藏来源清单绑定原表，仅接受支持的值修改，公式或结构漂移会被拒绝。详见[表格说明](docs/TABLE-EXCHANGE.md)。

可选 `write_operation_id` 支持跨进程结果追踪；响应丢失时通过 `polarion_inspect_write_operation` 核对当前状态。写前更新时间检查是 best-effort 预检，不是服务器原子 CAS；未知结果不自动重放。

### 3. 原生 Simulink Requirements 与知识库

`polarion_export_simulink_requirements_package` 默认自动恢复模块图片并要求图片完整。包包含稳定 ID、父子层级、原始来源、安全富文本、图片清单和追踪信息。MATLAB 中使用：

```matlab
addpath('C:/Tools/PolarionMcp/1.10.0/matlab');
result = polarionImportSimulinkRequirementsPackage( ...
    'C:/PolarionExports/package.json', ...
    'C:/PolarionExports/Requirements.slreqx');
```

新建导入拒绝覆盖已有目标。既有需求集用 `polarionSyncSimulinkRequirementsPackage` 预览后增量更新，保留 SID 与人工链接；旧文件首次接管要求 `BasePackageFile`。文字开头的多行 HTML 经过显示适配，保留原始同步基线与比较符。详见[MATLAB 增量更新](docs/MATLAB-INCREMENTAL.md)与[追踪说明](docs/SIMULINK-TRACEABILITY.md)。

Obsidian 同步仅维护明确目标下的受管子树，保留人工区和人工编辑；冲突时整批不写，源删除保留证据。跨项目影响传播需要明确适用性，测试证据必须匹配需求摘要和工件版本；缺失结果保持 unknown/requires_review。详见[知识库与影响分析](docs/KNOWLEDGE-IMPACT.md)。

## 架构与浏览器上下文

![MCP、传输与原生工件](docs/images/architecture.svg)

服务器使用 TypeScript 与 stdio MCP。主体数据与写操作使用目标 WSDL 的 SOAP 接口；模块资源使用实例支持的 REST 或同源模块下载入口；章节移动也提供显式 REST。模块入口可使用已配置账号进行同源表单登录，不读取浏览器 Cookie。

![浏览器 URL 只提供目标上下文](docs/images/browser-context.svg)

浏览器能力由 Host 提供：Host 把当前页 URL 交给 `polarion_url`，服务端校验实例和项目一致性。仓库不包含浏览器扩展。协议与恢复状态详见[架构](docs/ARCHITECTURE.md)。

## 验证、升级与已知边界

```powershell
npm run verify
npm audit --omit=dev --registry=https://registry.npmjs.org
npm run package:release
```

`verify` 包含严格编译、单元/协议/故障恢复测试、69 工具烟测、SVG 和源码/历史敏感信息检查。原生 MATLAB、Excel 和真实 Polarion 验收另行记录，不能由单元测试替代。发布前复查与当前统计见 [RELEASE-REVIEW.md](docs/RELEASE-REVIEW.md)。

当前实例已验证授权临时 LiveDoc 的四次 SOAP 子树移动及对象清理；固定历史版本已读取 407 条需求、40 个工作项附件、9 张模块图片和 190 页 PDF；R2023b 完整需求集回读 457 条需求、456 条父子关系、155 处图片引用。本轮没有修改既有正式模型或正式需求。

部署边界：

- 权限取决于实例。SOAP 登录成功不等于 REST、查询、附件或写入均可用；目标实例 REST 资源返回 403，不能据此认定所有 Polarion 没有该 API。
- SRS 自动发现读取 HEAD；历史读取需要调用者给定数字 revision。通用查询窗口上限与持久化分页的捕获上限见各工具 schema；截断会明确报告。
- 模块 HTTP 续传、REST 章节动作和项目特有工作流需在目标实例满足合约/权限；跨主机共享目录没有分布式任务锁。
- 复杂 HTML、非法合并、未识别布局不会自动猜测。I/O 静态清单与影响报告不代表编译、MIL/SIL 或车辆验证。
- 最新原生增量与显示修复以 R2023b 验证；历史 R2025b 追踪验证不等于本轮全部功能已在 R2025b 重测。显示内容和警告已回读，未作逐像素视觉验收。

升级时安装新版本到独立目录、备份各客户端真实配置、只替换对应服务路径，保留默认项目、文档、只读策略与白名单。重新连接后逐个调用 `polarion_diagnose` 与业务只读探针；保留旧目录和配置备份可回退。`scripts/uninstall.ps1` 只移除 Codex 注册，`-RemoveCredentials` 还会删除当前用户的共享凭据，其他客户端可能仍依赖它。

**恢复记录兼容性：** 1.10.0 为批量计划和写操作记录绑定实例。旧版未绑定实例的批量清单须使用新 `run_id` 重新建立计划；旧写记录保留供人工核对，不在新连接上自动重放或回读。已有导出文件不会因此删除。

更多文档：[安装排障](docs/INSTALLATION.md) · [功能覆盖](docs/FUNCTIONAL-COVERAGE.md) · [能力详解](docs/COMPLETION.md) · [安全模型](docs/SECURITY-MODEL.md) · [更新记录](CHANGELOG.md) · [完整验证](VERIFICATION.md)。
