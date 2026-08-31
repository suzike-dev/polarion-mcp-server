# 发布验证记录

版本：1.9.0
日期：2026-08-31

## v1.9.0 业务读取能力探测与模块图片恢复闭环

- 91/91 单元与 SOAP 契约测试通过；51 工具 stdio smoke 通过。新增测试证明 SOAP 登录与项目、LiveDoc、工作项权限相互独立，附件字节探测必须显式启用且受容量上限约束；模块图片恢复计划会合并重复引用并保留来源工作项与原生 PDF 证据。
- BE14 强制只读现场探测：SOAP 认证、项目、LiveDoc、`SPE-520` 工作项读取均通过；既有工作项附件 402,540 字节下载和 SHA-256 通过；LiveDoc 模块级附件枚举按目标 SOAP 合约明确为 `unsupported`，总体因此为 `partial`，不是权限失败。
- 新的完整性默认门禁现场通过：使用隔离恢复清单直接调用需求包工具，输出 435 条需求，257 条有正文、178 条源端空正文，模块图片未解析 0，恢复状态 `no_missing_assets`，需求包和追踪清单摘要均生成。
- 同一次隔离回归确认 56 个可访问项目、8 个项目组、BE14 10 个 LiveDoc/563 个文档工作项、完整 SWR 435 项，并确认 16 条写入路径均在网络写入前被只读策略拒绝；没有修改 Polarion、正式模型或正式需求集。
- v1.8.0 的 MATLAB R2023b 隔离 `.slreqx` 435/435 动态证据继续适用；本轮服务端改动未修改 MATLAB 导入器，未重复执行 R2023b，也未安装/执行 R2025b。
- `npm audit` 两条路径均未取得有效审计结果：当前国内镜像返回审计端点未实现，官方 npm registry 在 TLS 建连前断开。因此 v1.9.0 依赖漏洞状态仍为未验证，不宣称漏洞为 0；源码、Git 历史安全扫描和打包检查均已通过。

## v1.8.0 Polarion 到 Simulink Requirements 与测试追踪闭环

- 88/88 单元与 SOAP 契约测试通过，新增测试覆盖乱序大纲层级、LiveDoc 段间正文、模块图片误匹配防护、附件图库、表格/列表富文本、真实空正文、安全导航 URL、工件角色和模型/测试追踪摘要。
- BE14 既有只读快照离线回归：435 条需求；15 条从 LiveDoc 片段恢复；257 条有效正文、178 条真实空正文；149 个图片引用全部内嵌，未解析 0；`SPE-686`、`SPE-805` 确认为来源即空的功能需求。
- MATLAB MCP Code Analyzer 对新导入器返回 0 问题。既有桌面会话被旧需求集未保存提示占用，动态验证改用独立 MATLAB R2023b 进程；Simulink Agentic Toolkit 安装/连接自检 PASS。
- R2023b 创建全新隔离 `.slreqx` 并回读：435/435、唯一 ID 435、HMI 章节父级 `SPE-566`、36 个含图片条目、未解析图片 0。未覆盖正式模型、正式需求集或 Polarion 工作项。
- 本轮 R2025b 未安装，因此没有复用旧证据冒充本轮动态验证；兼容声明仍保留历史已验证边界。
- `npm audit` 两次尝试均未取得结果：国内镜像不实现审计端点，npm 官方端点在 TLS 建连前断开。因此本轮依赖漏洞状态为未验证；源码与 Git 历史安全扫描均已通过。

## v1.7.0 DOCX、历史基线与结构化测试用例

