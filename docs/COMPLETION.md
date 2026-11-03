# 1.10.0 能力补齐与使用入口

1.10.0 在 GitHub Release V1.9.1 / f7953d8 基础上增强。当前共有 **69 个 MCP 工具**。实现状态、现场权限和客户端加载状态分别核对，不以工具数量代替验收。

## 能力入口

| 场景 | 工具或原生入口 | 已实现行为 |
|---|---|---|
| 连续阅读大文档/查询 | `polarion_read_work_items_page` | 首次读取后持久化快照，游标续页不访问源端，可跨 MCP 重启；返回截断、来源和捕获时间 |
| 文档图片无法下载 | `polarion_recover_module_assets` | REST 内容入口、同源模块下载入口，准确文档/文件匹配、字节校验、恢复清单；需求包默认自动调用 |
| 长时间批量导出 | `polarion_export_documents_batch` 的 `background=true` | 独立后台进程、跨进程任务锁、逐文件恢复、状态查询；启动端关闭后仍继续 |
| 停止/恢复导出 | `polarion_cancel_export`、`polarion_get_export_run` | 文档或附件边界暂停，保留完成文件；同计划、run_id 和摘要恢复，查询最近持久化事件 |
| 大图片中断续传 | 模块资源 HTTP 下载层 | 强 ETag / Content-Range / If-Range，按完成块记录及哈希恢复；不支持 Range 时整文件下载 |
| 合并表及富文本 | `polarion_edit_complex_table` | 合并格感知的增删行列、合并/拆分、局部富文本；完整预览、漂移检查、写后独立回读 |
| Excel 往返 | `polarion_export_table_xlsx` → `polarion_edit_complex_table` | 原生 XLSX、合并范围、隐藏来源元数据、值变更预览及写回；未变格保留原 HTML |
| 需求 I/O 与模型/字典对照 | `polarionExportInterfaceManifest` → `polarion_validate_model_interface` | 根端口与明确字典参数清单，显式映射、单位换算、缩放偏置、范围及 IEEE 编码误差 |
| LiveDoc 章节调整 | `polarion_move_document_part` | 原生 SOAP/REST 子树移动，父级和同级位置预览，摘要确认，身份/正文/关系/层级/自由正文回读 |
| 既有 Obsidian vault 同步 | `polarion_sync_vault` | 来源区段落三方合并、人工区保留、冲突整批不写、源删除保留、备份与中断恢复 |
| 跨文档/项目影响分析 | `polarion_analyze_requirement_impact` | 有界关系传播、路径证据、明确项目适用性；匹配需求/工件摘要的测试证据判定 |
| 既有原生需求集更新 | `polarionSyncSimulinkRequirementsPackage` | 原 SID 就地更新、原链接保留、字段三方冲突、父级移动、删除标记、备份和原生回读 |
| 写操作响应丢失 | `write_operation_id`、`polarion_inspect_write_operation` | 所有注册业务写工具记录 mutation prepared/response；相同已知请求复用响应，结果未知禁止盲重试 |
| 实例能力和部署识别 | `polarion_diagnose`、`polarion_probe_extended_capabilities` | 构建/工具清单/进程标识，SOAP 合约及 REST 文档资源读取状态，明确历史版本边界 |

## 阅读与导出

分页首次调用提供 project_id，并在 document_location 和 query 中选择一个：

```json
{"project_id":"PROJECT","document_location":"Design/SWR","page_size":30}
```

之后只需将 next_cursor 作为 cursor，page_size 可以调整。游标绑定实例和源范围；完整捕获集不是源端原子基线。达到 max_items 时明确 truncated；需要刷新时开始新遍历。默认 SOAP 字段选择器使用 `module`，返回对象属性是 `moduleURI`，两者不能混用。

模块图片恢复接收隔离根内完整 snapshot_path；接受 HEAD 或明确数字 revision 的固定版本来源。下载路径由真实项目、文档和原文件名构成，不用其他工作项的同名附件猜测。auto 优先 REST，失败再尝试模块入口。模块入口需要登录时，使用已配置账号、同源登录表单及 CSRF；不读取浏览器 Cookie。拒绝外域表单、HTML 登录页伪文件及文件签名不符。

