# 变更记录

## 1.10.0 - 2026-11-03

正式版汇总以下候选阶段增强，提供 69 个 MCP 工具及 MATLAB 原生 helpers。完整参数由运行接口生成，README、8 张配图和三种客户端配置说明同步更新。

发布前复查修复 PowerShell 5.1 安装路径校验、Portal URL 校验、忽略目录误扫描、已有文件符号链接边界、跨实例写记录与批量计划隔离，以及分段导出失败项导致的后台循环；新增对应回归。具体检查与适用边界见 docs/RELEASE-REVIEW.md。

兼容性：未绑定实例的旧批量清单需使用新 run_id；旧写记录保留人工核对，不自动在新连接上恢复。最终本地全量 188/188 测试、69 工具烟测、8 张 SVG 实际渲染、文档链接/工具清单和生产依赖 0 已知漏洞检查通过。

运行时最低版本调整为 Node 22.12.0，与当前安全修复依赖的 engines 保持一致；Windows/Linux CI 覆盖最低版、Node 22 与 Node 24。任务状态清单与活跃状态分开读取，观察结束应结合终态与持久化停止/完成事件。

### 1.10.0-rc.2 剩余能力验收

- LiveDoc 章节移动默认使用原生 SOAP，保留显式 REST 选择；支持关闭编号的文档，并验证子树、同级顺序、原对象、正文和业务关系，写后快照可追溯。
- 通过服务端返回的固定版本 URI 读取历史附件与原生 PDF；文档图片携带 revision，识别 HTTP 200 占位图片；历史 Simulink 需求包共享该读取链路。
- R2023b 导入/增量同步共享富文本显示适配，保留原始源 base、人工正文和 SID；新增最小复现、迁移与冲突回归测试。
- 182 项 Node 测试及完整 verify；当前实例真实历史全包和用户授权临时 LiveDoc 移动/清理证据见 VERIFICATION.md。

### 1.10.0-rc.1 能力补齐

- 工具增加至 69 个；持久化游标、模块图片自动恢复、HTTP Range、后台导出/取消/主机跨进程锁。
- 合并表结构操作、局部富文本、原生 XLSX 往返、模型/字典 I/O 映射及 IEEE 精度证据；LiveDoc 原生章节移动。
- Vault 三方合并、跨项目有界影响及测试证据匹配；R2023b 原生 `.slreqx` 增量同步，保留 SID/人工字段/模型链接。
- 统一业务写日志、重复请求识别及未知结果回读；移除日志 SOAP 会话 Header；REST 能力按实际权限报告。
- 修正 SOAP `module` 字段选择器及 undefined keys 错误分类；Excel 归档使用确定性时间戳并绑定来源身份；后台 worker 需要的 MCP client 改为生产依赖并更新至 2.4.0。
- 修正 Windows 运行进度文件 rename 与读取竞争导致的 EPERM：身份记录按运行 token 不可变保存，实时进度从 OS 进程通道读取，不以状态落盘失败中断业务导出。
- 176 项 Node 测试、69 工具协议检查；R2023b 原生 10 项测试及 457 条真实只读需求包原生回读通过。Excel COM 实际往返通过。完整证据及现场限制见 `VERIFICATION.md`，用法见 `docs/COMPLETION.md`。

### 本地增强（基于 V1.9.1）

- 部署诊断、章节上下文、导出分段恢复、快照差异、知识节点增量及表格恢复记录；工具清单扩展到 58 项。
- I/O 表新增矩形表行列增删、显式列映射校验、物理值/原始值区分、精确整数边界和完整差异产物；确认摘要绑定编辑、校验规则和文档范围。
- 文档白名单下独立核验真实归属与工作项 URI；保留文档不可解析标记，校验失败不写入。
- 批量导出新增 `attachments_per_call`、逐文件完成记录、来源摘要与本地 SHA-256 复核、PDF/DOCX 复用；支持进程重启续跑，失败文档已保存附件仍计入批量总额度。
- 导出状态查询增加当前 MCP 进程活跃进度，同进程重复执行同一任务会被拒绝；修复目录 junction 检查前创建越界子目录的问题。
- 第三批时 129 项测试与 58 工具协议检查通过；真实只读验证中，重启 MCP 后复用已完成附件并继续下载。能力范围与实例验证分别见 `docs/ENHANCEMENTS.md`、`VERIFICATION.md`。

## V1.9.1 - 2026-09-12

已发布的 SOAP 会话修复；上游 package.json 仍为 1.9.0。以下修复原在上游变更记录中标为“未发布”，其发布状态以 GitHub 的 V1.9.1 Release 为准。

### 修复

- SOAP 会话被 Polarion 服务端闲置回收后，客户端此前会一直沿用失效会话，所有调用持续返回 `Not authorized.`，只能重启 MCP 进程恢复。现在遇到该故障会清除旧会话、重新登录一次并重放本次请求；重放仍失败则如实报错，不再继续重试。
- 登录被服务端以 `AuthenticationFailed` 拒绝后，本进程暂停自动登录并直接报错，避免每次工具调用都产生一次失败登录而触发账号锁定；修正凭据后重启 MCP 服务器即可恢复。

### 测试闭环

- 新增 3 个 SOAP 契约测试：会话过期后重登并重放成功、重放只做一次、登录被拒后不再发起登录。

## 1.9.0 - 2026-08-31

### 新增与修复

