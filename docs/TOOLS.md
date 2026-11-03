# Tool reference

完整参数、默认值和精确确认格式见由运行接口生成的 [69 个工具 JSON Schema](TOOL-SCHEMAS.md)。本页说明业务用途和选择方式。

## 本地增强开发入口

当前版本 `1.10.0` 共 69 个工具，基于 `V1.9.1`。具体参数和边界见 [能力补齐说明](COMPLETION.md) 及 [首三批增强说明](ENHANCEMENTS.md)。

| 工具 | 用途 | 主要参数 |
|---|---|---|
| `polarion_diagnose` | 构建标识、WSDL 方法清单、分层业务诊断 | `include_remote` 默认 false；可指定项目、文档、工作项 |
| `polarion_get_document_context` | 父子章节、段间正文、来源缺口和完整 JSON 产物 | `location`、可选 `work_item_id`、`max_work_items`、`output_directory` |
| `polarion_manage_work_item_table` | 单元格分页、矩形表增删行列、显式 I/O 校验、归属确认和写回 | `table_index`、`offset/limit`、`edits` 或 `structure`、`io_validation`、`document_location`、`execute`、`expected_digest`、`confirmation` |
| `polarion_get_export_run` | 读取检查点及续跑计划 | `run_id` |
| `polarion_compare_document_snapshots` | 字段、有效正文和层级差异；模型/测试复核候选 | `before_path`、`after_path`、可选 `trace_entries` |
| `polarion_sync_knowledge_snapshot` | 增量生成版本化知识节点和清单 | `snapshot_path`、可选 `previous_manifest_path` |
| `polarion_inspect_table_write` | 写入中断后的实际正文独立核对 | `prepared_path`（表格写入返回的 recovery_artifact.path） |
| `polarion_read_work_items_page` | 一次捕获、跨进程游标续读 | `project_id`、`document_location` 或 `query`、`cursor`、`page_size` |
| `polarion_recover_module_assets` | 自动取得准确模块图片及恢复清单 | `snapshot_path`、`transport`、容量上限 |
| `polarion_cancel_export` | 在文件边界暂停前台/后台任务 | `run_id` |
| `polarion_export_table_xlsx` | 原生 Excel 及隐藏来源清单 | `project_id`、`work_item_id`、`table_index`、可选文档范围 |
| `polarion_edit_complex_table` | 合并表操作、富文本、Excel 回导 | `operations` 或 `workbook_path`、`execute`、预览摘要与确认 |
| `polarion_validate_model_interface` | 与显式模型/字典接口对照 | `interface_manifest_path`、`io_validation`、明确转换和容差 |
| `polarion_move_document_part` | 预览/执行原生章节子树移动 | 项目、文档、工作项、`parent`、`before/after`、`transport=soap/rest`、摘要确认 |
| `polarion_sync_vault` | 受管子树三方合并、备份与恢复 | `snapshot_path`、明确 `target_root`、`execute`、`expected_digest` |
| `polarion_analyze_requirement_impact` | 多文档/项目影响路径和测试证据 | `snapshot_pairs`、`seeds`、关系/适用性/测试结果 |
| `polarion_inspect_write_operation` | 统一业务写记录及当前对象核对 | `write_operation_id`、`read_back` |
| `polarion_probe_extended_capabilities` | REST 文档资源权限与历史边界 | `project_id`、`document_location` |

`polarion_export_documents_batch` 的 `documents_per_call` 与 `attachments_per_call` 均默认 50；达到边界保存 paused，保持原计划、摘要及 run_id 续跑。`background=true` 使用独立 worker 自动推进分段。`polarion_get_export_run` 提供检查点、当前主机跨进程活跃状态及后台最近事件，状态查询不校验产物字节。业务写工具统一支持可选 `write_operation_id`，未知 mutation 结果禁止自动重放。

All schemas reject unknown fields. Read tools can use the configured default project; write tools require explicit `project_id` or `polarion_url` and an exact operation confirmation. Write capabilities are available normally. Optional administrator settings can make a deployment read-only or restrict writes to configured project and LiveDoc allowlists.

## Shared context fields