- 两轮 `npm run verify`：81/81 单元与 SOAP 契约测试、49 工具 stdio smoke、8 张 SVG、源码安全扫描和 Git 历史扫描全部通过；`git diff --check` 通过。
- npm 官方审计端点返回 0 个漏洞；`npm pack --dry-run` 成功，包版本为 1.7.0。
- 目标 Polarion 以 `POLARION_WRITES_ENABLED=false` 强制只读：56 个可访问项目、8 个项目组；BE14 10 个 LiveDoc、563 个文档工作项，完整 SWR 为 435 项。
- 历史基线 revision `47767` 返回 10 个 LiveDoc；完整 SWR 的基线 JSON/DOCX 导出成功，Open XML 校验通过。现场发现并修正目标服务字段选择键应为 `module`、返回属性为 `moduleURI`。
- HEAD 统一导出生成 JSON/HTML/Markdown/DOCX；Markdown 工作项覆盖率 100%、缺图 0，DOCX 校验通过。所有已确认写工具（含自定义字段写入）均在访问正式工作项前被只读策略拒绝。
- MATLAB R2023b（优先）与 R2025b 均使用 MATLAB MCP、代码分析和 Simulink Agentic Toolkit 完成隔离追踪测试；两版均验证幂等、错误工件拒绝、无效 Implement/Verify 拒绝和空清单。
- 结构化测试用例真实写入未在正式项目执行；写路径由契约测试覆盖，现场仅验证正式项目只读拒绝。真实写闭环必须使用可丢弃 Sandbox 并清理。

## v1.6.0 统一导出、Markdown 质量与证据闭环

- 43 个 MCP 工具通过 stdio smoke；新增 5 个工具均具备明确触发场景、严格 Schema、数量/容量上限和准确副作用 annotations。
- 75 项单元/契约测试通过，覆盖富文本清洗、合并表格展开、颜色与上下标、通用/Obsidian 图片、标准图片标题语法、需求追踪标记、标题层级、缺图、错列表格、格式校验和 SHA-256 清单。
- 目标 Polarion 强制只读现场闭环：BE14 完整 SWR 导出 435 个工作项、119 个附件（27,906,089 字节）、4 个主产物；Markdown 质量 100 分，工作项覆盖率 1、标题跳级 0、311 张逻辑表格、缺图 0；证据报告校验 123 个产物全部有效。
- 原生 PDF 为 12,514,956 字节；`SPE-520` 既有附件为 402,540 字节。服务器即时生成的 PDF 不要求跨运行字节数或哈希固定。
- MATLAB R2023b 与 R2025b 均在独立新会话中通过 MATLAB MCP、Code Analyzer、7 个 helper、Requirements Toolbox、Simulink Test、`model_overview` 和 `model_read`；R2023b 仍为优先版本。
- 15 类 Polarion 写工具全部在网络写入前拒绝；没有创建、修改或删除任何 Polarion 内容，所有导出物位于随机系统临时隔离目录。
- `npm run verify`、npm 官方 registry 生产依赖审计（0 漏洞）、149 条目打包预检、Git 差异检查和两张更新图的 Edge 原尺寸渲染均通过。

## v1.5.0 项目内容识别与 SRS 最新版选择闭环

- 38 个 MCP 工具通过 stdio smoke；新增 4 个工具均具备触发场景、严格 Schema、只读 annotations、数量上限和显式证据字段。
- 68 项单元/契约测试通过，覆盖项目组递归、项目读取、Module 工作项计数、SRS 关键词/阶段边界/车型/版本识别以及稳定选择与中文落选理由。
- 目标 Polarion 强制只读现场闭环：读取 8 个项目组；BE14 项目摘要返回 10 个 LiveDoc、已统计 563 个文档工作项；候选发现实际计数 2 个关键词候选、筛出 1 个合格 SRS/SWR，9 个跳过项均保留原因，最终选择完整 SWR（435 项）作为该车型结果。
- 新能力明确标记 `source_revision: head` 和 `baseline_revision: null`，未把当前数据冒充为 Polarion baseline。
- `npm run verify` 全部通过：68/68 测试、38 工具 smoke、8 张 SVG 校验、安全扫描和 Git 历史秘密扫描均正常；生产依赖审计为 0 个漏洞，npm dry-run 包含 137 个条目。
- MATLAB R2023b 与 R2025b 均在独立新会话中通过 MATLAB MCP、Code Analyzer、7 个 helper、Requirements Toolbox、Simulink Test、`model_overview` 和 `model_read`；R2023b 仍为优先版本。
- 15 类 Polarion 写工具继续在网络写入前全部拒绝；没有创建、修改或删除任何 Polarion 内容。最终只读回归同时验证原生 PDF 12,515,069 字节、435 项结构化快照、119 个附件清单、批量 manifest 续跑和 402,540 字节既有附件下载；PDF 是服务器即时生成物，不要求跨运行字节数或哈希固定。