- 新增 `polarion_probe_read_capabilities`，把 WSDL 可达、SOAP 登录、项目、LiveDoc、工作项和可选附件字节读取拆成独立结果，避免把认证成功误报为业务权限完整；MCP 工具由 50 个增加到 51 个。
- Simulink Requirements 需求包的图片完整性门禁改为默认开启。模块级图片缺失时生成确定性恢复计划，列出文件、引用次数、工作项和来源 token，并可同步保存 Polarion 原生 PDF 作为隔离恢复来源。
- 提供恢复清单后逐文件验证字节数和 SHA-256；仍有缺图时先保留恢复计划再拒绝写出不完整需求包。显式关闭门禁时保留未解析审计，不把部分包标成完整。

### 测试闭环

- 91/91 单元与 SOAP 契约测试、51 工具 stdio smoke 通过。
- 验证项目 强制只读现场验证：SOAP 认证、项目、LiveDoc、工作项和既有附件读取通过；模块级附件枚举按目标 SOAP 合约明确为 `unsupported`。
- 使用隔离模块图片恢复清单直接调用新需求包路径，输出 435 条需求、257 条有正文、178 条源端空正文、模块图片未解析 0；16 条 Polarion 写路径全部在网络写入前被只读策略拒绝。

## 1.8.0 - 2026-08-31

### 新增与修复

- 新增 `polarion_export_simulink_requirements_package` 和 `polarionImportSimulinkRequirementsPackage`，形成 LiveDoc → 富文本需求包 → `.slreqx` → 模型/Simulink Test 追踪链路；MCP 工具由 49 个增加到 50 个。
- 章节父子关系改由最长大纲前缀计算，不再依赖 Polarion 返回顺序；工作项正文与 LiveDoc 段间正文合并，并单独审计真实空正文。
- 区分工作项附件与 LiveDoc 模块级 `attachment:` 图片，禁止用同名工作项附件误匹配；支持隔离模块图片清单、SHA-256 复核、data URI 内嵌和缺图失败关闭。
- 追踪清单区分模型、测试和需求集工件，约束 `implements`、`verifies`、`references` 语义并生成稳定摘要。

### 测试闭环

- 88/88 单元与 SOAP 契约测试通过；50 工具 stdio smoke、SVG、安全与 Git 历史扫描通过。
- 验证项目 真实只读快照回归：435 条需求、15 条 LiveDoc 正文恢复、257 条有效正文、178 条真实空正文、149 个图片引用、未解析图片 0；真正空的功能需求为 `REDACTED-ITEM`、`REDACTED-ITEM`。
- MATLAB R2023b 独立隔离导入通过：435/435、唯一 ID 435、HMI 父级 `REDACTED-ITEM`、36 个含图条目、未解析图片 0；Simulink Agentic Toolkit 自检 PASS。本轮未重新执行 R2025b 动态导入。

## 1.7.0 - 2026-08-30

### 新增

- 新增原生 DOCX 导出与 Open XML 校验；新增真正的历史 baseline revision 文档查询和 JSON/HTML/Markdown/DOCX 导出。
- 新增自定义字段定义读取、类型安全写入、结构化测试步骤、批量测试用例创建和自动需求追踪。执行计划绑定 SHA-256 摘要、精确确认串和逐项回读日志。
- MCP 工具由 43 个增加到 49 个。

### 安全与验证

- 基线 PDF 和历史附件字节因接口不能固定 revision 而失败关闭，避免把 HEAD 内容冒充基线。
- 批量测试用例执行前核对真实字段定义、字段类型、链接角色和来源需求；部分失败保留逐项日志，不自动回滚。
- 81/81 单元与契约测试通过；stdio smoke、目标 Polarion 强制只读现场验证和 MATLAB R2023b/R2025b 兼容矩阵见本版验证记录。

## 1.6.0 - 2026-08-30

### 为什么升级

- 现有导出能够得到 PDF、JSON、HTML 和附件，但调用入口分散，富文本表格与图片保真不足，也缺少适合 Obsidian/知识库持续使用的 Markdown。
- 导出完成后没有统一质量门禁和证据报告，无法自动证明需求 ID 是否全覆盖、表格是否错列、图片是否缺失、产物格式和哈希是否有效。

### 改了什么

- 新增 `polarion_export_document` 统一入口，可组合 PDF、JSON、保真 HTML、Markdown、附件映射和证据报告；新增 `polarion_export_document_markdown` 与 `polarion_export_document_assets`，支持通用/Obsidian profile 和完整附件来源映射。
- 新增 `polarion_validate_markdown_export`，检查 frontmatter、标题层级、需求覆盖率、重复 ID、表格列数、缺图、空章节和超长行；新增 `polarion_generate_evidence_report`，校验各类产物格式并汇总字节数、SHA-256、覆盖率和缺图证据。
- 新增 `src/markdown.ts` 与 `src/evidence.ts`；离线 HTML 改为白名单清洗 Polarion 富文本，保留安全表格/图片/颜色/上下标，已下载图片改写为本地路径并继续使用限制性 CSP。隔离产物读取新增真实路径、普通文件、符号链接逃逸和大小限制。
- 批量导出增加 Markdown profile 和逐文档证据报告。MCP 工具由 38 个增加到 43 个；README、工具参考、架构、安全模型、覆盖矩阵、验证记录和能力图同步更新。

### 测试闭环

