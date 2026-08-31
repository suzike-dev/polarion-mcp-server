# Polarion MCP Server

[![CI](https://github.com/suzike-dev/polarion-mcp-server/actions/workflows/ci.yml/badge.svg)](https://github.com/suzike-dev/polarion-mcp-server/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-1.9.0-22d3ee)](CHANGELOG.md)
[![License](https://img.shields.io/badge/license-MIT-34d399)](LICENSE)
[![Node](https://img.shields.io/badge/Node.js-%3E%3D20-84cc16)](package.json)

这是一个面向需求工程、评审治理和模型追踪场景的私有 Polarion Model Context Protocol（MCP）服务器。安装到 Codex、Claude 或其他兼容 MCP 的 Agent Host 后，用户可以直接用自然语言读取、分析和维护 Polarion 项目内容；服务端通过目标 Polarion 自带的 SOAP Web Services 工作，不抓取网页、不读取浏览器 Cookie，也不绕过 Polarion 账号本身的项目权限和审计机制。

在读取与分析方面，它可以从根项目组递归发现项目组和当前账号可读项目，汇总项目中的 LiveDoc、工作项数量、最近文档活动和 SRS/SWR 候选；可以按关键词、车型规则、阶段顺序和最小条目数从多个明确项目发现需求文档，再按车型以“阶段、状态、版本、更新时间、条目数、稳定键”确定性选择最新版并解释每个落选原因。它还可以枚举或按 Module 查询条件筛选 LiveDoc，读取文档、需求和工作项详情，并获取当前用户、项目成员、负责人、评论、审批、附件元数据、字段历史、项目基线、工作流动作和追踪角色。

对于离线证据，它支持一次调用统一导出 PDF、确定性 JSON、保真离线 HTML、结构化 Markdown/Obsidian 页面、附件资源映射和证据报告。Markdown 会保留章节层级、需求 ID 追踪标记、合并单元格展开后的表格、图片、颜色与上下标语义；质量门禁检查 frontmatter、标题跳级、需求覆盖率、重复 ID、表格错列、缺图、空章节和超长行。附件映射记录工作项、附件 ID、原文件名、MIME、来源 URI、相对路径、字节数和 SHA-256；证据报告再逐个校验 PDF/JSON/HTML/Markdown/二进制格式，汇总覆盖率和哈希清单。批量导出支持 dry-run、SHA-256 计划摘要确认、运行清单、数量/容量上限、有限重试、同一 `run_id` 断点续跑，以及逐文档 Markdown 质量和证据闭环。所有文件只写入隔离导出根目录，同名异内容时拒绝覆盖。

在写入与治理方面，它支持在项目级或指定 Polarion LiveDoc 中创建需求、任务等工作项，选择性修改已有工作项的标题、描述、类型和状态，以及在精确确认后删除指定工作项；同时支持新增和解决评论、维护负责人和审批状态、上传更新或删除附件、执行单项或批量工作流，以及建立或解除工作项之间的语义追踪关系。写入是正常业务能力，并非默认关闭；管理员仍可通过只读模式、项目白名单和文档白名单进一步限制部署范围。

所有写操作共用一套防误操作机制：必须显式指定项目或 Polarion 页面上下文，提供与目标对象绑定的精确确认值；批量操作使用预览摘要绑定实际执行清单；支持时可提供 `expected_updated` 做写前漂移检查；执行后重新读取目标字段、状态、关系或对象存在性，验证服务器最终结果。凭据不进入仓库或 `config.toml`，Windows 安装流程使用 DPAPI 绑定当前用户加密；升级测试使用隔离临时工作项和临时模型，不拿既有正式需求做写入试验。

对于 MATLAB/Simulink，它既提供 Polarion ↔ Simulink 外置追踪桥，也能把一个 LiveDoc 直接整理为 Simulink Requirements 可导入需求包。需求包按 Polarion 大纲计算真实父子关系，不依赖 SOAP 返回顺序；合并工作项描述与 LiveDoc 段间正文，保留安全表格、列表和内嵌图片，并把“真正空正文”和“导入丢失”分开审计。模型、测试、需求集工件分别使用 `implements`、`verifies`、`references` 语义生成确定性追踪清单。配套 MATLAB helpers 可创建隔离 `.slreqx`，建立模型元素 `Implement`、Simulink Test 用例 `Verify` 链接，审计覆盖并生成追踪矩阵；链接保存在外部 `.slmx` 中，避免为了追踪改写正式 `.slx`。

v1.9.0 增加了面向真实业务读取的分层能力探测，不再把“WSDL 可达或 SOAP 登录成功”误当成“项目、LiveDoc、工作项和附件都可读”。新工具会逐项报告认证、项目读取、文档读取、工作项读取和可选附件字节下载结果，并明确标出目标 SOAP 不支持枚举 LiveDoc 模块级附件。Simulink 需求包现在默认要求图片完整：发现模块级 `attachment:` 缺口时先生成恢复计划，并可同时保留 Polarion 原生 PDF 作为只读恢复来源；只有传入逐文件校验字节数和 SHA-256 的隔离恢复清单后才生成完整包。显式关闭完整性门禁时仍可生成部分包，但会保留未解析清单，不会伪装为完整。

> Windows 提供一键安装和 DPAPI 凭据加密。Linux/macOS 可以使用 Node.js 与环境变量手动运行。仓库不包含任何账号、密码、token、cookie、私有服务器地址、项目 ID 或需求正文。

![Polarion MCP 能力全景](docs/images/capability-overview.svg)

上图按真实调用链展示当前能力全貌：MCP Host 接收用户任务和 Polarion 页面上下文，51 个工具覆盖分层权限探测、项目发现、SRS 选优、PDF/JSON/HTML/Markdown/DOCX/附件统一导出、历史基线、结构化测试用例、质量门禁、需求治理、Simulink Requirements 需求包和模型/测试外置追踪。导出产物受隔离根目录、容量上限、格式校验、哈希和拒绝冲突覆盖约束；Polarion 写操作使用确认、范围、漂移预检和独立回读机制。

高频写入场景中，支持在指定 Polarion LiveDoc 内创建、修改或删除工作项；也支持读取真实自定义字段定义、类型安全写入字段，以及批量创建测试用例、用结构化表格保存步骤并自动关联需求。批量创建默认 `execute=false`，正式执行必须通过完整预检并提交摘要绑定的确认串。

## 主要能力

![Tool map](docs/images/tool-map.svg)

| 能力组 | 工具 | 说明 |
|---|---|---|
| 连接与上下文 | `polarion_status`、`polarion_probe_read_capabilities`、`polarion_get_current_user` | WSDL/认证状态、项目/文档/工作项/附件业务读取能力和当前审计身份 |
| 项目发现与摘要 | `polarion_list_accessible_projects`、`polarion_list_project_groups`、`polarion_get_project_summary` | 递归枚举项目/项目组，统计 LiveDoc、已计数工作项、最近活动和 SRS 候选，并标明统计是否完整 |
| SRS 识别与选择 | `polarion_find_srs_documents`、`polarion_select_latest_srs` | 多项目发现 SRS/SWR 候选，按车型和确定性优先级选择最新版，保留跳过、落选与错误证据 |
| 文档与需求 | `polarion_get_document`、`polarion_list_documents`、`polarion_query_documents`、`polarion_list_document_requirements`、`polarion_get_work_item`、`polarion_query_work_items` | LiveDoc 枚举、条件筛选、文档内容和工作项查询 |
| 只读导出 | `polarion_export_document`、`polarion_export_document_pdf`、`polarion_export_document_snapshot`、`polarion_export_document_markdown`、`polarion_export_document_assets`、`polarion_export_documents_batch`、`polarion_export_simulink_requirements_package`、`polarion_get_attachment` | 统一导出、原生 PDF、确定性 JSON、保真 HTML、Markdown/Obsidian、附件映射、Simulink 需求包与可续跑批量清单 |
| 人员 | `polarion_list_project_users`、`polarion_list_allowed_assignees`、`polarion_manage_work_item_assignee` | 成员检索与负责人维护 |
| 评审治理 | `polarion_add_work_item_comment`、`polarion_set_comment_resolved`、`polarion_manage_work_item_approval` | 评论和审批闭环 |
| 证据与审计 | `polarion_validate_markdown_export`、`polarion_generate_evidence_report`、`polarion_manage_work_item_attachment`、`polarion_get_work_item_history`、`polarion_query_baselines` | Markdown 质量门禁、导出证据报告、附件维护、字段历史和基线 |
| 工作流 | `polarion_list_work_item_actions`、`polarion_perform_work_item_action`、`polarion_batch_workflow` | 单项及最多 50 项全量预检后批量流转 |
| 追踪关系 | `polarion_list_link_roles`、`polarion_add_work_item_link`、`polarion_remove_work_item_link` | 工作项间语义追踪 |
| Simulink | `polarion_export_simulink_requirements_package`、`polarion_manage_simulink_trace`、`polarion_batch_simulink_trace`、`polarion_sync_simulink_trace` + `matlab/*.m` | LiveDoc 需求包、`.slreqx` 导入、单项/批量/声明式同步、模型实现、测试验证和矩阵 |
| 生命周期 | `polarion_create_work_item`、`polarion_update_work_item`、`polarion_delete_work_item` | 创建、选择性修改与删除 |

每个 MCP 工具的 description 同时写明“能做什么”和“什么用户诉求下应调用”，并区分容易混淆的相邻工具，帮助 Agent 正确自动选型。完整触发场景见[工具参考](docs/TOOLS.md)。

完整验证边界见 [功能覆盖矩阵](docs/FUNCTIONAL-COVERAGE.md)。

## SRS 候选发现与最新版选择

`polarion_find_srs_documents` 只扫描调用者明确给出的项目集合，使用可配置关键词、阶段顺序、车型匹配规则和最小工作项数量识别候选；结果保留每个项目的扫描范围、截断标记、跳过原因和项目级错误。`polarion_select_latest_srs` 不访问 Polarion，只对候选清单做确定性选择，因此同一输入必然得到同一输出，并逐项解释阶段、状态、版本、更新时间或条目数方面的落选原因。

这两个工具当前明确读取 Polarion `head`。返回值包含 `source_revision: "head"`、`baseline_revision: null` 和基线说明；在尚未提供明确 baseline revision 的情况下，工具不会把当前数据冒充为基线结果。

## 结构化与批量文档导出

`polarion_export_document` 是首选统一入口，可按需组合 PDF、JSON、HTML 和 Markdown，并选择附件资源与 JSON/Markdown 双格式证据报告。`polarion_export_document_snapshot` 保留兼容入口；`polarion_export_document_markdown` 和 `polarion_export_document_assets` 分别用于只取知识库页面或附件资源包。快照包含文档元数据、首页内容、按文档顺序排列的全部工作项、描述、关系、自定义字段和附件清单；`include_attachments=true` 时，附件会写入按工作项分区的资源目录并生成完整映射清单。HTML 对富文本做白名单清洗、把已下载图片改写为本地相对路径，并使用限制性 CSP。

`polarion_validate_markdown_export` 可独立复核已有 Markdown、JSON 快照和附件映射；`polarion_generate_evidence_report` 可对隔离目录中的任意导出集合生成格式有效性、字节数、SHA-256、工作项覆盖率与缺图汇总。两者只允许读取 `POLARION_EXPORT_ROOT` 内的普通文件，并拒绝路径穿越或符号链接逃逸。

`polarion_export_documents_batch` 采用两阶段调用：先以 `execute=false` 生成规范化计划和 64 位 SHA-256 `request_digest`，用户确认后再用相同参数、`expected_digest` 和 `run_id` 执行。每个文档独立记录成功、失败、尝试次数、工作项数、附件数和产物；不可变检查点用于中断恢复，全部完成后生成稳定 `manifest.json`。重复调用相同 `run_id` 会跳过已完成文档并复用相同内容，若计划摘要或内容发生变化则拒绝继续。

批量能力默认最多 20 个文档，并可显式设置文档数、单文档/总工作项数、附件数、附件总字节数、重试次数和节流间隔。它现已支持 Markdown profile，并为每个成功文档自动生成质量结果和证据报告。只有超时或临时传输错误会自动重试；权限、未找到、超限等错误直接进入清单，避免无意义重放。

## Simulink 与测试追踪

`polarion_export_simulink_requirements_package` 是需求进入 Simulink 的首选入口。它输出稳定 ID、父项 ID、Polarion 类型、Simulink Requirements 类型、安全富文本、内容来源、图片解析状态以及模型/测试工件追踪清单。`matlab/polarionImportSimulinkRequirementsPackage.m` 只创建新的需求集，目标存在时拒绝覆盖；导入后验证数量、唯一 ID 和全量覆盖。模块级图片不属于 Tracker 工作项附件，目标 SOAP 无法直接枚举时会输出恢复计划和可选原生 PDF 证据，并默认拒绝生成缺图包；恢复清单中的每个文件都要重新核对大小和 SHA-256，不会用同名工作项附件猜测成功。

v1.2.1 已实际通过 MATLAB R2023b 与 R2025b MCP、Requirements Toolbox、Simulink Test 和 Simulink Agentic Toolkit 双版本验证；默认优先选择 R2023b。测试为隔离模型元素建立 `Implement` 链接，为隔离 Simulink Test 用例建立 `Verify` 链接，导出可供 MCP 使用的声明式清单，并用 `model_overview`、`model_read` 读取真实隔离模型。正式 `.slx` 和正式需求均未改动。

- 点击模型元素可导航到 Polarion 工作项；Polarion 侧可挂接模型/测试对象 URL。
- 需要 Requirements Toolbox 的实现/验证覆盖率时，优先导入 Polarion ReqIF/ReqIFZ 为可更新的引用需求；URL 直链只解决导航，不替代语义化需求集。
- 可继续把 Simulink Test 用例以 `Verify` 关系接到同一引用需求，并把报告作为附件回传。
- `polarion_batch_simulink_trace` 最多接收 100 条映射，先回读所有工作项并生成 SHA-256 摘要；执行确认与项目、操作、数量和摘要绑定，防止预览后映射清单被替换。
- `polarionExportTraceManifest` 使用 `slreq.getExternalURL` 从 Requirements Toolbox 的真实链接源导出模型/测试导航清单，不手工拼接模型路径。
- `polarion_sync_simulink_trace` 将期望清单与 Polarion 当前状态对账，分类输出新增、删除、角色变更、冲突和无变化项；只管理显式工作项范围、URL 前缀和角色，摘要绑定当前状态。写前更新时间检查是 best-effort 预检，并非服务器端原子 CAS；Polarion 超链接 SOAP 不支持条件写，因此中断时只返回已确认日志和未知项，不自动回滚，必须重新预检并再次确认。
- 追踪入口仅接受安全的 HTTP(S) URL；拒绝可执行的 `matlab:` URL。对于本机 MATLAB 导航服务，仅接受 Requirements Toolbox 生成的 `rmiobjnavigate`/`rmitmnavigate` 入口。
- 清单导出会拒绝“模型块作为 Verify 来源”等语义错误；空期望清单必须显式保留 `ManagedUrlPrefixes`，以便安全清除远端最后一批托管链接。
- 详细做法与边界见 [Polarion 与 Simulink 追踪](docs/SIMULINK-TRACEABILITY.md)。

## 工作原理

![Architecture](docs/images/architecture.svg)

MCP 进程不抓取网页、不读取浏览器 cookie，也不绕过 Polarion 权限。浏览器自动关联只负责把当前 Polarion 标签页 URL 交给 MCP；需求数据的读取和写入仍全部通过 SOAP MCP 完成。

## Windows 一键安装

### 前置条件

- Windows 10/11
- Node.js 20 或更高版本
- Git
- Codex CLI（`codex` 命令可用）
- 可访问的 Polarion 服务器，其 `/polarion/ws/services/*?wsdl` 已开放
- 具有相应项目权限的 Polarion 账号或 PAT

### 1. 克隆

```powershell
git clone https://github.com/suzike/polarion-mcp-server.git
cd polarion-mcp-server
```

### 2. 安装与注册

交互式安装：

```powershell
.\scripts\install.ps1
```

安装器会：

1. 检查 Node.js、npm 和 Codex CLI；
2. 执行 `npm ci`、严格编译和测试；
3. 询问 Polarion 地址与认证方式；
4. 在 Windows 安全凭据提示中录入密码或 PAT；
5. 备份现有 `~/.codex/config.toml`；
6. 注册用户级 `polarion` MCP；
7. 验证 Codex 能读取新配置。

![Installation flow](docs/images/install-flow.svg)

非交互配置示例（凭据仍会通过安全提示输入）：

```powershell
.\scripts\install.ps1 `
  -BaseUrl "https://polarion.example.com/polarion" `
  -DefaultProject "MY_PROJECT" `
  -DefaultDocumentLocation "Requirements/Software Requirements" `
  -ExportRoot "$env:LOCALAPPDATA\PolarionMcp\exports" `
  -AuthMode password `
  -Force
```

安装完成后重启 Codex。

### 3. 检查环境

```powershell
.\scripts\doctor.ps1
codex mcp get polarion
```

## 凭据处理

![Credential flow](docs/images/credential-flow.svg)

凭据绝不会进入仓库或 `config.toml`。Windows 安装流程默认写入：

```text
%LOCALAPPDATA%\PolarionMcp\credentials.json
```

其中 secret 使用 Windows DPAPI 绑定到当前 Windows 用户加密，文件 ACL 禁用继承并只允许当前用户访问。MCP 启动时，launcher 将 secret 临时注入子进程环境，退出时立即清除。

重新设置凭据：

```powershell
.\scripts\setup-credentials.ps1 -AuthMode password
# 或
.\scripts\setup-credentials.ps1 -AuthMode access_token
```

不同 Polarion 服务器可能禁用 PAT SOAP 登录。此时应使用密码认证，或联系管理员启用 `AccessToken` 认证。

## 使用方法

重启 Codex 后，可以直接说：

```text
检查 Polarion 连接状态。
读取项目 MY_PROJECT 的需求文档 Requirements/Software Requirements。
读取工作项 REQ-123，并列出它的追踪链接。
查询 MY_PROJECT 中状态为 approved 的 requirement，最多返回 20 条。
```

### 当前浏览器项目自动关联

![Browser context flow](docs/images/browser-context.svg)

在支持浏览器控制的 MCP Host 中，可以说：

```text
读取当前浏览器打开的 Polarion 文档前 20 条需求。
```

Host 从当前激活标签页 URL 中取得 `#/project/{projectId}/...`，再把完整 URL 传入工具的 `polarion_url` 参数。MCP 会校验 URL 必须与配置的 Polarion 服务同源，并自动解析项目和 wiki 文档位置。

如果 Host 没有浏览器能力、同时存在多个无法判断的标签页，或当前标签不是 Polarion，则显式提供 `project_id`。

## 创建、修改与删除

![Write safety gate](docs/images/write-safety.svg)

从 v0.2.4 开始，创建、修改和删除是 MCP 的正常能力，无需额外开启写入开关。每次写操作仍必须显式指定目标，并提供与操作对象精确绑定的确认值。

管理员如需把某个部署固定为只读，或进一步限定可写范围，可以选择配置：

```powershell
$env:POLARION_WRITES_ENABLED = "false"                  # 可选：固定为只读
$env:POLARION_WRITE_PROJECT_IDS = "PROJECT_A,PROJECT_B" # 可选：项目白名单
$env:POLARION_WRITE_DOCUMENT_LOCATIONS = "Design/SWR"   # 可选：文档级白名单
```

白名单为空时不限制正常业务项目；配置项目白名单后，仅允许命中的项目。配置文档白名单后采用失败关闭策略：只有能明确证明 LiveDoc 位置且命中的写入才允许执行，无法证明文档归属的项目级写入会被拒绝。升级与真实写入自测仍必须使用隔离、可丢弃的 Sandbox，不得借测试修改现有正式需求。生产编辑应满足：用户明确授权、精确确认、可用时提供 `expected_updated` 并发保护，以及写后字段回读验证。

写工具不允许静默使用默认项目。必须显式传入 `project_id` 或 `polarion_url`，并提供精确确认值：

| 操作 | 确认值 |
|---|---|
| 创建 | `CREATE:<projectId>` |
| 修改 | `UPDATE:<projectId>:<workItemId>` |
| 建立追踪关系 | `LINK:<projectId>:<sourceId>:<role>:<targetId>` |
| 解除追踪关系 | `UNLINK:<projectId>:<sourceId>:<role>:<targetId>` |
| 删除 | `DELETE:<projectId>:<workItemId>` |
| 负责人 | `ASSIGNEE:<projectId>:<workItemId>:<operation>:<userId>` |
| 审批 | `APPROVAL:<projectId>:<workItemId>:<operation>:<userId>:<status-or-none>` |
| 附件 | `ATTACHMENT:<projectId>:<workItemId>:<operation>:<attachmentId-or-new>` |
| Simulink 追踪 | `SIMULINK_TRACE:<projectId>:<workItemId>:<operation>:<url>` |
| 批量 Simulink 追踪 | `BATCH_SIMULINK_TRACE:<projectId>:<operation>:<count>:<digest>` |
| 声明式 Simulink 同步 | `SYNC_SIMULINK_TRACE:<projectId>:<digest>` |
| 批量流程 | `BATCH_WORKFLOW:<projectId>:<actionId>:<count>:<digest>` |

示例对话：

```text
在 MY_PROJECT 创建一条 task，标题为“接口检查”。执行前先给我预览并询问确认。
```

Host 应先展示项目、类型、标题和描述；只有用户明确确认后才传入确认字符串。Polarion 仍会执行账号权限、类型配置、工作流和审计检查。

### 维护追踪关系

先读取目标项目允许使用的链接角色，再建立或解除关系：

```text
列出 MY_PROJECT 中可用的追踪关系角色。
使用 verifies 角色建立 REQ-123 到 TEST-456 的追踪关系；执行前展示目标并询问确认。
解除 REQ-123 到 TEST-456 的 verifies 关系；执行前展示影响并询问确认。
```

关系方向以源工作项为起点。建立和解除操作仅支持同一项目内的两个工作项，并在操作后重新读取源工作项，确认目标 URI 与角色确实出现或消失。

## 手动运行与其他 MCP Host

构建：

```powershell
npm ci
npm run build
```

Windows 推荐使用安全 launcher：

```powershell
$env:POLARION_BASE_URL = "https://polarion.example.com/polarion"
$env:POLARION_PROJECT_ID = "MY_PROJECT"          # 可选
$env:POLARION_NODE_PATH = (Get-Command node).Source
$env:POLARION_EXPORT_ROOT = "$env:LOCALAPPDATA\PolarionMcp\exports" # 可选；必须为绝对路径
.\scripts\start-secure.ps1
```

Linux/macOS 可由密码管理器或进程管理器提供环境变量，再运行：

```bash
export POLARION_BASE_URL="https://polarion.example.com/polarion"
export POLARION_AUTH_MODE="access_token"
export POLARION_ACCESS_TOKEN="$(your-secret-manager read polarion-token)"
node dist/index.js
```

不要把 secret 写入已跟踪的 `.env` 文件或 MCP JSON 配置。

## 更新与卸载

更新：

```powershell
git pull --ff-only
npm ci
npm test
npm run build
```

卸载注册但保留加密凭据：

```powershell
.\scripts\uninstall.ps1
```

同时删除当前 Windows 用户的加密凭据：

```powershell
.\scripts\uninstall.ps1 -RemoveCredentials
```

## 验证和开发

```powershell
npm test                 # 严格编译 + 单元/契约测试
npm run smoke            # MCP 协议和 51 个工具清单
npm run integration:matlab # 隔离 MATLAB/Simulink/Requirements Toolbox 闭环
npm audit --omit=dev --registry=https://registry.npmjs.org # 生产依赖漏洞检查
npm run integration:matlab:matrix                         # R2023b 优先，随后验证 R2025b
```

认证集成测试需要自行设置非秘密目标参数：

```powershell
$env:POLARION_BASE_URL = "https://polarion.example.com/polarion"
$env:POLARION_TEST_PROJECT_ID = "SANDBOX_PROJECT"
$env:POLARION_TEST_DOCUMENT_LOCATION = "Requirements/Test Document"
$env:POLARION_TEST_WORK_ITEM_ID = "REQ-1"
npm run integration:secure
```

真实写入自测与正常编辑采用不同的隔离规则。只有在得到明确授权，并确认允许在目标项目创建和删除脚本自有临时项、绝不把既有内容作为测试数据后才设置：

```powershell
$env:POLARION_TEST_PROJECT_ID = "MY_PROJECT"
$env:POLARION_TEST_SANDBOX_ACK = "ISOLATED_TEMP_ITEMS_ONLY:MY_PROJECT"
$env:POLARION_CONFIRM_LIVE_WRITE_TEST = "FULL_ISOLATED_GOVERNANCE_TRACE_TEST:MY_PROJECT"
npm run integration:write-self-test
```

每次运行只创建两条全新的项目级临时 `task`，验证字段修改、评论、工作项关系、附件、历史、Simulink 超链接、声明式同步和批量流程预检；只有项目提供安全可用的负责人、审批和流程前置条件时才完成对应现场写入，否则明确报告 partial。无论成功或失败，清理分支都会删除两条临时项并重新连接复查。测试不会把临时项加入 LiveDoc，也不会修改任何既有工作项；Polarion 仍可能保留测试审计历史。

## 已知条件与限制

- `polarion_query_work_items` 需要对应 SOAP 查询权限；有些账号能直接读取已知 ID，但不能执行全局 Lucene 查询。
- `polarion_query_work_items` 支持 `offset`/`limit`，并通过独立计数请求返回真实总数；当前通用SOAP接口没有原生offset，因此一次最多读取前1000条结果中的一个窗口。
- 工作项类型、状态和工作流因 Polarion 项目而异，创建工具不提供通用默认类型。
- 正式状态流转应先读取可用动作并使用 `polarion_perform_work_item_action`；直接更新 `status` 仅适用于用户明确要求且服务器允许直接字段修改的场景。
- 创建到 LiveDoc 的 SOAP 请求具有契约测试，但发布前没有在正式文档中执行破坏性验证。
- 当前浏览器自动关联由 MCP Host 编排，不是 MCP 直接读取浏览器。
- Windows DPAPI 安装脚本仅支持 Windows；其他系统使用环境变量或自行接入系统 keychain。

## 文档

- [安装与故障排查](docs/INSTALLATION.md)
- [架构](docs/ARCHITECTURE.md)
- [功能覆盖矩阵](docs/FUNCTIONAL-COVERAGE.md)
- [工具参数参考](docs/TOOLS.md)
- [Polarion 与 Simulink 追踪](docs/SIMULINK-TRACEABILITY.md)
- [安全模型](docs/SECURITY-MODEL.md)
- [变更记录](CHANGELOG.md)
- [贡献指南](CONTRIBUTING.md)
- [安全策略](SECURITY.md)

## License

[MIT](LICENSE) © 2026 suzike