| Field | Type | Description |
|---|---|---|
| `project_id` | string | Explicit Polarion project ID |
| `polarion_url` | URL | Same-origin portal URL containing `#/project/{projectId}` |
| `response_format` | `markdown` or `json` | Human-readable or machine-readable text block |

If both project fields are supplied, their project IDs must match.

二进制导出工具还接受 `output_directory`，它只能是 `POLARION_EXPORT_ROOT` 下的相对目录。默认导出根目录是系统临时目录中的 `polarion-mcp-exports`。同一路径已有相同内容时直接复用；内容不同时拒绝覆盖。

## 自动路由原则

工具 description 既描述能力，也描述触发场景。Agent 应先根据用户意图区分：连接诊断、已知 ID 读取、条件查询、文档内盘点、流程动作判断、正式流程执行、新建、字段修改、新增评论、评论解决状态、关系角色查询、建立关系、解除关系和永久删除；写操作仍须用户明确提出相应变更并提供精确确认值。

## `polarion_status`

Checks WSDL reachability and authenticates when credentials are available. It does not verify that every project operation is authorized.

触发场景：排查连接、WSDL、认证或写入策略，或首次操作前确认环境是否可用。

## `polarion_probe_read_capabilities`

逐项只读探测 Tracker WSDL、SOAP 登录、项目元数据、LiveDoc 元数据、工作项和可选工作项附件字节。附件字节读取必须显式设置 `probe_attachment_content=true`，并受 `max_attachment_bytes` 限制。返回值把 `passed`、`failed`、`skipped` 和目标 SOAP 合约的 `unsupported` 分开；LiveDoc 模块级 `attachment:` 图片枚举当前明确为 `unsupported`，不能由登录成功推断为可读。

触发场景：`polarion_status` 已认证但实际项目、需求或附件读不到；大批量导出、Simulink Requirements 导入或自动化运行前需要确认当前账号的真实业务读取边界；或需要区分权限问题与目标 SOAP 合约能力缺口时使用。

## `polarion_get_document`

Additional field: `location` (optional only when the URL or configured default provides the document location).

Returns document ID, title, type, status, location, URI, and update timestamp.

触发场景：用户给出 LiveDoc/Module/Wiki 链接或位置，并询问文档本身的标题、状态或位置等元数据；读取文档内需求列表时不要使用此工具。

## `polarion_list_accessible_projects`

递归读取根项目组中的可见项目。支持活动状态、名称和项目 ID 的包含/排除规则以及返回上限。返回发现总数、项目元数据和逐项目跳过原因；不会根据“Demo”“Template”等名称静默过滤。

触发场景：盘点当前账号可读项目，或在跨项目文档查询和批量导出前建立明确范围。

## `polarion_list_project_groups`

从根项目组开始按层级读取子项目组，返回根组、各组 URI、父组 URI、深度和截断状态。`max_depth` 为 0–20，`limit` 为 1–1000；超过限制时明确标记 `truncated`，不会把部分树当成完整树。

触发场景：用户要了解 Polarion 项目组层级、按组织结构定位项目范围，或在跨项目 SRS 发现前建立可解释的项目边界。

## `polarion_get_project_summary`

读取一个明确项目的元数据和 LiveDoc，并在配置上限内统计各文档工作项数量、最近文档更新时间和 SRS/SWR 候选数。返回 `module_count_may_be_truncated`、`work_item_count_complete` 和 `substantive_content_status`；统计受限时内容状态为 `unknown_due_to_count_limit`，不会误报项目为空。

触发场景：判断项目是否包含实质需求内容、比较候选项目，或在大范围导出前估算 LiveDoc 和工作项规模。

## `polarion_find_srs_documents`

在 1–50 个明确 `project_ids` 中，以关键词、阶段顺序、车型规则和最小工作项数量发现 SRS/SWR LiveDoc。每个项目最多读取 500 个文档，并以 `candidate_limit_per_project` 限制实际执行工作项计数的候选数；结果分别返回已检查候选数与合格候选数，并包含跳过原因、截断标记和项目级错误。它不会静默选唯一文档，也不会修改 Polarion。

触发场景：用户只知道车型、项目范围或需求文档命名规律，需要自动找出可供后续分析、导出或入库的完整 SRS/SWR 候选集。

## `polarion_select_latest_srs`