- 75/75 单元与契约测试、43 工具 stdio smoke 通过；生产依赖使用 npm 官方审计端点复核。
- 目标 Polarion 强制只读现场闭环：完整 SWR 导出 435 个工作项、119 个附件和 4 个主产物；Markdown 工作项覆盖率 100%、标题跳级 0、表格 311、缺图 0，123 个产物格式校验全部有效。
- 15 类写工具均在网络前拒绝，没有创建、修改或删除任何 Polarion 内容。MATLAB R2023b/R2025b 独立新会话均通过 MCP、Code Analyzer、7 个 helper、Requirements Toolbox、Simulink Test 和 Simulink Agentic Toolkit，R2023b 保持优先。

## 1.5.0 - 2026-08-30

### 为什么升级

- 已能枚举项目和 LiveDoc，但面对多个车型、项目组和阶段文档时，仍缺少“理解项目层级—判断项目是否有实质内容—发现 SRS 候选—选择最新阶段”的可解释链路。
- 仅凭名称选文档容易把空项目、低阶段、旧修订或非需求文档当成输入，也无法说明其他候选为什么被排除。

### 改了什么

- 新增 `polarion_list_project_groups`，保留项目组父子层级、深度与截断证据；新增 `polarion_get_project_summary`，统计 LiveDoc、已计数工作项、最近活动和 SRS/SWR 候选，并区分“确认有内容”“完整扫描未发现”和“受限未知”。
- 新增 `polarion_find_srs_documents`，支持明确项目集合、关键词、阶段顺序、车型规则、最小条目数、实际计数候选上限和节流；分别返回已检查数与合格数，所有跳过项、截断与项目错误均显式返回。
- 新增 `polarion_select_latest_srs`，按车型依次以阶段、状态、版本、更新时间、条目数和稳定键选优，并为每个落选候选给出中文理由。
- 新增 `src/selection.ts`，集中实现不受区域设置影响的确定性匹配和排序。MCP 工具由 34 个增加到 38 个；README、工具参考、架构、覆盖矩阵、验证记录和能力图同步更新。
- MATLAB 双版本测试启动参数补充 `--matlab-session-mode new`，确保 `--matlab-root` 指定的 R2023b/R2025b 不复用其他版本或失效会话。
- 本版发现链路明确读取 `head`，返回 `baseline_revision: null`；尚未实现的基线文档发现不会被描述成已完成。

### 测试闭环

- 68/68 单元与契约测试、38 工具 stdio smoke 和目标 Polarion 强制只读实时集成均已通过。
- 实时读取 8 个项目组；验证项目 项目摘要统计 10 个 LiveDoc、563 个文档工作项；SRS 发现得到 1 个合格候选，选择完整 SWR（435 项）。
- 15 类写工具均在网络前拒绝；没有创建、修改或删除任何 Polarion 内容。`npm run verify`、0 漏洞生产依赖审计、npm 打包检查和 MATLAB R2023b/R2025b 独立会话矩阵均通过。

## 1.4.0 - 2026-08-30

### 为什么升级

- v1.3.0 只能逐个导出 PDF 或附件，缺少可供 Agent 稳定消费的完整 LiveDoc 结构化快照，也无法对多文档长任务做计划确认、限额、进度留痕和中断恢复。
- 单次导出失败后没有统一清单说明哪些文档已完成、哪些失败、失败原因和可否安全重试，难以形成可审计的需求证据包。

### 改了什么

- 新增 `polarion_export_document_snapshot`：导出文档元数据、首页内容、全部工作项和附件清单的确定性 JSON，并生成对 Polarion 内容做转义、带限制性 CSP 的离线 HTML；可选下载全部既有附件。
- 新增 `polarion_export_documents_batch`：先 dry-run 生成完整计划 SHA-256，再以 `expected_digest` 和 `run_id` 绑定执行；支持 JSON/HTML/PDF、附件资源、文档/工作项/附件容量上限、节流、有限重试、遇错继续、不可变检查点、稳定最终 manifest 和断点续跑。
- 新增 `src/export.ts`，集中实现规范化快照、稳定 JSON、HTML 安全渲染、批量计划、摘要和错误分类；`src/artifacts.ts` 增加安全清单加载与不可变检查点，继续拒绝路径穿越、符号链接逃逸和同名异内容覆盖。
- Document 归一化补充首页内容及类型；默认文件名与最终安全写入器统一字符规则。
- MCP 工具由 32 个增加到 34 个；同步更新 README、工具参考、架构、覆盖矩阵、验证记录和两张能力图。

### 测试闭环

- 64/64 单元与契约测试、34 工具 stdio smoke、SVG 校验、安全扫描、Git 历史秘密扫描和生产依赖审计全部纳入发布门禁。
- 目标 Polarion 以强制只读子进程完成现场回归：验证项目 SWR 435 个工作项导出为 JSON/HTML；119 个既有附件共 27,906,089 字节全部写入临时隔离目录；批量摘要绑定、最终 manifest 和同 `run_id` 复用/续跑闭环通过。
- 现场回归没有调用 Polarion 写接口；15 类写工具全部在网络写入前拒绝，未创建、修改或删除任何现有需求、工作项、文档或附件。

## 1.3.0 - 2026-08-30

### 为什么升级

- 实际 SRS 入库任务只能在已知项目和 LiveDoc 位置时读取需求，无法先发现当前账号可读项目、枚举项目文档，也不能把完整 LiveDoc PDF 或既有工作项附件下载为可审计本地产物。
- 原能力图和 README 仍停留在 27 个工具，没有呈现“跨项目发现—文档筛选—只读导出—隔离证据”的完整链路。