## v1.4.0 结构化快照与可恢复批量导出闭环

- 34 个 MCP 工具通过 stdio smoke；新增工具均包含“当……时使用”的触发场景、严格 Schema 和本地非破坏性副作用标注。
- 64 项单元/契约测试通过，新增覆盖确定性 JSON、HTML 内容转义与 CSP、计划排序/去重和稳定摘要、错误分类、不可变检查点、最终清单加载及断点状态恢复。
- dry-run 在无 Polarion 网络环境下可生成计划摘要；摘要不一致的 execute 在网络访问和本地写入前被拒绝。
- 目标 Polarion 强制只读现场闭环：BE14 SWR 共 435 个工作项；JSON/HTML 快照成功；识别并隔离下载 119 个既有附件，共 27,906,089 字节；单文档批量计划完成、摘要一致、最终 manifest 生成。
- 现场测试先后发现并修正目标服务器不接受 `moduleURI` 字段键、文档标题默认文件名与最终安全字符集不一致两个问题；修复后完整重跑通过。
- 15 类 Polarion 写工具继续在网络写入前全部拒绝；所有新增写入只发生在系统临时隔离导出目录，没有创建、编辑或删除任何 Polarion 内容。

## v1.3.0 项目发现与只读导出闭环

- 32 个 MCP 工具通过 stdio smoke：名称、触发场景 description、严格 Schema、annotations 和强制只读策略均符合预期。
- 单元/契约测试覆盖根项目组递归项目发现、项目限定 Module 查询、PDF/附件 Base64 解码、隔离路径约束、原子落盘、SHA-256、同内容复用和异内容拒绝覆盖。
- 目标 Polarion 强制只读最终在线闭环：认证成功，发现 56 个可读项目；BE14 返回 10 个 LiveDoc，条件查询命中 4 个；完整 SWR PDF 导出 12,514,980 字节；`SPE-520` 既有附件下载 402,540 字节。两个本地产物均返回 SHA-256；PDF 是服务器即时生成物，不要求跨运行哈希恒定。
- 在线测试将 `POLARION_WRITES_ENABLED=false` 注入独立子进程，15 类写操作全部在网络写入前拒绝；导出根目录为每次新建的系统临时隔离目录，没有修改 Polarion 或正式工作空间内容。
- `title:*` 在目标安装的 Module 查询解析器中被拒绝，工具按服务器错误结构化返回；在线测试改用服务器接受的 `title:Software`，文档明确不假定工作项 Lucene 与 Module 查询语法完全相同。
- `capability-overview.svg` 与 `tool-map.svg` 已更新为 32 个工具；能力域数量合计为 32，Chrome 以 1600 × 1700 原尺寸渲染检查，无文字溢出、遮挡或交叉箭头。

## v1.2.5 README 项目介绍完整化

- README 首段扩展为产品定位、读取分析、写入治理、安全机制、MATLAB/Simulink 追踪和当前边界六部分。
- 逐项与 27 个 MCP 工具、7 个 MATLAB helper、功能覆盖矩阵及安全模型核对；创建、修改、删除、评论、人员、审批、附件、工作流和追踪描述与当前实现一致。
- 测试用例自动编写继续明确标记为 partial，没有把通用 `testcase` 工作项创建冒充结构化测试用例工程。

## v1.2.4 高频写入场景与测试用例边界

- 源码核对确认：`polarion_create_work_item` 提供 `document_location` 时通过 `createWorkItemInModule` 在指定 LiveDoc 创建工作项；创建字段为标题、描述和类型。
- 能力图首屏突出 LiveDoc 新增、选择性编辑和精确删除三个已支持业务场景；测试用例编写明确标记为部分支持，未把缺少的结构化步骤和自定义字段能力写成已完成。
- 业务场景区和 27 项工具区完成原尺寸浏览器视觉检查及 SVG 自动校验。