对已有候选按车型分组，并依次依据阶段顺序、首选状态、显式版本、更新时间、条目数量和稳定键选择唯一最优项；所有落选候选都返回明确理由。本工具是纯确定性计算，不访问 Polarion。

触发场景：候选集中同时存在 EP、DV、PVS、SOP 或多个修订版本，需要按约定规则为每个车型选最新阶段文档并保留决策证据。

发现和选择工具当前都明确使用 `head` 数据。结果会返回 `source_revision: head` 和基线说明；如需基线快照，必须在后续能力中显式固定 baseline revision。

## `polarion_list_documents`

列出目标项目下的 LiveDoc/Module 元数据，返回 ID、标题、类型、状态、位置、项目、作者和更新时间。`limit` 为 1–500。

触发场景：不知道确切文档位置，需要枚举项目中的 LiveDoc 或建立 SRS 候选集。

## `polarion_query_documents`

使用 Polarion Module 查询语法筛选文档，并自动附加经过校验的项目限定。目标安装不接受所有工作项 Lucene 写法，例如 `title:*`；语法错误会作为结构化工具错误返回。

触发场景：按标题、状态、类型或位置进一步缩小 LiveDoc 候选范围。

## `polarion_export_document_pdf`

调用目标 Polarion 的 `exportDocumentToPDF`。可配置纸张、方向、适应页宽、书签和页眉页脚；返回文档来源、隔离文件绝对路径、字节数、SHA-256 和是否复用同内容文件。服务器返回内容必须通过 PDF 文件头检查。

触发场景：将已知 LiveDoc 保存为原生 PDF 证据或离线文档。它不修改 Polarion，但会在隔离导出根目录创建本地文件。

## `polarion_export_document_snapshot`

读取已知 LiveDoc 的文档元数据、首页内容和全部工作项，生成确定性 JSON 与带限制性 CSP 的离线 HTML。`include_attachments=true` 时下载所有具备有效来源标识的既有附件；`max_work_items`、`max_attachments` 和 `max_attachment_bytes` 在写入前或逐文件写入前执行失败关闭。返回工作项/附件计数、每个产物的绝对路径、来源 URI、字节数、SHA-256 和复用状态。

触发场景：需要可机读的完整需求快照、离线审查页面、附件资源包，或要为后续需求分析和测试生成固定输入时使用。它不修改 Polarion，但会创建本地隔离产物。

## `polarion_export_document`

统一导出一个已知 LiveDoc，可从 PDF、确定性 JSON、保真离线 HTML 和 Markdown 中选择 1–4 种格式，并可同时下载附件、生成附件映射和 JSON/Markdown 证据报告。`output_profile` 支持 `generic` 与 `obsidian_swrs_wiki`；默认启用附件和证据报告。返回文档/工作项/附件计数、主产物、附件资源、Markdown 质量和证据汇总。

触发场景：用户希望一次调用得到可归档、可机读、可供知识库使用且带质量证据的完整文档包；只需要一种专用产物时可使用下面的 Markdown、附件或原生 PDF 工具。

## `polarion_export_document_markdown`

把已知 LiveDoc 转为通用 Markdown 或 Obsidian SWRS 页面。输出带 YAML frontmatter、Polarion 来源、文档章节、每条工作项的稳定追踪标记、元数据和附件；富文本转换保留安全表格、图片、颜色、上下标和链接。返回质量得分、需求覆盖率、表格、图片和结构问题。

触发场景：用户要把需求文档导入 Obsidian、静态知识库或文本审查流程，并要求工作项 ID、章节、表格和图片仍可追溯时使用。

## `polarion_export_document_assets`

下载一个 LiveDoc 中具备有效来源标识的全部既有附件，按工作项分区保存，并生成映射清单。每项包含工作项 ID、附件 ID、原始文件名、MIME、相对路径、来源 URI、实际字节数和 SHA-256；附件数量和总字节上限在写入前/逐文件写入前失败关闭。

触发场景：用户只需要文档图片和附件资源包，或要为已有 Markdown/HTML 修复本地资源映射时使用。

## `polarion_export_simulink_requirements_package`