### 改了什么

- 新增 `polarion_list_accessible_projects`：从根项目组递归枚举可读项目，支持活动状态、名称和 ID 包含/排除规则，所有被过滤项目均返回明确原因。
- 新增 `polarion_list_documents` 和 `polarion_query_documents`：通过项目限定的 `queryModules` 列出或筛选 LiveDoc/Module，返回位置、标题、类型、状态、作者和更新时间。
- 新增 `polarion_export_document_pdf`：封装 Polarion 原生 `exportDocumentToPDF`，检查 PDF 文件头并返回来源、绝对路径、字节数和 SHA-256。
- 新增 `polarion_get_attachment`：先核对工作项附件元数据，再通过 `getAttachment` 下载内容，保留工作项、附件和来源 URI 映射。
- 新增隔离产物层 `src/artifacts.ts`：导出仅允许写入 `POLARION_EXPORT_ROOT` 子目录，拒绝绝对子路径、路径穿越及符号链接/junction 逃逸；采用临时文件与原子硬链接落盘，同名同内容复用，同名异内容拒绝覆盖。
- MCP 工具由 27 个增加到 32 个；同步更新安全模型、架构、工具参考、覆盖矩阵、README 和能力全景图。

### 测试与现场证据

- 新增项目组/项目解析、Module 查询、PDF/附件 Base64、路径隔离、原子写入、哈希复用和冲突覆盖拒绝的单元与 SOAP 契约测试。
- 真实 Polarion 强制只读子进程递归发现 56 个项目；验证项目 项目列出 10 个 LiveDoc，`title:Software` 查询返回 4 个候选。
- 最终回归通过目标 Polarion 原生接口导出完整 SWR PDF 12,514,980 字节；只读下载 `REDACTED-ITEM` 的既有 PNG 附件 402,540 字节；两者均生成 SHA-256，产物位于随机系统临时隔离目录。PDF 由服务器即时生成，不假定不同运行的二进制哈希固定不变。
- 15 类写操作继续在网络调用前被只读策略拒绝。本版未创建、修改或删除任何 Polarion 工作项、需求、附件、关系或流程记录。

## 1.2.5 - 2026-08-28

### 为什么升级

- README 原介绍只有一段能力名词罗列，无法让第一次接触项目的读者判断具体能读什么、能改什么、写入如何防护、Simulink 追踪做到哪一步，以及哪些能力仍未完成。

### 改了什么

- 将项目介绍扩展为六个连续层次：产品定位、读取与分析、写入与治理、防误操作机制、MATLAB/Simulink 追踪、当前能力边界。
- 明确创建工作项既支持项目级，也支持指定 LiveDoc；明确评论、负责人、审批、附件、单项/批量工作流和语义追踪的写入范围。
- 明确写入是正常业务能力，并非默认关闭；管理员可以选择只读模式及项目/文档白名单进行部署约束。
- 补充精确确认、摘要绑定、更新时间漂移检查、写后回读、DPAPI 凭据和隔离测试机制。
- 详细说明 ReqIF、Implement、Verify、外置 `.slmx`、清单同步、追踪矩阵和 MATLAB R2023b/R2025b 兼容性，同时如实保留测试用例自动化的 partial 边界。
- 同步更新 README 能力全景图的版本标识，避免文字与配图版本不一致。

### 验证

- 介绍中的每项能力均与当前 27 个工具、MATLAB helper、README 安全说明和功能覆盖矩阵交叉核对；未把尚未实现的结构化测试步骤写成已完成。
- README、版本元数据、变更记录和验证记录保持一致，完整项目 Gate 通过后发布。

## 1.2.4 - 2026-08-28

### 为什么升级

- v1.2.3 已逐项解释工具，但仍以工具库存为主，创建、编辑和删除 LiveDoc 工作项等高频业务场景不够醒目。
- “基于需求编写测试用例”没有专用工具；如果仅在图上写成创建 `testcase`，会把通用标题/描述创建能力误解成完整测试用例自动化。

### 改了什么

- 在能力图顶部新增高频业务场景区，突出“在需求文档中新增工作项、编辑已有需求或工作项、删除指定工作项”，并标记为已支持。
- 将“基于需求编写测试用例”标记为部分支持：当前可由 Agent 生成标题/描述并创建项目允许的 `testcase` 类型，但结构化步骤、自定义字段和一键追踪尚未打通。
- README 同步补充该能力边界，避免用户把通用 `create_work_item` 误认为专用测试用例工程能力。

### 验证

- 现场核对 `polarion_create_work_item` 的 Schema 和 SOAP 实现：指定 `document_location` 时调用 `createWorkItemInModule`；当前创建字段仅为标题、描述和类型。
- 原尺寸浏览器检查高频场景与 27 项工具区无文字溢出或遮挡，SVG 和完整项目 Gate 通过后发布。

## 1.2.3 - 2026-08-28

### 为什么升级

- v1.2.2 首版全景图能够展示能力分类，但每个分类只给出了概括性词组，读者仍然无法直接判断具体工具可以解决什么问题。

### 改了什么

