# 功能覆盖矩阵

本矩阵区分代码/协议闭环与依赖具体 Polarion 权限、流程或工作项类型的现场行为。

当前版本 1.10.0 共 69 个工具，Node 全量测试及 R2023b 原生测试通过（最新数量见 RELEASE-REVIEW.md）。新增能力逐项证据见 [补齐记录](COMPLETION-PLAN.md) 和 [验证记录](../VERIFICATION.md)。真实只读完整包与原生需求集均为 457 条，25 个模块图片恢复、155 处图片引用保留。授权临时 LiveDoc 的 SOAP 章节动作已通过真实写入与清理；固定历史附件/PDF 全包通过。正式业务内容未写入，REST 动作未做现场写入。下表历史数字属于相应发布记录，不能当作当前实例实时统计。

| MCP tool or path | Unit/contract | MCP protocol | Live server | Status |
|---|---:|---:|---:|---|
| `polarion_status` | Yes | Yes | Authentication and WSDL verified | Complete |
| `polarion_probe_read_capabilities` | Yes | Yes | 验证项目 只读现场逐项通过 SOAP 认证、项目、LiveDoc 和工作项读取；模块级附件枚举按合约明确为 unsupported | Complete; module attachment enumeration unsupported by target SOAP |
| `polarion_list_accessible_projects` | Yes | Yes | 当前账号递归发现 56 个可读项目 | Complete |
| `polarion_list_project_groups` | Yes | Yes | 从根组读取 8 个项目组并保留父子层级、深度和截断标记 | Complete |
| `polarion_get_project_summary` | Yes | Yes | 验证项目 读取 10 个 LiveDoc，计数 563 个文档工作项并识别 1 个 SRS/SWR 候选 | Complete |
| `polarion_find_srs_documents` | Yes | Yes | 验证项目 扫描 10 个文档，1 个候选达到阈值；9 个跳过项均返回原因 | Complete (`head`) |
| `polarion_select_latest_srs` | Yes | Yes | 按车型选择 验证项目 完整 SWR（435 项），返回确定性策略和落选证据 | Complete (`head`) |
| `polarion_list_documents` | Yes | Yes | 验证项目 项目返回 10 个 LiveDoc/Module | Complete |
| `polarion_query_documents` | Yes | Yes | `title:Software` 在 验证项目 项目返回 4 个候选；无效语法结构化报错 | Complete |
| `polarion_export_document_pdf` | Yes | Yes | 最终回归完整 SWR 原生 PDF 导出 12,514,980 字节并生成 SHA-256 | Complete |
| `polarion_export_document_snapshot` | Yes | Yes | 验证项目 SWR 导出 435 个工作项的 JSON/HTML；识别并隔离下载 119 个附件，共 27,906,089 字节 | Complete |
| `polarion_export_document` | Yes | Yes | 验证项目 SWR 统一导出 JSON/HTML/Markdown 和 119 个附件；4 个主产物、119 个资源均进入隔离目录 | Complete |
| `polarion_export_document_markdown` | Yes | Yes | 435 个工作项覆盖率 100%，标题跳级 0，311 张逻辑表格，缺图 0 | Complete |
| `polarion_export_document_assets` | Yes | Yes | 119 个附件均生成工作项/附件 ID、来源、相对路径、字节数和 SHA-256 映射 | Complete |
| `polarion_export_simulink_requirements_package` | Yes | Yes | 验证项目 只读现场直接生成 435 条需求，257 条有正文、178 条源端空正文、模块图片未解析 0；R2023b 隔离 `.slreqx` 435/435 且 HMI 父级正确 | Complete for R2023b; R2025b not rerun in v1.9.0 |
| `polarion_validate_markdown_export` | Yes | Yes | 独立读取 Markdown、JSON 快照与附件映射，质量门禁通过 | Complete |
| `polarion_generate_evidence_report` | Yes | Yes | 123 个主产物/附件格式与哈希校验全部有效，工作项覆盖率 1 | Complete |
| `polarion_export_documents_batch` | Yes | Yes | dry-run 摘要绑定后执行单文档批量导出，稳定 manifest 完成并通过同 run_id 复用/续跑验证 | Complete |
| `polarion_get_attachment` | Yes | Yes | 只读下载 `REDACTED-ITEM` 既有 PNG 附件 402,540 字节并生成 SHA-256 | Complete |
| `polarion_get_document` | Yes | Yes | LiveDoc metadata verified | Complete |
| `polarion_list_document_requirements` | Yes | Yes | Document work-item list verified | Complete |
| `polarion_get_work_item` | Yes | Yes | Work-item readback verified | Complete |
| Work-item attachments and custom fields | Yes | Yes | Non-empty live metadata verified on `REDACTED-ITEM` | Complete |
| Work-item comments | Yes | Yes | Isolated add, readback, resolve, and reopen verified | Complete |
| Work-item approvals | Yes | Yes | Live project has no non-empty queryable sample | Partial |
| `polarion_list_work_item_actions` | Yes | Yes | Two available actions read from `REDACTED-ITEM` | Complete |
| `polarion_perform_work_item_action` | Yes | Yes | Isolated temporary-item workflow transition and status readback | Complete |
| `polarion_query_work_items` | Yes | Yes | Live query, real count, and offset window verified | Complete |
| `polarion_list_link_roles` | Yes | Yes | 16 configured roles read from live server | Complete |
| `polarion_create_work_item` (project-level) | Yes | Yes | Reversible live test verified | Complete |
| `polarion_update_work_item` | Yes | Yes | Title update and readback verified | Complete |
| `polarion_add_work_item_comment` | Yes | Yes | Isolated temporary-item comment readback verified | Complete |
| `polarion_set_comment_resolved` | Yes | Yes | Resolve and reopen independently verified | Complete |
| `polarion_add_work_item_link` | Yes | Yes | Isolated temporary-item link and backlink readback verified | Complete |
| `polarion_remove_work_item_link` | Yes | Yes | Isolated temporary-item unlink and absence readback verified | Complete |
| `polarion_delete_work_item` | Yes | Yes | Deleted tombstone verified with `unresolvable=true` | Complete |
| Create directly in LiveDoc | Yes | Yes | Not run against a formal document | Partial |
| `project_id` context | Yes | Yes | Multi-project permission-dependent | Complete |
| `polarion_url` parsing | Yes | Yes | Same-origin URL parsing verified | Complete |
| Automatic active-browser association | Host orchestration | N/A | Requires a browser-capable MCP host | Conditional |
| Password authentication | Yes | Yes | Verified on a live server | Complete |
| PAT authentication | Yes | Yes | Server must enable `AccessToken` SOAP login | Conditional |
| Normal write capability and optional administrator restrictions | Yes | Yes | Read-only override verified without issuing a network write | Complete |
| Update/delete optimistic concurrency | Yes | Yes | Contract-tested with stale timestamps; no production write used | Complete |
| Create/update field readback | Yes | Yes | Contract-tested; historical disposable-item live write remains the live evidence | Complete |
| `polarion_get_current_user` | Yes | Yes | 真实 SOAP 账号回读成功 | Complete |
| `polarion_list_project_users` | Yes | Yes | 真实项目返回可见用户 | Complete |
| `polarion_list_allowed_assignees` | Yes | Yes | 真实工作项和隔离临时项完成读取；当前账号返回 0 个可分配用户 | Conditional |
| `polarion_manage_work_item_assignee` | Yes | Yes | 正确确认在只读进程中于网络前拒绝；目标项目无允许负责人，现场写入无法完成 | Partial |
| `polarion_manage_work_item_approval` | Yes | Yes | WSDL 请求与回读契约通过；目标项目无可用隔离审批样本 | Partial |
| `polarion_manage_work_item_attachment` | Yes | Yes | 临时项完成创建、更新、删除及回读 | Complete |
| `polarion_get_work_item_history` | Yes | Yes | `REDACTED-ITEM` 返回 4 条真实变更记录 | Complete |
| `polarion_query_baselines` | Yes | Yes | 真实项目返回 1 条基线 | Complete |
| `polarion_query_documents_baseline` | Yes | Yes | revision 47767 返回 10 个历史 LiveDoc | Complete |
| `polarion_export_document_baseline` | Yes | Yes | 完整 SWR 基线 JSON/DOCX 导出，Open XML 校验通过 | Complete |
| `polarion_export_document_docx` | Yes | Yes | 435 项 SWR 生成 DOCX，Open XML 校验通过 | Complete |
| `polarion_list_custom_field_definitions` | Yes | WSDL/只读保护 | 读取类型级自定义字段定义 | Complete |
| `polarion_set_work_item_custom_fields` | Yes | 强制只读拒绝 | 类型门禁、转义和逐字段回读 | Complete; live write requires disposable sandbox |
| `polarion_create_testcases_batch` | Yes | 强制只读部署 | 摘要预检、结构化步骤、自定义字段和需求追踪 | Complete; live write requires disposable sandbox |
| `polarion_batch_workflow` 预检 | Yes | Yes | 隔离临时项完成动作可用性预检 | Complete |
| `polarion_batch_workflow` 执行 | Yes | Yes | 请求抵达真实业务流程，但因负责人/解决结果必填条件被拒绝；未修改既有项 | Partial |
| `polarion_manage_simulink_trace` | Yes | Yes | 临时项完成超链接新增、回读、解除和消失确认 | Complete |
| Simulink 外置链接 `~mdl.slmx` | MATLAB/Requirements Toolbox | Simulink Agentic Toolkit | 隔离模型生成并回读 1 条链接，外置文件存在 | Complete |
| 正式 `TMS_SenCorr.slx` 只读打开 | N/A | Simulink Agentic Toolkit | 读取 123 个容器、116 输入/88 输出；未保存模型 | Complete |
| 正式项目 Polarion ReqIF 引用需求导入 | 官方产品能力已确认 | N/A | 未取得正式项目 ReqIF/ReqIFZ 工件 | Conditional |
| `polarion_batch_simulink_trace` | Yes | Yes | `REDACTED-ITEM` 完成摘要预检、新增/解除和回读 | Complete |
| `polarion_sync_simulink_trace` | Yes | Yes | 最终代码复测由 `REDACTED-ITEM` 完成清单预检、新增/清空、状态摘要与独立回读 | Complete |
| `polarionExportTraceManifest` | MATLAB/Requirements Toolbox | MATLAB MCP + Simulink Agentic Toolkit | R2023b/R2025b 隔离需求、模型块和测试用例导出；单条/空清单数组、幂等和错误来源拒绝通过；模型 overview/read 成功 | Complete |
| Polarion 模板 ReqIF 导出/引用导入 | MATLAB/Requirements Toolbox | MATLAB MCP | 隔离 ReqIF 导出后成功导入 1 条引用需求 | Complete |
| 模型元素 `Implement` 链接 | MATLAB/Requirements Toolbox | Simulink Agentic Toolkit | 隔离模型块建立并审计到 1 条实现链接 | Complete |
| Simulink Test `Verify` 链接 | MATLAB/Simulink Test | MATLAB MCP | 隔离 Test Manager 用例建立并审计到 1 条验证链接 | Complete |
| 追踪矩阵 | MATLAB/Requirements Toolbox | MATLAB MCP | 需求集、模型和测试工件矩阵成功打开 | Complete |
| 正式项目 ReqIF 导入与批量映射 | 实现完成 | N/A | 尚未收到正式 ReqIF/ReqIFZ 和人工批准映射清单 | Conditional |

## 状态定义

- **Complete：** 已通过契约、MCP 协议及适用的真实/隔离现场闭环。
- **Conditional：** 实现完整，但成功依赖 Polarion 权限、项目配置、ReqIF 工件或 Host 能力。
- **Partial：** 契约已打通，但目标项目缺少安全可用的隔离样本或业务前置条件，因此不能宣称现场写入完成。

## Required Polarion permissions

The authenticated account must have the normal Polarion permissions for the target project and operation. Query APIs can be denied independently from direct work-item reads. Workflow and type configuration can also reject status changes or creation types even when authentication succeeds.