`polarion_export_simulink_requirements_package` 默认 recover_module_assets=true、require_complete_images=true。恢复清单绑定实例、文档和来源快照摘要。任何未取得图片都会阻止完整包生成；显式允许部分包时仍保留缺口。字节容量是普通附件与模块图片总和。

HTTP 续传当前用于模块资源；SOAP Base64 附件没有 Range 合约，沿用完整文件恢复。Range 模式按完整块恢复，传输中的当前块重新下载。无强 ETag 时改为整文件；If-Range 后源变化不会拼接两个版本。支持 Range 的实际行为由返回头确认，不能因为代码支持就宣称某个服务器支持。

分段遍历中失败文档保留错误与尝试次数，paused 续段继续后面的 pending 项。所有条目处理完但含失败项时返回 partial，后台停止；之后明确发起相同计划才重试失败项，已完成项校验后复用。写操作 ID 和导出计划绑定 Polarion 实例，不能借共享目录跨实例复用结果。

后台导出先 execute=false 获取 request_digest，再以相同计划传 execute=true、expected_digest、run_id、background=true。documents_per_call、attachments_per_call 控制每段额度；后台自动推进下一段，失败/取消后停止并保留检查点。取消不是强杀当前 HTTP 请求。锁覆盖同一主机和真实目录；Windows 使用 OS 管理的 named pipe，进程崩溃自动释放。跨机器共享目录没有分布式锁。

## 维护与同步

复杂表格和 Excel 的正式参数、拒绝边界见 [TABLE-EXCHANGE.md](TABLE-EXCHANGE.md)。Excel 往返接受值修改；结构修改通过表格操作接口完成。嵌套/非法 HTML 表、跨行组合并及含 colgroup 的列布局不自动猜测修复。数值校验的 passed 仅覆盖显式规则，不代表编译接口或控制算法验证。

章节移动要求 project_id、document_location、work_item_id，可提供 parent 及 before/after 之一；不指定 parent 表示根级。必须取得当前真实归属，引用项不能移动。execute=false 生成完整子树预览，执行须携带 expected_digest 与 confirmation。默认 transport=soap，使用现有登录凭据；可显式选择 rest，失败或超时不会换通道重放。独立回读允许文档配置定义的父子链接随父级变更更新，其他业务关系须原样保留；无法取得自由正文时不会声明完整验证。

若 LiveDoc 含一个无编号标题根，保留该根，移动编号内容时必须明确 parent；不把合法标题误报为丢失大纲。若整个文档未启用编号，使用完整、唯一的 LiveDoc h1–h6 工作项标记确定层级；缺失或重复标记时拒绝写入。

Vault 和影响分析见 [KNOWLEDGE-IMPACT.md](KNOWLEDGE-IMPACT.md)。目标 vault 必须由调用者明确指定，工具仅维护自己的文档子树；不会自动接管任意旧人工页面。跨项目传递需要 confirmed 的适用性依据。测试证据必须匹配需求摘要、工件版本及来源；缺少真实运行结果保持 unknown/requires_review，不生成虚假的 passed。

原生需求集和模型接口使用 [MATLAB-INCREMENTAL.md](MATLAB-INCREMENTAL.md) 中的 MATLAB helpers，通过 MATLAB 环境调用。模型清单是显式隔离副本的静态声明，compiled=false。已有需求集就地保留 SID，旧 importer 工件必须提供 BasePackageFile 后才接管；未保存人工改动、漂移或冲突均拒绝覆盖。

统一写记录位于隔离导出根 write-journal/<operation-id>。参数和顺序绑定摘要；收到响应不等于业务回读成功。可选 write_operation_id 用于重复请求识别，新业务意图用新 ID。inspect 默认在明确项目与工作项 ID 时读取当前对象；批量目标或新建 ID 未被自动提取时需要按 prepared 记录逐项核对。记录不包含 SOAP 会话 Header。未知结果需要读回当前状态，再按当前状态建立新计划；不自动重放或自动撤销不可逆操作。