读取一个已知 LiveDoc，按最长大纲前缀生成与输入顺序无关的父子关系；合并工作项描述和 LiveDoc 工作项标记之间的补充正文，保留安全表格、列表和图片。输出需求包、内容审计、附件来源和模型/测试/需求集工件追踪清单。工作项图片可内嵌为 data URI；LiveDoc 模块级 `attachment:` 图片必须由显式恢复清单提供，并逐文件复核字节数和 SHA-256。`require_complete_images` 默认 `true`，有未解析图片时先写出按文件名分组、列明引用工作项和来源 token 的恢复计划，再拒绝生成不完整包；没有恢复清单时，`include_native_pdf_for_module_assets=true` 会同时导出 Polarion 原生 PDF 作为隔离恢复来源。

触发场景：用户要把 Polarion 需求导入 Simulink Requirements、为模型实现和 Simulink Test 用例建立 `Implement`/`Verify` 追踪，或要审计导入前后的层级、富文本、图片和空正文是否一致时使用。

## `polarion_validate_markdown_export`

读取隔离导出根目录内已有 Markdown，可选结合 JSON 快照取得期望工作项 ID、结合附件映射取得允许的本地资源路径。检查 frontmatter、标题跳级、工作项覆盖率、重复标记、表格错列、缺图、空章节和超长行，返回明确告警与质量得分。它不访问 Polarion，也不写文件。

触发场景：用户已有 Markdown 导出物，需要在发布、入库或批处理下一步之前执行独立质量门禁时使用。

## `polarion_generate_evidence_report`

对隔离目录内 1–5000 个 PDF、JSON、HTML、Markdown 或二进制产物逐项检查格式，计算字节数和 SHA-256，并汇总工作项/附件数量、格式有效率、覆盖率和缺图信息；生成确定性的 JSON 与 Markdown 报告。输入文件必须位于导出根目录内且不能通过符号链接逃逸。

触发场景：用户需要把一次导出或其他隔离产物整理成可审计的证据清单，或需要独立证明文件有效性、完整性和哈希时使用。

## `polarion_export_documents_batch`

接受 1–50 个明确的 `{project_id, document_location}`。`execute=false` 只规范化、排序、去重并返回完整计划的 SHA-256 摘要，不访问文档也不写文件；执行时必须回传相同参数、`expected_digest` 和安全 `run_id`。工具为每个文档创建独立目录，以不可变 `manifest-NNNNNN.json` 记录检查点，全部完成后写入稳定 `manifest.json`。相同 `run_id` 可跳过已完成项继续失败或未处理项；不同计划不得复用同一运行 ID。

支持 JSON、保真 HTML、Markdown、原生 PDF 和 DOCX，可选 Markdown profile 与批量附件下载；每个完成文档自动记录 Markdown 质量并生成证据报告。支持文档数、单文档/总工作项数、下载附件数、下载附件总字节数、0–3 次重试、0–5000 ms 节流和遇错继续策略。清单分别记录附件清单数量、已完成文件数及失败文档占用的数量与字节。仅临时传输错误自动重试，错误清单区分权限、未找到、超限、临时传输和一般导出失败。

`attachments_per_call`（1–5000，默认 50）在附件边界暂停；失败下载占本次尝试额度，缓存命中不占。逐文件记录在下载完成后落盘；重启后按来源摘要、文件大小和 SHA-256 复用附件及 PDF/DOCX。已完成文档也先复核产物，再跳过读取。来源变化、缓存损坏或文件缺失分别返回 `source_changed`、`cache_integrity_failed`、`cache_artifact_missing`，应换新运行目录重建。同一 MCP 进程拒绝重复执行同一 run_id，现已支持当前主机跨进程互斥、HTTP 强 ETag 字节范围续传和后台取消；SOAP 附件保持整文件复用。详细恢复语义见 [增强说明](ENHANCEMENTS.md)。

触发场景：跨项目或同项目批量归档 LiveDoc、形成可恢复的需求证据包，或在长时间导出中需要计划确认、审计清单和断点续跑时使用。

## `polarion_get_attachment`

先读取工作项并确认附件 ID 确实存在，再调用 `getAttachment` 下载内容。返回附件元数据、来源 URI、隔离文件路径、实际字节数、SHA-256 和元数据长度匹配结果。