- 将能力图区从分类卡片升级为逐工具说明：27 个工具全部给出短名和中文用途，不再只展示分类名称和数量。
- 将“人员”和“评论审批”拆成独立能力域，并明确单项工作流、批量工作流、工作项关系和 Simulink URL 追踪之间的职责边界。
- Simulink 区明确单项关联、最多 100 条批量映射、声明式差异同步，以及 ReqIF、Implement、Verify、审计、矩阵和测试辅助能力。
- 画布扩展为 1600 × 1380，保留调用链、R2023b 优先/R2025b 兼容和统一安全边界，同时避免交叉箭头。

### 验证

- 九类能力中的工具数量相加为 27；工具短名逐项与 MCP smoke 清单核对。
- 纯 SVG 完成浏览器原尺寸视觉检查，并通过 XML、可访问性、viewBox、字号和外部资源校验。

## 1.2.2 - 2026-08-28

## 1.2.2 - 2026-08-28

### 为什么升级

- README 原有首图偏产品封面，后续工具地图和运行架构又各自只覆盖一个视角，无法让读者在首屏快速理解 MCP 的完整能力、系统落点和安全边界。
- 多张局部图之间缺少统一的信息层级，容易把 Polarion 业务能力、MATLAB/Simulink 追踪能力和写入防护看成彼此独立的功能。

### 改了什么

- 新增 1600 × 1040 的 `capability-overview.svg` 能力全景图，按“使用入口—MCP 核心—九类业务能力—系统落点—安全底座”纵向分层展示。
- 全景图明确展示 27 个 MCP 工具、Polarion SOAP、Requirements Toolbox、Simulink Test、Agentic Toolkit，以及 MATLAB R2023b 优先、R2025b 兼容策略。
- README 首屏改用能力全景图，并补充图后导读；原有工具地图和运行架构继续分别承担工具明细和调用链说明，避免信息重复。
- 图中不使用交叉连线，改用稳定分层和卡片分区，提升 GitHub 页面缩放后的可读性。

### 验证

- SVG 使用纯矢量元素，无外链图片、脚本或 `foreignObject`；通过项目 SVG XML、可访问性标题、数值 viewBox 和最小字号校验。
- README 引用路径、版本号、npm 包元数据和发布文档保持一致；完整项目验证通过后发布。

## 1.2.1 - 2026-08-28

### 为什么升级

- 第 1 轮多维安全、工具链和 MATLAB/Simulink 自检发现：同一 URL 多角色可能被按 URL 删除接口误伤；SOAP 写入成功但响应异常时原有日志式回滚无法可靠恢复；追踪 URL 可接受可执行的 `matlab:` 字符串；空清单、重复链接和错误 Verify 来源会破坏追踪一致性。
- 兼容目标补充为 MATLAB R2023b 与 R2025b，且自动选择时优先 R2023b。

### 改了什么

- 声明式和批量追踪写入新增工作项 `updated` 漂移预检和逐次回读验证；同一工作项同一 URL 存在重复或多角色时停止自动变更。目标 WSDL 的超链接接口不支持原子条件写，因此失败时记录已确认项和未知项，不自动回滚，要求重新预检和确认。
- 追踪 URL 仅允许安全 HTTP(S)；拒绝 `matlab:` 可执行 scheme、非白名单本地 `feval` 函数和仅含站点根路径的过宽托管前缀。SOAP 响应增加 20 MB 上限。
- 文档白名单改为失败关闭：配置后，无法在写入前证明 LiveDoc 位置的操作一律拒绝。具有删除或移除能力的复合工具标记为 destructive。
- MATLAB helper 支持空期望清单显式保留托管边界；单条和空 `desired_entries` 始终编码为 JSON 数组；链接函数重复运行保持幂等；审计与导出区分测试 Verify 和错误来源。
- 明确当前不直接支持 Stateflow 对象，避免能力声明超出实现；双版本测试自动发现 R2023b/R2025b，并优先 R2023b。
- 仓库包设置为 `private: true`，CI 的官方 Actions v5 锁定提交 SHA、完整拉取 Git 历史、`npm ci --ignore-scripts` 并统一运行 `npm run verify`；安全扫描覆盖 MATLAB `.m` 与完整 Git 历史，依赖审计固定官方 npm registry。

### 测试与现场证据

- TypeScript 严格编译和 51 项单元/契约测试通过；MCP smoke、SVG、敏感信息扫描和 npm 包预检通过。
- MATLAB R2023b 与 R2025b 均通过真实 MATLAB MCP、7 个 helper 零 Code Analyzer findings、Requirements Toolbox、Simulink Test、`model_overview` 和 `model_read` 隔离闭环；重复调用不新增链接，模型/Test 参数互换被拒绝，错误 Implement/Verify 不计入覆盖且导出被拒绝，单条与空清单 JSON 结构正确，临时目录已删除。
- 真实只读进程完成认证，并确认 15 类写工具均在网络写入前被只读策略拒绝。最终隔离回归仅使用新建临时项 `REDACTED-ITEM`、`REDACTED-ITEM`，完成评论、关系、附件、Simulink 追踪和声明式同步后删除；独立复查均为 `unresolvable=true`、`live_object=false`。
- 本版自检和兼容验证未修改既有 Polarion 工作项、正式需求、正式模型或正式 `.slmx`；所有 MATLAB/Simulink 动态测试均在系统临时目录执行。

## 1.2.0 - 2026-08-28

### 为什么升级

- v1.1.0 已能逐条或按操作批量维护链接，但不能以一份完整清单为权威输入自动识别远端多余项、缺失项、角色变化和范围外冲突。
- 模型和测试导航 URL 不应由人工拼接，需要直接来自 Requirements Toolbox 的可导航对象，并形成可审计、可重复执行的同步输入。