## 验证边界

正式业务内容保持只读；章节验收仅操作用户明确授权的临时 LiveDoc 和测试工作项。分页跨 MCP 重启续读通过；完整需求包 457 条、270 条有效正文、187 条源端空正文，25 张模块图片自动恢复，未解析模块图片 0。隔离 SOAP/REST + 真实 MCP 子进程覆盖写回、回读、取消、后台恢复、失败与重复请求。Excel COM 16.0 实际打开/修改/保存/回导通过；MATLAB R2023b / Requirements Toolbox 原生 14 项测试通过，显示适配与旧文件迁移证据见 [MATLAB-INCREMENTAL.md](MATLAB-INCREMENTAL.md)。

目标实例 REST attachments/parts 读取为 403，含义是认证或权限尚未满足，不能据此断言产品没有该 API。SOAP 章节移动在授权临时 LiveDoc 上完成 4 次真实写入及独立回读：父级变更、三级嵌套、带子项迁移、移回根级并指定同级位置。全部测试项和临时文档均已删除并回读确认；没有修改正式 Polarion 内容、模型、需求集或知识库。

固定历史基线的 JSON/HTML/Markdown/DOCX、工作项附件、文档图片、原生 PDF 和 Simulink 需求包均已接入。真实基线 47767：407 条需求、40 个工作项附件（6,517,203 字节）、9 张模块图片（2,544,201 字节）、190 页 PDF；历史需求包未解析图片为 0。无效版本、创建前版本或服务端未返回固定版本 URI 时拒绝读取；图片接口返回 HTTP 200 的 missing/permission 占位图也拒绝接收。产品版本仍为 unverified，不能从 WSDL 方法数猜测。

官方合约参考：[Polarion REST API](https://developer.siemens.com/polarion/2512/rest-api-spec.html)、[文档 parts 移动](https://developer.siemens.com/polarion/advanced-concepts.html)、[REST 访问配置](https://developer.siemens.com/polarion/access-rest-api.html)。实现与隔离行为验证不等于所有 Polarion 安装上的现场验证。

## 安装与检查

正式版归档含 dist、源码、锁文件、Windows 脚本、MATLAB helpers 和文档，不含凭据、业务导出、node_modules 或全局配置。从解压目录执行 `npm ci`；仅运行预编译服务可用 `npm ci --omit=dev`，后台 worker 的 MCP client 属于运行依赖。需要重新构建时安装开发依赖后执行 `npm run build`。

按 [INSTALLATION.md](INSTALLATION.md) 显式注册到目标客户端。加载后调用 polarion_diagnose，核对 package_version=1.10.0、69 项工具及编译摘要；磁盘构建不会更新已经启动的进程，必须重启该 MCP。各客户端需分别检查真实配置与新进程构建标识，不能以一个客户端的结果替代其他客户端。

## 历史版本读取

`polarion_export_document_baseline` 和 `polarion_export_document` 支持 `baseline_revision`、`formats: ["json", "pdf"]`、`include_attachments: true`。版本必须是明确的数字仓库 revision，不是基线名称或 HEAD。服务端返回的文档和工作项 URI 必须以 `%<revision>` 固定版本；缓存、下载和来源清单均绑定该快照。

`polarion_export_document_pdf`、`polarion_get_attachment`、`polarion_export_simulink_requirements_package` 也支持可选 `baseline_revision`。需求包默认自动恢复文档图片；`polarion_recover_module_assets` 从快照读取 revision，REST 和模块入口始终携带相同 `?revision=`，不会回退 HEAD。原生 PDF 是服务器在指定文档版本上的导出结果，版式、字体和生成时间仍受服务器当前导出引擎影响，不等于曾经归档过的 PDF 原始文件。

历史附件不存在或无权限会明确失败；清单保留 revision、原始文件名、URI、字节数及 SHA-256。默认隔离目录拒绝以不同内容覆盖同名文件，不同版本宜使用不同 `output_directory`。