## v1.2.3 全景图逐工具说明

- 27 个 MCP 工具全部在能力图中给出短名和中文用途；九类能力数量合计为 27，并与 smoke 输出逐项核对。
- 原尺寸浏览器渲染检查确认无文字溢出、遮挡和交叉连线；MATLAB R2023b 优先、R2025b 兼容及统一安全边界仍完整可见。
- 1600 × 1380 纯 SVG 通过 XML、可访问性、viewBox、字号和外部资源约束校验。

## v1.2.2 README 能力全景图

- 新增 `docs/images/capability-overview.svg`，以 1600 × 1040 画布呈现使用入口、27 个工具的九类能力、Polarion 与 MATLAB/Simulink 系统落点，以及统一写入安全底座。
- 图中明确 MATLAB R2023b 优先、R2025b 兼容；采用纵向分层和无交叉线布局，避免原有配图箭头杂乱问题。
- 纯 SVG 源文件通过 XML、可访问性、viewBox、字号和外部资源约束校验；README 路径与版本元数据完成一致性检查。

## v1.2.1 双版本兼容与两轮自检闭环

- 第 1 轮由工具链、安全、MATLAB/Simulink 三个独立 Agent 审查；所有已确认问题均修复后进入第 2 轮独立复审。
- TypeScript 严格编译通过；51/51 单元与 SOAP 契约测试通过；27 个 MCP 工具的名称、Schema、annotations 和触发场景通过 smoke 验证；SVG、工作树与完整 Git 历史安全扫描、npm 官方 registry 依赖审计和包预检通过。CI Actions 锁定 SHA，并以完整历史和 `npm ci --ignore-scripts` 执行。
- 追踪 URL 拒绝可执行 `matlab:` scheme、非许可本机 MATLAB 函数和站点根级托管前缀；同一 URL 重复或多角色停止自动变更。批量与声明式同步使用 `updated` best-effort 漂移预检和逐次回读。Polarion 超链接 SOAP 无原子 CAS；失败时不自动回滚，而是报告已确认日志与未知项，并要求重新预检确认。
- MATLAB R2023b 与 R2025b 均由真实 MATLAB MCP 启动；7 个 helper 的 Code Analyzer findings 为 0，Requirements Toolbox/Simulink Test 的幂等链接、模型/Test 参数互换拒绝、错误 Implement/Verify 分类、单条和空清单 JSON、`model_overview` 与 `model_read` 全部通过。自动发现顺序优先 R2023b。
- 真实 Polarion 强制只读进程验证 15 类写工具均在网络写入前拒绝。最终隔离项 `SPE-1045`、`SPE-1046` 完成评论、关系、附件、Simulink 链接和声明式同步后删除；再次独立读取均为 `unresolvable=true`、`live_object=false`。
- 负责人、审批和批量工作流执行仍为 partial：临时项没有允许负责人或审批样本，流程被负责人/解决结果必填规则拒绝；未修改任何既有工作项。

## v1.2.0 声明式追踪同步闭环

- TypeScript 严格编译通过；44/44 单元与契约测试通过；27 个 MCP 工具的名称、Schema、annotations 和“当……时使用”触发场景通过 smoke 验证。
- 同步算法覆盖：只删除显式 URL 前缀与角色范围内记录；非托管角色冲突不覆盖；摘要对输入顺序稳定，并随当前远端状态变化。
- MATLAB R2025b MCP 实际调用 Code Analyzer、Requirements Toolbox 和 Simulink Test；隔离需求 `SPE-TEMP-1` 建立 1 条模型 `Implement` 与 1 条测试 `Verify`，导出 2 条导航清单。
- Simulink Agentic Toolkit 实际执行 `model_overview` 与 `model_read`，均读取隔离 `trace_model.slx`；测试退出后整个系统临时目录删除。
- 真实 Polarion 强制只读进程验证 15 类写工具均在网络写入前拒绝，包含 `polarion_sync_simulink_trace`。
- 最终代码复测使用真实隔离项 `SPE-1041`、`SPE-1042`，完成声明式新增、清空和独立回读；测试删除两项后，再次独立读取均为 `unresolvable=true`、`live_object=false`。
- 负责人、审批和批量工作流执行仍为 partial：目标项目临时项没有允许负责人或审批样本，流程被负责人/解决结果必填规则拒绝；既有 PRO 内容未修改。