### 改了什么

- 新增 `polarion_sync_simulink_trace`，MCP 工具扩展为 27 个。工具按显式工作项范围、URL 前缀和角色读取当前状态，输出新增、删除、角色变化、无变化和冲突；范围外链接绝不自动覆盖或删除。
- 同步摘要同时绑定项目、完整期望清单、当前远端状态和管理边界。预检后远端状态变化会导致摘要不一致，并在任何写入前拒绝执行。
- 同步执行具备操作日志与补偿回滚；全部变更完成后重新读取每条工作项，只有最终状态与期望清单一致才返回成功。
- 新增 `polarionExportTraceManifest.m`，使用 `slreq.getExternalURL` 从真实 `Implement`/`Verify` 链接源导出 MCP 清单和人审证据，不手工拼接模型或测试路径。
- 新增可重复运行的 `npm run integration:matlab`，由测试自身启动 MATLAB/Simulink Agentic Toolkit MCP，在系统临时目录完成需求、模型、测试、链接、清单导出和模型读取后清理。

### 测试与现场证据

- TypeScript 单元/契约测试扩展到 44 项，覆盖同步范围隔离、角色冲突、期望清单自冲突和状态摘要稳定性。
- MATLAB R2025b MCP 创建 1 条隔离需求、1 个隔离模型块和 1 个 Simulink Test 用例，导出 2 条 `implements`/`verifies` 清单；Agentic Toolkit 的 `model_overview` 与 `model_read` 均读取成功，临时目录删除。
- 真实只读进程确认包括新增同步工具在内的 15 类写工具均在网络写入前被只读策略拒绝。
- 最终代码复测使用真实隔离临时项 `REDACTED-ITEM`、`REDACTED-ITEM`，完成声明式同步新增、独立回读、清空和再次回读；两项随后删除，独立复查均为 `unresolvable=true`、`live_object=false`。
- 负责人、审批和批量工作流执行仍受目标项目业务配置限制，继续明确标记为 partial；没有因此修改既有工作项。

## 1.1.0 - 2026-08-28

### 为什么升级

- v1.0 已解决 Polarion 与 Simulink 的点击导航，但 URL 直链不足以支撑 Requirements Toolbox 的实现状态、验证状态和追踪矩阵。
- 正式批量关联必须确保“预览过的映射清单”和“实际执行的映射清单”完全相同，不能只按数量确认。

### 改了什么

- 新增 `polarion_batch_simulink_trace`，MCP 工具扩展为 26 个。最多处理 100 条映射，预检会读取每个工作项、核对既有超链接并生成 16 位 SHA-256 摘要；执行确认绑定项目、操作、数量和摘要。
- 新增 `polarionImportReqIF.m`：把 Polarion ReqIF/ReqIFZ 作为外部权威引用需求导入，可选映射文件、Profile Mapping 和关联导入。
- 新增 `polarionLinkRequirementArtifacts.m`：模型元素以 `Implement`、Simulink Test 用例以 `Verify` 关联同一需求，并保存对应 LinkSet。
- 新增 `polarionAuditTraceability.m`：逐条统计实现/验证链接，输出缺失实现和缺失验证的需求 ID。
- 新增 `polarionGenerateTraceabilityMatrix.m`：按需求集、模型和测试工件打开 Requirements Toolbox 追踪矩阵。

### 测试与现场证据

- MATLAB R2025b 隔离闭环成功：生成需求集、按 Polarion 模板导出 ReqIF、重新导入 1 条引用需求、创建隔离模型和 Simulink Test 用例、建立 1 条 `Implement` 与 1 条 `Verify` 链接、审计计数均为 1、追踪矩阵成功打开，随后临时目录完整删除。
- 新增摘要稳定性测试；单元/契约测试为 40/40，MCP smoke 覆盖 26 个工具。
- 真实只读进程确认新增批量写工具在网络写入前被策略拒绝。
- 真实隔离 Polarion 临时项 `REDACTED-ITEM`、`REDACTED-ITEM` 完成批量 Simulink 追踪预检、摘要确认、新增、回读、解除和消失确认；两项均删除并独立确认 `unresolvable=true`、`live_object=false`。

## 1.0.0 - 2026-08-28

### 为什么升级

- 原有版本主要覆盖工作项读写、评论、关系和单项流程，尚不足以形成需求治理以及 Polarion—Simulink—测试—证据的完整追踪链。
- 用户要求停止碎片化小版本升级，一次补齐高价值能力，并确保每项能力都有契约、MCP 协议、真实只读或隔离写入证据。

### 改了什么

- MCP 工具由 15 个扩展到 25 个：新增当前用户、项目用户、允许负责人、负责人维护、审批维护、附件维护、工作项历史、基线查询、批量流程和 Simulink 追踪入口。
- 新增 `matlab/polarionLinkSimulink.m` 与 `matlab/polarionAuditSimulinkLinks.m`，把模型追踪存入外部 `模型名~mdl.slmx`，避免改写正式 `.slx`。
- 批量流程最多 50 项，执行前先验证精确确认和写入策略，再对全部对象预检；只有全部声明动作可用才开始逐项执行。
- 所有新增写操作均使用项目白名单、精确确认和写后独立回读；测试模式仍通过独立只读进程证明不会发送网络写请求。
- README、工具参考、功能覆盖矩阵、Simulink 追踪说明和工具地图同步升级；配图改为分区卡片布局，不使用交叉箭头。