触发场景：下载既有需求附件、图片、评审证据或测试报告。新增、替换或删除附件仍使用 `polarion_manage_work_item_attachment`。

## `polarion_list_document_requirements`

Additional fields: `location`, `offset` (default 0), and `limit` (1–100, default 30).

The SOAP service returns the document collection; pagination is applied before the MCP response is returned.

触发场景：盘点或分页读取某个已知 LiveDoc/Module 中有哪些需求或工作项；跨文档按条件搜索时改用 `polarion_query_work_items`。

## `polarion_get_work_item`

Required field: `work_item_id`.

返回标题、类型、状态、富文本描述、作者、负责人、优先级、严重度、解决结果、到期日期、评论、审批、附件元数据、文档位置、直接链接、自定义字段、URI、时间戳和 tombstone 状态。附件内容不会由该工具下载。

触发场景：用户已经知道一个准确工作项 ID，并要读取其详情、审查上下文或追踪关系；不知道 ID、需要筛选时改用查询工具。

## `polarion_list_work_item_actions`

必填字段：`work_item_id`。工具先解析工作项 URI，再分别读取可执行和不可执行动作，返回动作名称、原生动作 ID、目标状态、所需特性和不可用原因；不会调用或执行任何流程动作。

触发场景：用户要判断某项需求当前能否提交评审、批准、发布、退回或执行其他状态流转，以及为什么某动作不可用。

## `polarion_perform_work_item_action`

必填字段：明确项目上下文、`work_item_id`、数字 `action_id` 和 `confirmation`；`expected_updated` 可选但建议提供。确认值必须是 `WORKFLOW:<projectId>:<workItemId>:<actionId>`。

工具先读取当前可用动作，只有指定 `action_id` 仍然可用时才调用 `performWorkflowAction`；完成后回读工作项，并优先按动作声明的目标状态验证结果。

触发场景：用户明确要求把工作项提交评审、批准、发布、退回或执行其他 Polarion 已配置流程动作。调用前先用 `polarion_list_work_item_actions` 选择当前可用动作；普通标题或描述编辑不使用此工具。

## `polarion_query_work_items`

Required field: `query`. Optional fields: `sort`, `offset` (0–900), and `limit` (1–100).

The server automatically adds a validated project clause, obtains the real total with `getWorkItemsCount`, and returns the requested window. Polarion may deny this endpoint even when direct reads are allowed.

触发场景：在整个项目中按类型、状态、标题或其他 Lucene 条件搜索、筛选或分页查找工作项。

## `polarion_list_link_roles`

读取项目的 `workitem-link-role` 枚举。默认隐藏已标记为 hidden 的角色；设置 `include_hidden=true` 可返回全部角色。建立关系前应先用此工具确认有效的角色 ID。

触发场景：用户询问有哪些可用追踪关系，或准备建立/解除关系但尚不确定 role ID。

## `polarion_create_work_item`

Required fields: explicit project context, `title`, `type`, and `confirmation`. Optional fields: `description` and `document_location`.

Confirmation must be `CREATE:<projectId>`. If a wiki URL or document location is supplied, creation targets that LiveDoc; otherwise it creates a project-level work item.

触发场景：用户明确要求新增需求、任务或其他工作项；修改已有工作项时不要使用此工具。

## `polarion_add_work_item_comment`

必填字段：明确项目上下文、`work_item_id`、`title`、`content` 和 `confirmation`。`content_type` 可为 `text/plain` 或 `text/html`；`expected_updated` 可选。确认值必须是 `COMMENT:<projectId>:<workItemId>`。

触发场景：用户明确要求在一个既有需求或工作项上新增顶层评审意见、说明或讨论记录。工具不会把普通编辑误当作评论，也不支持删除评论。

## `polarion_set_comment_resolved`

必填字段：明确项目上下文、`work_item_id`、`comment_id`、`resolved` 和 `confirmation`。确认值必须是 `RESOLVE_COMMENT:<projectId>:<workItemId>:<commentId>:<true|false>`。

触发场景：用户明确要求把某条评论标记为已解决，或把已解决评论重新打开。工具不会删除评论，也不会执行工作项状态流转。

## `polarion_update_work_item`