## v1.1.0 ReqIF—模型—测试追踪闭环

- MATLAB R2025b、Requirements Toolbox、Simulink Test、MATLAB MCP 与 Simulink Agentic Toolkit 全部实际调用。
- 隔离数据链：1 条编辑需求 → Polarion 模板 ReqIF → 1 条引用需求 → 隔离模型块 `Implement` → 隔离 Test Manager 用例 `Verify` → 追踪审计 → 追踪矩阵。
- 回读结果：`REQIF_IMPORTED=1`、`IMPLEMENT_LINK=1`、`VERIFY_LINK=1`、`AUDIT_IMPL=1`、`AUDIT_VERIFY=1`、`MATRIX_OPENED=1`、`CLEANED=1`。
- `polarion_batch_simulink_trace` 的映射规范化和摘要稳定性加入单元测试；40/40 通过，26 工具 smoke 通过。
- 真实只读进程对 14 类写工具执行网络前拒绝验证；新增批量追踪工具未向正式对象发送写请求。
- 真实隔离项 `SPE-1037`、`SPE-1038` 完成摘要预检、批量新增/解除和回读，随后删除；独立复核均为 `unresolvable=true`、`live_object=false`。

## v1.0.0 全量能力闭环

- 严格编译、39 项单元/契约测试、25 工具 MCP smoke、SVG 校验、安全扫描和生产依赖审计纳入发布 Gate。
- 真实只读测试：SOAP 认证成功；读取当前用户、项目用户、允许负责人、`SPE-520` 的 4 条历史、1 条项目基线；13 类写操作全部在只读策略处、网络调用前拒绝。
- 真实隔离写测试：仅创建脚本自有项目级临时项 `SPE-1025`～`SPE-1036`。附件创建/更新/删除、Polarion 侧 Simulink 超链接新增/解除、评论、工作项关系及历史回读完成。
- 12 个临时项均由清理分支删除；独立重新连接读取全部返回 `unresolvable=true`、`live_object=false`。既有需求、评论、附件、关系、工作流和基线均未作为写测试对象。
- 负责人现场验证为 partial：临时项返回 0 个允许负责人；审批现场验证为 partial：没有审批可用隔离样本。批量流程执行到达 Polarion 后因负责人/解决结果必填条件被拒绝，未误报为成功。
- Simulink 现场验证：使用 MATLAB R2025b MCP 与 Simulink Agentic Toolkit 真正打开正式 `TMS_SenCorr.slx`，只读返回 123 个容器、116 输入和 88 输出；正式模型未保存。隔离模型成功生成 `polarion_trace_isolated~mdl.slmx`，回读 1 条 Polarion URL 链接后删除临时目录。

## 自动化验证

- TypeScript 严格编译：通过。
- 单元及 SOAP 契约测试：51/51 通过。
- MCP stdio 工具发现：27 个工具名称、Schema、副作用标注和触发场景 description 符合预期。
- 27 个 description 均包含“当……时使用”的可判定触发语义，并明确容易混淆工具之间的选型边界。
- 评论新增契约：确认发送 `addComment`，富文本类型、标题和正文符合目标 WSDL，并按返回 URI 回读验证。
- 评论状态契约：确认发送 `setResolvedComment`，再调用 `isResolvedComment` 独立验证最终状态。
- 评论并发保护：工作项时间戳不一致时，在网络变更前拒绝新增或修改评论状态。
- 审查上下文解析：非空评论、审批、附件、人员、自定义字段及流程动作契约测试通过。
- 工作流动作读取：确认发送 `getAvailableActions` 和 `getUnavailableActions`，只读工具不调用 `performWorkflowAction`。
- 工作流动作执行：先确认 `action_id` 当前可用，再发送 `performWorkflowAction`；动作不可用或 `expected_updated` 过期时在网络写入前拒绝，执行后回读目标状态。
- 建立链接契约：确认发送 `addLinkedItem`，源 URI、目标 URI 和角色字段符合目标 WSDL。
- 解除链接契约：确认发送 `removeLinkedItem`，并使用该 WSDL 要求的 `linkedItemURI` 字段。
- 链接回读：通过目标工作项的专用反向关联接口确认源 URI 与角色出现；解除后确认指定关系消失。
- 并发保护：源工作项时间戳不一致时，在网络变更前拒绝建立或解除关系。
- 写入能力策略、查询分页、字段级回读、超大 JSON、SVG 和安全扫描：通过。
- npm 生产依赖审计：发布时未发现已知漏洞。