### 测试与现场证据

- TypeScript 严格编译通过；39 项单元/契约测试全部通过；MCP smoke 验证 25 个工具、触发场景 description、schema、annotations 和只读策略。
- 真实只读环境完成认证、项目用户、允许负责人、`REDACTED-ITEM` 变更历史（4 条）、基线（1 条）及 13 类写工具的网络前拒绝验证。
- 隔离临时项完成附件创建/更新/删除、Simulink 超链接新增/解除、评论、追踪关系、历史和清理闭环。此次尝试涉及 `REDACTED-ITEM`～`REDACTED-ITEM`，全部删除并独立确认 `unresolvable=true`、`live_object=false`；未修改任何既有工作项。
- 负责人和审批现场写入为 partial：目标项目对脚本新建临时项返回 0 个允许负责人，也没有审批可用样本。批量流程执行请求到达服务器，但因负责人/解决结果必填条件被拒绝；单项流程执行能力沿用 v0.6.0 已完成的真实闭环证据。
- MATLAB R2025b、Requirements Toolbox 和 Simulink Agentic Toolkit 实际验证通过：只读打开正式 `TMS_SenCorr.slx`，并在系统临时目录建立隔离模型追踪，回读 1 条链接且确认 `~mdl.slmx` 存在，随后删除全部临时模型工件。