Required fields: explicit project context, `work_item_id`, and `confirmation`. At least one of `title`, `description`, `type`, or `status` is required. `expected_updated` is optional but recommended; a mismatch rejects the operation before a write request.

Confirmation must be `UPDATE:<projectId>:<workItemId>`. Only supplied fields are serialized.

触发场景：用户明确要求修改已有工作项的标题、描述、类型或直接状态字段；已配置的提交评审、批准、发布或退回应优先使用正式流程动作工具，追踪关系维护应使用专用关联工具。

## `polarion_add_work_item_link`

必填字段：明确项目上下文、`source_work_item_id`、`target_work_item_id`、`role` 和 `confirmation`。`expected_updated` 可选但建议提供。

确认值必须是 `LINK:<projectId>:<sourceId>:<role>:<targetId>`。工具通过 WSDL 的 `addLinkedItem` 操作建立同项目追踪关系，并通过目标工作项的专用反向关联接口核对源 URI 和角色。

触发场景：用户明确要求把需求、模型、测试或其他两个既有工作项按指定角色建立追踪关系。

## `polarion_remove_work_item_link`

字段与建立关系工具相同。确认值必须是 `UNLINK:<projectId>:<sourceId>:<role>:<targetId>`。工具通过 `removeLinkedItem` 解除关系，并回读确认指定关系已经消失。

触发场景：用户明确要求解除两个既有工作项间某个特定关系；此工具不会删除工作项本身。

## `polarion_delete_work_item`

Required fields: explicit project context, `work_item_id`, and `confirmation`. `expected_updated` is optional but recommended.

Confirmation must be `DELETE:<projectId>:<workItemId>`. A returned tombstone with `unresolvable=true` is a verified deletion.

触发场景：用户明确要求永久删除准确指定的工作项；关闭、作废或修改状态时应使用更新工具。

## 人员与负责人

- `polarion_get_current_user`：当需要确认 MCP 的审计身份或排查权限时使用。
- `polarion_list_project_users`：当需要查找项目成员、负责人或审批人的用户 ID 时使用。
- `polarion_list_allowed_assignees`：当准备分配负责人或排查不可分配原因时使用。
- `polarion_manage_work_item_assignee`：当用户明确要求增加或移除负责人时使用；确认值为 `ASSIGNEE:<projectId>:<workItemId>:<add|remove>:<userId>`。

## 审批、附件与审计

- `polarion_manage_work_item_approval`：增加审批人、设置审批状态或移除审批人；确认值为 `APPROVAL:<projectId>:<workItemId>:<operation>:<userId>:<status-or-none>`。
- `polarion_manage_work_item_attachment`：创建、替换或删除验证证据附件；内容使用 Base64，确认值为 `ATTACHMENT:<projectId>:<workItemId>:<operation>:<attachmentId-or-new>`。
- `polarion_get_work_item_history`：读取 revision、操作者、时间和字段前后值，用于变更影响分析。
- `polarion_query_baselines`：按 Polarion 查询表达式读取基线；不提供基线写入。
- `polarion_query_documents_baseline`：按明确 revision 查询当时存在的 LiveDoc。
- `polarion_export_document_baseline`：从历史 module/work-item 查询生成 JSON、HTML、Markdown、DOCX、原生 PDF 和附件；只使用固定版本 URI，拒绝 HEAD 回退。

## DOCX 与结构化测试用例

- `polarion_export_document_docx`：将 LiveDoc 生成 Word Open XML，保留章节、元数据、表格和可用图片，并校验包结构与媒体清单。
- `polarion_list_custom_field_definitions`：读取某工作项类型真实配置的字段 ID、名称、类型、必填和多值属性。
- `polarion_set_work_item_custom_fields`：类型校验后写入一个或多个字段，并逐字段回读。
- `polarion_create_testcases_batch`：默认只预检；核对字段、角色和需求后，以摘要确认批量创建测试用例、写入步骤并建立需求关系。

以上工具分别在用户明确要求维护审批/附件，或审计变更历史和版本基准时触发。附件删除、审批移除仍受目标 Polarion 权限和审计规则约束。

## `polarion_batch_workflow`