## 真实 Polarion 只读验证

以下验证使用本机 DPAPI 凭据和强制只读的独立测试子进程；未输出凭据或需求正文：

- WSDL 可访问，SOAP 认证成功。
- 目标项目成功读取 `workitem-link-role` 枚举，共 16 个角色：`parent`、`implements`、`refines`、`depends_on`、`duplicates`、`follow_up`、`verifies`、`assesses`、`triggered_by`、`mitigates`、`uses`、`affects`、`tracks`、`derived_from`、`branched_from`、`relates_to`。
- 创建、修改、删除、建立链接、解除链接、新增评论、设置评论状态、执行流程动作 8 类变更工具均使用正确确认值发起测试，但全部被测试子进程的只读策略在网络变更前拒绝。
- 既有文档、工作项、追踪关系、附件、评论、工作流和基线均未修改。
- v0.3.1 的真实环境复核全程强制只读，没有创建临时工作项，也没有发送任何网络写请求。
- v0.4.0 使用 `SPE-520` 只读复核：工作项 ID 和查询结果一致，返回 2 个附件元数据、3 个自定义字段、2 个可执行动作和 0 个不可执行动作。
- 项目索引对 `HAS_VALUE:comments` 和 `HAS_VALUE:approvals` 均返回 0；因此评论、审批的非空现场解析状态为 partial，不能据此声称现场非空验证完成。
- v0.4.0 未调用流程动作、附件下载或任何变更接口。

## 真实 Polarion 隔离写入验证

- `polarion_list_link_roles` 已在真实目标项目完成端到端验证。
- 测试仅新建两条带 `MCP SELF-TEST` 标识的项目级临时 task：`SPE-1015` 和 `SPE-1016`，未把任何既有需求或既有工作项作为测试数据。
- 已依次完成创建、标题更新、使用 `relates_to` 建立关系、专用反向关联回读、解除关系、确认关系消失以及删除两条临时项。
- 测试脚本完成删除后重新连接并逐项确认不存在；另以独立只读查询检索 `title:"MCP SELF-TEST"`，返回总数 0、结果数 0。
- `polarion_add_work_item_link` 和 `polarion_remove_work_item_link` 的真实隔离写入闭环状态为完成。
- v0.5.0 仅新建临时项 `SPE-1017` 和 `SPE-1018`；在 `SPE-1017` 上新增临时评论，完成设为已解决和重新打开的双向回读验证。
- 两条临时项均已删除；独立读取结果为 `unresolvable=true`、`live_object=false`，评论随所属临时项一并清理。
- `polarion_add_work_item_comment` 和 `polarion_set_comment_resolved` 的真实隔离写入闭环状态为完成。
- v0.6.0 仅在新建临时项 `SPE-1024` 上执行流程 `action_id=3`，工作项状态回读为目标状态 `reviewed`，闭环状态为完成。
- 本次成功闭环的 `SPE-1023`、`SPE-1024` 已删除；独立读取确认 `unresolvable=true`、`live_object=false`。
- 前两轮隔离尝试中，Polarion 分别因负责人和解决结果为空拒绝 `Start Progress`/`Reject`；清理分支删除 `SPE-1019`～`SPE-1022`，独立读取同样确认四项均无存活对象。该现场结果证明“动作被列为可用”仍可能受业务必填字段约束。

## 当前验证边界

- 正式 LiveDoc 内创建、非空评论/审批样本、浏览器主动标签页选择仍保持原有条件或 partial 状态。