本文件记录项目各版本的重要变更。记录格式遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循[语义化版本](https://semver.org/lang/zh-CN/)。

## [0.6.0] - 2026-08-28

### 新增

- 新增 `polarion_perform_work_item_action`，用于执行提交评审、批准、发布、退回等 Polarion 已配置的工作流动作。
- 工具要求先通过 `polarion_list_work_item_actions` 获取当前可用的数字 `action_id`，再使用 `WORKFLOW:<projectId>:<workItemId>:<actionId>` 精确确认；不再以直接修改 `status` 代替正式工作流。
- 支持可选 `expected_updated` 并发保护；执行前再次读取可用动作，不可用动作或过期工作项均在网络写入前拒绝。

### 变更原因与影响

- 原版本只能查看工作流动作或直接修改状态，无法完整覆盖 Polarion 的审批、发布及退回规则。本版调用目标服务器 WSDL 的 `performWorkflowAction`，使流程权限、动作约束和审计记录仍由 Polarion 统一执行。
- 修改范围仅涉及新增 MCP 工具、SOAP 客户端、隔离测试、文档和工具图；未改变现有工具的确认值、既有需求数据或 Polarion 配置。

### 验证

- 单元和 SOAP 契约测试覆盖动作可用、动作不可用、过期时间戳、请求参数和目标状态回读。
- 强制只读真实环境确认 8 类写工具均在网络变更前拒绝。
- 真实写入闭环仅操作脚本新建的项目级临时项 `REDACTED-ITEM`、`REDACTED-ITEM`；在 `REDACTED-ITEM` 上执行 `action_id=3`，回读确认目标状态为 `reviewed`，随后删除两项并独立确认不存在存活对象。
- 初始临时 task/requirement 动作因负责人或解决结果必填条件被 Polarion 拒绝；对应临时项 `REDACTED-ITEM`～`REDACTED-ITEM` 均由清理分支删除，并独立确认 `unresolvable=true`。正式工作项和既有流程记录始终未作为测试数据。

## [0.5.0] - 2026-08-28

### 新增

- 新增 `polarion_add_work_item_comment`，在明确指定的既有工作项上新增顶层评审评论，并按返回 URI 回读核对标题和正文。
- 新增 `polarion_set_comment_resolved`，把评论设置为已解决或重新打开，并通过 `isResolvedComment` 独立验证最终状态。
- 两个评论写工具均支持可选 `expected_updated` 并发保护和与项目、工作项、评论及目标状态绑定的精确确认字符串。

### 验证

- 单元和 SOAP 契约测试覆盖富文本评论、URI 回读、解决状态回读和过期时间戳拒绝。
- 强制只读真实环境确认 7 类写工具均在网络变更前拒绝。
- 隔离写入闭环仅操作新建临时项 `REDACTED-ITEM`、`REDACTED-ITEM`：完成评论新增、设为已解决、重新打开、关联及解除关联，随后删除两项；独立读取均确认 `unresolvable=true`。
- 未修改任何既有需求、评论或追踪关系。

## [0.4.0] - 2026-08-28

### 新增

- 扩展 `polarion_get_work_item`，返回作者、负责人、上一状态、优先级、严重度、解决结果、到期日期、评论、审批、附件元数据和自定义字段。
- 新增只读工具 `polarion_list_work_item_actions`，列出工作项当前可执行及不可执行的流程动作、目标状态、所需特性和不可用原因。
- 评论保留父子关系、解决状态和标签；附件只返回元数据，不下载文件内容。

### 验证

- 使用目标服务器真实 WSDL 核对 WorkItem、Comment、Approval、Attachment 和 WorkflowAction 数据结构及 `getAvailableActions`/`getUnavailableActions` 契约。
- 单元和 SOAP 契约测试覆盖非空评论、审批、附件、人员和流程动作解析。
- 强制只读真实环境中，`REDACTED-ITEM` 成功返回 2 个附件元数据、3 个自定义字段和 2 个可执行流程动作；项目当前没有带评论或审批的可查询样本，因此这两类非空现场样本保留为 partial。
- 本版真实环境验证未创建、修改或删除任何 Polarion 内容。

## [0.3.1] - 2026-08-28

### 修复

- 重写 11 个 MCP 工具的 description，不再只描述工具能力，同时明确用户在什么诉求和上下文下应调用该工具。
- 增加相邻工具的选型边界，例如已知 ID 读取与条件查询、文档内盘点与全项目检索、字段修改与追踪关系维护。
- 更正关联工具说明，实际验证使用目标工作项的专用反向关联接口，不再误写为源工作项普通回读。

### 验证

- MCP stdio 冒烟测试新增 description 触发场景完整性检查，确保所有工具均包含可判定的“当……时使用”路由语义。
- 本版只修改工具元数据、文档和测试，不执行任何 Polarion 写操作，也不修改现有需求。

## [0.3.0] - 2026-08-28

### 新增

- 新增 `polarion_list_link_roles`，读取目标项目实际配置的追踪关系角色及中文名称。
- 新增 `polarion_add_work_item_link`，通过源工作项、目标工作项和角色建立追踪关系，并在操作后回读验证。
- 新增 `polarion_remove_work_item_link`，解除指定追踪关系并回读确认链接消失。
- 建立和解除关系均支持 `expected_updated` 源工作项并发保护，以及与项目、源、角色、目标精确绑定的确认字符串。

### 文档

- MCP 工具标题、说明和主要 Markdown 输出统一改为中文。
- README、工具地图、工具参考、功能覆盖和验证记录同步到 11 个工具。

### 验证

- 使用目标 Polarion 的真实 WSDL 核对 `addLinkedItem`、`removeLinkedItem` 和链接角色枚举契约。
- 真实只读认证环境成功读取 16 个追踪角色；测试子进程确认 5 类变更工具均在只读模式下于网络变更前被拒绝。
- 隔离写入验证仅对两条自建临时 task 执行建立和解除追踪关系，随后删除临时项并独立确认残留为 0；未修改任何既有需求或既有关系。

## [0.2.4] - 2026-08-28

### 修复

- 更正写入能力策略：创建、修改和删除默认可用，不再要求先开启全局写入开关。
- 项目及 LiveDoc 白名单改为可选的管理员限制；未配置白名单时不阻断正常编辑。
- 安装器不再把 MCP 固定注册为只读模式。

### 安全

- 保留显式目标、精确确认、乐观并发保护和写后字段回读。
- 认证读取测试强制在只读子进程中运行；真实写入自测新增隔离且可丢弃 Sandbox 的明确确认，禁止把现有正式需求当作测试对象。

## [0.2.3] - 2026-08-28

### 新增

- 查询工作项时返回真实总数，并提供有边界限制的 `offset`/`limit` 结果窗口。
- 新增默认拒绝写入模式，通过明确的项目白名单和 LiveDoc 位置白名单限定写入范围。
- 更新和删除操作新增可选的 `expected_updated` 乐观并发保护。
- 创建和更新操作新增字段级回读验证明细。

### 修复

- 超大 JSON 文本响应不再因截断而变成无效 JSON。
- 错误信息明确标识失败操作，MCP 服务器版本统一从 `package.json` 获取。
- 修正文档工具说明，并在连接状态中显示当前写入策略。

### 安全

- 新安装默认配置为只读；未启用写入或目标未命中白名单时，在发送网络变更请求前直接拒绝。

## [0.2.2] - 2026-08-26

### 修复

- 使用 Node.js 测试文件枚举器替代依赖 Shell 的通配符，使 `npm test` 可在 Windows 和 Linux 的 Node.js 20、22、24 环境运行。

## [0.2.1] - 2026-08-26

### 修复

- GitHub Release 包新增 `src/`、测试、`tsconfig.json` 和可发布的 `npm-shrinkwrap.json` 锁定文件，使安装器能直接从解压产物执行 `npm ci`、编译和测试。

## [0.2.0] - 2026-08-26

### 新增

- 提供 8 个 MCP 工具，覆盖连接状态、文档和工作项读取、Lucene 查询、文档列表、创建、选择性更新和删除。
- 写入确认值严格绑定项目及工作项标识。
- 支持通过 `project_id` 或同源 Polarion 门户 URL 使用多项目上下文。
- Windows 使用 DPAPI 保存密码或个人访问令牌凭据。
- 提供一键 Codex 安装、卸载、环境诊断和可复现的 npm 构建流程。
- 提供单元测试、协议烟测、认证读取测试和需主动启用的可回滚写入测试。
- 提供公开文档、安全模型、功能覆盖矩阵、持续集成和 SVG 架构图。

### 安全

- 从可分发源码中移除私有服务器默认值、项目标识、凭据和本机专用路径。
- 非本地 Polarion 地址必须使用 HTTPS；仅受信任测试系统可显式覆盖。
- 未提供精确确认字符串时，禁止所有写操作。

## [0.1.0] - 2026-08-26

### 新增

- 完成首个只读 SOAP 概念验证版本。

[0.5.0]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.5.0
[0.4.0]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.4.0
[0.3.1]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.3.1
[0.3.0]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.3.0
[0.2.4]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.2.4
[0.2.3]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.2.3
[0.2.2]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.2.2
[0.2.1]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.2.1
[0.2.0]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.2.0
[0.1.0]: https://github.com/suzike/polarion-mcp-server/releases/tag/v0.1.0