当用户要批量提交、批准或发布一组工作项时使用。`execute=false` 对最多 50 项做全量预检，并返回绑定排序后工作项 ID、当前状态、更新时间和动作的摘要；`execute=true` 必须提供相同摘要并使用 `BATCH_WORKFLOW:<projectId>:<actionId>:<count>:<digest>` 确认。工作流通常不可逆，因此不自动回滚；执行阶段失败时会明确区分已确认执行项与状态未知项。Polarion 仍可能因负责人、解决结果等动态业务必填条件拒绝动作。

## `polarion_manage_simulink_trace`

当用户要把 Simulink 模型、子系统、块或测试结果的可导航 URL 挂到 Polarion 工作项，或解除该入口时使用。当前 MATLAB helper 不声明直接支持 Stateflow 对象，建议关联其所属 Simulink 子系统。新增时必须提供项目内有效的超链接角色（通常为 `implements` 或 `verifies`），确认值为 `SIMULINK_TRACE:<projectId>:<workItemId>:<add|remove>:<url>`。

模型侧配套函数位于 `matlab/`：`polarionLinkSimulink` 建立 URL 直链并保存到外部 `~mdl.slmx`，`polarionAuditSimulinkLinks` 只读盘点模型链接。正式批量关联前应先审核需求—模型映射清单。

## `polarion_batch_simulink_trace`

当用户已经形成需求—模型/测试映射清单，需要批量预检或经确认后批量写入时使用。`entries` 最多 100 条；每条包含 `work_item_id`、URL，新增时还必须包含角色。`execute=false` 会读取所有目标、核对既有链接并返回 `confirmation_required`；`execute=true` 必须原样使用该确认值。

摘要对项目、add/remove 操作、排序后的完整映射清单做 SHA-256，确认格式为 `BATCH_SIMULINK_TRACE:<projectId>:<operation>:<count>:<digest>`。这可以防止用户审核后清单被替换、重排造成误确认或目标发生漂移。

## `polarion_sync_simulink_trace`

当用户把需求—模型—测试的完整期望清单作为权威输入，需要查看 Polarion 当前超链接与清单之间的增量差异，或经人工确认后把限定范围同步到期望状态时使用。`scope_work_item_ids` 限定工作项，`managed_url_prefixes` 和 `managed_roles` 共同限定本工具有权管理的超链接；期望清单中的每条记录必须同时落在三个边界内。

`execute=false` 返回新增、删除、角色变化、无变化和冲突，并生成绑定完整期望状态、当前远端状态和管理边界的摘要。`execute=true` 需要原样提供 `expected_digest` 和 `SYNC_SIMULINK_TRACE:<projectId>:<digest>`。如果远端在预检后变化，摘要校验会在写入前失败；同一 URL 使用非托管角色时只报告冲突，不自动覆盖。Polarion 超链接 SOAP 没有服务器端条件写参数，更新时间检查只能降低而不能消除检查—写入时间窗；执行中断时返回已确认日志和未知项，不自动回滚，必须重新预检并再次确认。

`matlab/polarionExportTraceManifest.m` 使用 `slreq.getExternalURL` 从 Requirements Toolbox 的 `Implement` 和 `Verify` 链接导出与该工具 schema 对齐的清单，同时保留源标签作为人审证据。

## Error classes

- Configuration: missing base URL, credentials, project, or document location.
- Context: malformed URL, wrong origin, or project mismatch.
- Authentication: invalid password/PAT or disabled authentication mechanism.
- Authorization: Polarion denies the endpoint, project, object, type, status, or workflow transition.
- Contract: server-specific SOAP fields or operations differ from the published WSDL.
- Confirmation: missing or mismatched write confirmation; rejected before network write.
- Write policy: an administrator explicitly disabled writes, or the target is absent from a configured optional allowlist.
- Concurrency: `expected_updated` no longer matches the current object.
- Verification: a write executed but one or more requested fields did not match the readback.

历史读取：`polarion_export_document_baseline` 可选 `formats` 包含 `pdf`、`include_attachments=true`；`polarion_export_document`、`polarion_export_document_pdf`、`polarion_get_attachment`、`polarion_export_simulink_requirements_package` 支持数字 `baseline_revision`。`polarion_recover_module_assets` 自动沿用快照版本。固定版本 URI 不匹配、历史附件缺失或 HTTP 占位图片均失败，不回退 HEAD。
