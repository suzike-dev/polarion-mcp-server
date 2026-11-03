# 发布验证记录

## 2026-11-03 正式版 1.10.0 发布复查

188/188 Node 测试、69 工具 MCP 烟测、文档链接与完整参数清单、8 张 SVG 实际渲染和边界检查、源码及历史扫描通过。官方 npm registry 在线生产依赖审计为 0 已知漏洞，已通过现有代理完成；下方旧记录的网络审计失败不代表当前结果。独立审查发现的分段饥饿和跨实例结果复用已修复，新增回归通过。完整复查范围、修复和兼容边界见 [发布复查](docs/RELEASE-REVIEW.md)。


以下为按时间保留的历史验收记录，局部未完成项应以上方最新发布复查和后续记录为准。`work/` 中的现场证据包含业务信息，仅本地保留，不随版本分发。

## 2026-11-03 剩余能力候选版 1.10.0-rc.2

- Node 测试 182/182；69 个 MCP 工具的 schema、用途触发语、注解、禁写配置与本地产物检查通过；8 张 SVG、源码与 Git 历史敏感信息扫描通过。日志 `work/verify-rc2-final.log`。
- 当前实例 WSDL 明确提供 `moveWorkItemToDocument`（位置从 0 开始、不计被移动项，`retainDocumentFlow=false` 保留指定父级）。现有账号 SOAP 可执行，不依赖 REST PAT；REST 读取仍为 403，未做 REST 真实写入。
- 用户明确批准仅在 `Design/MCP_Move_Validation_<unique-id>` 新建与清理临时测试对象。最终 4 次移动均 verified=true：B→A、C→B、B连同C→D、B连同C→根级A之后。独立回读确认身份、正文、自由正文、层级、同级顺序和关系。最终测试项 REDACTED-ITEM 及临时文档删除回读通过；调试各轮对象也分别删除，正式需求未修改。证据 `work/document-move-live-validation.json`，失败轮次保留 `work/document-move-attempt-*.json`。
- 现场发现无编号 LiveDoc 仍有完整 h1–h6 工作项标记，已据此支持结构解析；标题父子关系可只保存在文档结构中而不出现在 `linkedWorkItems`，校验兼容这种表示并保留显式业务链接约束。对应隔离回归覆盖重复/缺失标记、根级位置和结构链接方向。
- 固定基线 47767 全量：407 条工作项、40 个附件，共 6,517,203 字节；9 张文档图片，共 2,544,201 字节；历史 Simulink 包 407 条、235 条有效正文、172 条有效空正文、未解析图片 0。来源 URI 全部带 `%47767`，HTTP 文档图片携带 `?revision=47767`，无 HEAD 回退。证据 `work/historical-live-validation.json`。
- 同一基线原生 PDF 4,044,993 字节，PyMuPDF 实际打开为 190 页，提取 139,518 个字符。SHA-256 `c86859add1d434e7d5112c8de8c6498b46528a06f24dd2905e2b6c5da0e44b70`。这是指定文档版本的服务器重新导出，PDF 生成时间/排版引擎不作历史冻结承诺。证据 `work/historical-pdf-validation.json`。
- 负向验证：revision 1 下 REDACTED-ITEM 不存在时失败；未来 revision 999999999 的 SOAP 附件/PDF 读取失败；HEAD 中 REDACTED-ITEM 新附件不出现在 47767 元数据。模块入口的 `removed_attachment.jpg`、`sorry_bear_attachment_permissions.png` 即使 HTTP 200 也作为失败处理，不凭图片文件头判定成功。证据 `work/historical-pinned-probe.json`、`work/historical-module-headers.json`、`work/historical-attachment-comparison.json`，隔离测试覆盖禁止 HEAD URI及错误版本。
- MATLAB R2023b 14/14 原生测试、4 个 MATLAB 文件 Code Analyzer 无问题。7 条目标警告修复后为 0；完整 457 条新建导入、真实旧 `.slreqx` 隔离副本迁移和同包无变更新通过，456 条父子边、155 处图片、187 条有效空正文、SID 与原始 source base 保留。Requirements Editor 已打开并选中测试需求，原生纯文本读取确认 `<`、`<=`、实体和 `&` 显示语义；CUA 无法获取目标窗口坐标与截图，因此未声明像素显示验收。源包和原旧产物未修改，MATLAB path 与 warning 状态已恢复。显示修复及原生全量验证详见 `docs/MATLAB-INCREMENTAL.md` 和 `work/matlab-display-warning-validation.json`。旧记录将 7 条警告归因于 literal `<` 的判断已被最小复现修正为文字开头、多行 HTML 的编辑器分类问题。


在线依赖审计本次未取得结果：默认镜像不支持 audit 接口，官方 registry 连接在 TLS 握手前断开；本批没有新增第三方依赖。源码与 Git 历史敏感信息扫描通过不等于在线依赖漏洞审计。

## 2026-11-03 全能力候选版 1.10.0-rc.1（前一批历史记录）

- `npm run verify`：**176/176 Node 测试**、**69 工具 MCP smoke**、8 SVG、源码与 Git 历史扫描通过；本地日志 `work/verify-completion.log`。测试包含独立 MCP/后台进程以及隔离 SOAP/REST 服务。
- 持久化分页现场读取 457 条，首/续页各 20 条；关闭并重启 MCP 后续页 offset=20、network_read=false、同一快照 SHA-256。修正现场拒绝的字段选择器 moduleURI，改用合约键 module。
- 最终只读新进程报告版本 1.10.0-rc.1、69 个工具；真实 LiveDoc 章节移动预览通过、executed=false。兼容单一无编号标题根，禁止移动标题根及猜测多无编号节点层级；预览通过仍不代表 REST 写入权限。证据 `work/live-final-check.json`。
- 真实只读完整导出：457 条需求、270 条有效正文、187 条源端空正文；25/25 模块图片自动恢复、6,781,344 字节、失败 0，生成需求包未解析模块图片 0。包 54,170,761 字节，SHA-256 `e29f049310791f1bf1189a5ef96c96d53fdc443cd417ae45f415f677c3efe958`。本地证据 `work/completion-live.json`。
- MATLAB R2023b / Requirements Toolbox：本轮新增 3 个 MATLAB 文件 checkcode 0 findings，**10/10 原生功能测试**通过，包括 SID/人工字段/链接保留、父级移动、冲突、失败恢复、模型/字典接口读取。详见 `docs/MATLAB-INCREMENTAL.md`。
- 同一完整业务包在隔离目录生成 `.slreqx` 并独立 `slreq.load` 回读：**457/457 唯一 ID、456 父子关系、1 根、155/155 图片引用**，Summary/Description/Type/父级 0 差异。187 条有效空正文保留（其中 31 条原始空字符串）。同包增量预览 457 unchanged、0 conflicts；执行复用，SID/父级摘要和文件字节不变。原生文件 78,560,011 字节，SHA-256 `4d62e305bc54a40d74b881f420dd26f7b59378f2d7b0f39272d71ca037c13ba1`。证据 `work/native-full-package-validation.json`。
- MATLAB 对 7 条原文 literal `<` 给出编辑器显示警告；描述逐字和图片数据保留已验证，Requirements Editor 像素显示未验收，未改写原文。
- Excel COM 16.0 实际打开、改值、保存及回导通过；另有 22 项复杂表/XLSX/I/O 数值测试。MCP 集成覆盖导出、Excel 回导、富文本写回、统一日志检查、vault 同步、关系影响和 REST 章节移动。
- 后台导出测试验证启动 MCP 退出后继续、另一进程查进度、重复执行拦截、取消暂停及恢复完成。HTTP Range 测试验证中断后仅取缺失块、强 ETag 变化拒绝；普通 SOAP 附件保留整文件恢复。Vault 测试含真实进程异常退出后的恢复。
- 首次干净安装的后台恢复测试暴露间歇失败。补充末次状态后复现并定位：Windows 读 runtime.json 与频繁 rename 竞争产生 EPERM，进度写入异常被计为导出失败。改为按运行 token 保存不可变身份记录，实时进度通过 OS 进程通道读取，检查点仍由 manifest 持久化；不再替换共享运行状态文件。修复后执行全量协议及干净包复验。
- 目标实例 REST attachments/parts 只读请求均为 **403**；模块图片通过同源模块下载入口完成。真实章节动作及其他业务写入未执行，不能从隔离协议通过推断实例写权限。
- 后台 worker 的 MCP client 已从开发依赖调整为运行依赖并更新到 2.4.0；官方 npm registry 的当前生产依赖审计为 **0 已知漏洞**，本地证据 `work/audit-completion.json`。旧 2.0.0 的 HTTP/OAuth 问题及修复范围见 [官方安全公告](https://github.com/advisories/GHSA-6prh-2h8m-c8cw)；本项目后台使用 stdio，依赖仍统一使用修复版本。
- 历史 JSON/HTML/Markdown/DOCX 继续固定 baseline；历史附件/PDF 字节版本缺乏当前合约证据，保持拒绝 HEAD 回退。没有修改正式模型、vault、客户端全局配置或生产业务内容。

候选归档由 `npm run package:release` 生成，包含逐文件 release-manifest.json 和外部 SHA-256；部署验证使用独立解压目录，详情见下方候选包验收记录。当前客户端加载以 `polarion_diagnose` 为准，不能用磁盘版本代替。

### 候选包验收

- ZIP 中 375 个有效载荷文件逐项大小/SHA-256 校验通过，另附 release-manifest.json，共 376 项；不含 node_modules、凭据、业务导出或本地 work 目录。
- 新解压目录 `work/package-validation-final` 执行 `npm ci --offline --omit=dev --ignore-scripts --no-audit --no-fund` 成功，安装 69 个生产包；无需开发依赖即可运行预编译服务及后台 worker。
- 在该目录直接运行 MCP smoke：69 个工具、schema、注解、只读写拦截全部通过。
- 对安装后的代码运行后台/取消/恢复、Excel/富文本/vault/影响/章节移动 MCP 集成和游标测试：**3/3 通过**。生产包中的 @modelcontextprotocol/client 与 server 均为 2.4.0。
- 仅文档补录后的最终归档再次校验逐文件哈希及已验收的编译摘要；没有把全局客户端注册或真实 REST 写入计为已完成。候选包最终摘要见旁置 `.zip.sha256`；本地汇总 `work/release-validation.json`，安装与协议日志分别为 `work/release-install.log`、`work/release-smoke.log`、`work/release-protocol.log`。

## 2026-11-03 附件分段恢复（未发布）

- `npm run verify` 通过：129/129 测试、58 工具 MCP smoke、8 个 SVG、源码与 Git 历史扫描通过。验证日志为本地 `work/verify-20261103-export-resume.log`。
- 隔离 stdio/SOAP 协议验证：每段只新增 1 个附件，进程重启后继续完成且无重复附件下载；相同任务并发执行被当前进程拒绝，查询仍返回活跃阶段和进度。原生 PDF 只生成一次，DOCX 及附件在再次导出时按来源和 SHA-256 复用。
- 错误与边界验证：下载失败后恢复、来源版本变化拒绝、本地文件损坏/缺失拒绝、缓存记录损坏拒绝、已完成产物重验、失败文档已保存附件占总额度。目录 junction 越界在创建其子目录之前拒绝。异常退出导致主 manifest 计数滞后时，逐文件完成记录仍保留。
- 真实实例保持 writes_enabled=false：读取 457 个工作项和 121 个附件元数据；第一段新增 1 个附件；重启 MCP 后第二段复用 1 个、再新增 1 个。累计 2 个附件、682,761 字节，验证报告为隔离导出根目录下 `validation-resume-20261102T171234088Z/readonly-validation.json`。run_id 使用 UTC 时间；本地验证日期为 11 月 3 日。manifest SHA-256 为 `1f58447d1e6758d6856c7e6d1610f5b0f3badf54502e2140985a9ebc768b1d50`。

现场任务按预定范围保持 paused；没有导出整份业务附件包，没有业务写入。已完成文件的续跑通过验证；单文件字节范围续传、后台取消、跨进程互斥尚未实现。来源元数据摘要和本地哈希校验不等于服务端 HEAD 原子快照或历史附件基线。

## 2026-11-03 I/O 表增强（未发布）

- `npm run verify` 通过：125/125 测试，58 工具 MCP smoke，SVG、源码与 Git 历史扫描全部通过。测试覆盖行/列增删、HTML 属性及行组保留、64 位整数/十进制/浮点边界、物理值与原始值区分、校验阻止写入、修复后写回、规则摘要绑定及写前日志失败拦截。
- 隔离 stdio/SOAP 协议验证：表格行/列变更写回并回读；文档白名单下，真实所属模块和工作项 URI 一致才允许写入。引用项、同 ID 不同 URI、不可解析文档和白名单外文档拒绝执行，白名单外请求在网络前拒绝。
- 既有 2026-11-02 上下文快照离线检查：457 工作项中 160 项含表，共 387 张全部读取；364 张矩形表分别通过行和列插入/删除往返，原 HTML 字符串完全一致，23 张合并/不规则表按声明范围跳过。报告 SHA-256：`7e7ed9774c2e2e7b8f61a968af585ed04a71f1e2e3e416c4c34cebcc555cd379`。
- 真实实例保持 writes_enabled=false：一个工作项的 LiveDoc 归属核验通过；I/O 表 10 行的 signal、direction 字段检查通过，executed=false。未验证该表未映射字段，未对业务实例写入，未修改正式模型或需求集。

合并表结构调整、列宽布局更新、浮点舍入精度、模型接口对照、Excel 同步和 LiveDoc 章节重排不属于本批已验证能力。详细参数见 [增强说明](docs/ENHANCEMENTS.md)。

## 2026-11-02 本地增强（未发布）

开发基线为 GitHub Release V1.9.1 / f7953d8，上游包版本仍为 1.9.0。本批 110 项测试、58 工具 MCP smoke、SVG、源码和历史扫描通过；包含真实 MCP 子进程与隔离 SOAP 服务的表格写入、旧摘要拒绝、写入后响应丢失核对、导出分段恢复、快照比较及增量知识节点测试。

只读实例复验：三个 WSDL 合约解析、认证、项目/LiveDoc 读取及最小字段枚举通过；上下文导出 457 条且同内容复用；一个真实工作项的 3 张表可读，未执行写入。产品版本自动识别、模块图片自动恢复、正式表格写入和其他增强尚未全面验证。详见 [增强说明](docs/ENHANCEMENTS.md) 与 [实施台账](docs/ENHANCEMENT-PROGRESS.md)。

457 条真实上下文的离线同源比较全部 unchanged；知识节点首次生成 457 项、再次全部复用，manifest 复用。生产依赖补丁更新后，官方 npm registry 审计返回 0 个已知漏洞，npm ci 离线重装成功。以下保留原发布的历史记录，不能把历史统计当作当前实例状态。

版本：1.9.0
日期：2026-08-31

## v1.9.0 业务读取能力探测与模块图片恢复闭环

- 91/91 单元与 SOAP 契约测试通过；51 工具 stdio smoke 通过。新增测试证明 SOAP 登录与项目、LiveDoc、工作项权限相互独立，附件字节探测必须显式启用且受容量上限约束；模块图片恢复计划会合并重复引用并保留来源工作项与原生 PDF 证据。
- 验证项目 强制只读现场探测：SOAP 认证、项目、LiveDoc、`REDACTED-ITEM` 工作项读取均通过；既有工作项附件 402,540 字节下载和 SHA-256 通过；LiveDoc 模块级附件枚举按目标 SOAP 合约明确为 `unsupported`，总体因此为 `partial`，不是权限失败。
- 新的完整性默认门禁现场通过：使用隔离恢复清单直接调用需求包工具，输出 435 条需求，257 条有正文、178 条源端空正文，模块图片未解析 0，恢复状态 `no_missing_assets`，需求包和追踪清单摘要均生成。
- 同一次隔离回归确认 56 个可访问项目、8 个项目组、验证项目 10 个 LiveDoc/563 个文档工作项、完整 SWR 435 项，并确认 16 条写入路径均在网络写入前被只读策略拒绝；没有修改 Polarion、正式模型或正式需求集。
- v1.8.0 的 MATLAB R2023b 隔离 `.slreqx` 435/435 动态证据继续适用；本轮服务端改动未修改 MATLAB 导入器，未重复执行 R2023b，也未安装/执行 R2025b。
- `npm audit` 两条路径均未取得有效审计结果：当前国内镜像返回审计端点未实现，官方 npm registry 在 TLS 建连前断开。因此 v1.9.0 依赖漏洞状态仍为未验证，不宣称漏洞为 0；源码、Git 历史安全扫描和打包检查均已通过。

## v1.8.0 Polarion 到 Simulink Requirements 与测试追踪闭环

- 88/88 单元与 SOAP 契约测试通过，新增测试覆盖乱序大纲层级、LiveDoc 段间正文、模块图片误匹配防护、附件图库、表格/列表富文本、真实空正文、安全导航 URL、工件角色和模型/测试追踪摘要。
- 验证项目 既有只读快照离线回归：435 条需求；15 条从 LiveDoc 片段恢复；257 条有效正文、178 条真实空正文；149 个图片引用全部内嵌，未解析 0；`REDACTED-ITEM`、`REDACTED-ITEM` 确认为来源即空的功能需求。
- MATLAB MCP Code Analyzer 对新导入器返回 0 问题。既有桌面会话被旧需求集未保存提示占用，动态验证改用独立 MATLAB R2023b 进程；Simulink Agentic Toolkit 安装/连接自检 PASS。
- R2023b 创建全新隔离 `.slreqx` 并回读：435/435、唯一 ID 435、HMI 章节父级 `REDACTED-ITEM`、36 个含图片条目、未解析图片 0。未覆盖正式模型、正式需求集或 Polarion 工作项。
- 本轮 R2025b 未安装，因此没有复用旧证据冒充本轮动态验证；兼容声明仍保留历史已验证边界。
- `npm audit` 两次尝试均未取得结果：国内镜像不实现审计端点，npm 官方端点在 TLS 建连前断开。因此本轮依赖漏洞状态为未验证；源码与 Git 历史安全扫描均已通过。

## v1.7.0 DOCX、历史基线与结构化测试用例

- 两轮 `npm run verify`：81/81 单元与 SOAP 契约测试、49 工具 stdio smoke、8 张 SVG、源码安全扫描和 Git 历史扫描全部通过；`git diff --check` 通过。
- npm 官方审计端点返回 0 个漏洞；`npm pack --dry-run` 成功，包版本为 1.7.0。
- 目标 Polarion 以 `POLARION_WRITES_ENABLED=false` 强制只读：56 个可访问项目、8 个项目组；验证项目 10 个 LiveDoc、563 个文档工作项，完整 SWR 为 435 项。
- 历史基线 revision `47767` 返回 10 个 LiveDoc；完整 SWR 的基线 JSON/DOCX 导出成功，Open XML 校验通过。现场发现并修正目标服务字段选择键应为 `module`、返回属性为 `moduleURI`。
- HEAD 统一导出生成 JSON/HTML/Markdown/DOCX；Markdown 工作项覆盖率 100%、缺图 0，DOCX 校验通过。所有已确认写工具（含自定义字段写入）均在访问正式工作项前被只读策略拒绝。
- MATLAB R2023b（优先）与 R2025b 均使用 MATLAB MCP、代码分析和 Simulink Agentic Toolkit 完成隔离追踪测试；两版均验证幂等、错误工件拒绝、无效 Implement/Verify 拒绝和空清单。
- 结构化测试用例真实写入未在正式项目执行；写路径由契约测试覆盖，现场仅验证正式项目只读拒绝。真实写闭环必须使用可丢弃 Sandbox 并清理。

## v1.6.0 统一导出、Markdown 质量与证据闭环

- 43 个 MCP 工具通过 stdio smoke；新增 5 个工具均具备明确触发场景、严格 Schema、数量/容量上限和准确副作用 annotations。
- 75 项单元/契约测试通过，覆盖富文本清洗、合并表格展开、颜色与上下标、通用/Obsidian 图片、标准图片标题语法、需求追踪标记、标题层级、缺图、错列表格、格式校验和 SHA-256 清单。
- 目标 Polarion 强制只读现场闭环：验证项目 完整 SWR 导出 435 个工作项、119 个附件（27,906,089 字节）、4 个主产物；Markdown 质量 100 分，工作项覆盖率 1、标题跳级 0、311 张逻辑表格、缺图 0；证据报告校验 123 个产物全部有效。
- 原生 PDF 为 12,514,956 字节；`REDACTED-ITEM` 既有附件为 402,540 字节。服务器即时生成的 PDF 不要求跨运行字节数或哈希固定。
- MATLAB R2023b 与 R2025b 均在独立新会话中通过 MATLAB MCP、Code Analyzer、7 个 helper、Requirements Toolbox、Simulink Test、`model_overview` 和 `model_read`；R2023b 仍为优先版本。
- 15 类 Polarion 写工具全部在网络写入前拒绝；没有创建、修改或删除任何 Polarion 内容，所有导出物位于随机系统临时隔离目录。
- `npm run verify`、npm 官方 registry 生产依赖审计（0 漏洞）、149 条目打包预检、Git 差异检查和两张更新图的 Edge 原尺寸渲染均通过。

## v1.5.0 项目内容识别与 SRS 最新版选择闭环

- 38 个 MCP 工具通过 stdio smoke；新增 4 个工具均具备触发场景、严格 Schema、只读 annotations、数量上限和显式证据字段。
- 68 项单元/契约测试通过，覆盖项目组递归、项目读取、Module 工作项计数、SRS 关键词/阶段边界/车型/版本识别以及稳定选择与中文落选理由。
- 目标 Polarion 强制只读现场闭环：读取 8 个项目组；验证项目 项目摘要返回 10 个 LiveDoc、已统计 563 个文档工作项；候选发现实际计数 2 个关键词候选、筛出 1 个合格 SRS/SWR，9 个跳过项均保留原因，最终选择完整 SWR（435 项）作为该车型结果。
- 新能力明确标记 `source_revision: head` 和 `baseline_revision: null`，未把当前数据冒充为 Polarion baseline。
- `npm run verify` 全部通过：68/68 测试、38 工具 smoke、8 张 SVG 校验、安全扫描和 Git 历史秘密扫描均正常；生产依赖审计为 0 个漏洞，npm dry-run 包含 137 个条目。
- MATLAB R2023b 与 R2025b 均在独立新会话中通过 MATLAB MCP、Code Analyzer、7 个 helper、Requirements Toolbox、Simulink Test、`model_overview` 和 `model_read`；R2023b 仍为优先版本。
- 15 类 Polarion 写工具继续在网络写入前全部拒绝；没有创建、修改或删除任何 Polarion 内容。最终只读回归同时验证原生 PDF 12,515,069 字节、435 项结构化快照、119 个附件清单、批量 manifest 续跑和 402,540 字节既有附件下载；PDF 是服务器即时生成物，不要求跨运行字节数或哈希固定。

## v1.4.0 结构化快照与可恢复批量导出闭环

- 34 个 MCP 工具通过 stdio smoke；新增工具均包含“当……时使用”的触发场景、严格 Schema 和本地非破坏性副作用标注。
- 64 项单元/契约测试通过，新增覆盖确定性 JSON、HTML 内容转义与 CSP、计划排序/去重和稳定摘要、错误分类、不可变检查点、最终清单加载及断点状态恢复。
- dry-run 在无 Polarion 网络环境下可生成计划摘要；摘要不一致的 execute 在网络访问和本地写入前被拒绝。
- 目标 Polarion 强制只读现场闭环：验证项目 SWR 共 435 个工作项；JSON/HTML 快照成功；识别并隔离下载 119 个既有附件，共 27,906,089 字节；单文档批量计划完成、摘要一致、最终 manifest 生成。
- 现场测试先后发现并修正目标服务器不接受 `moduleURI` 字段键、文档标题默认文件名与最终安全字符集不一致两个问题；修复后完整重跑通过。
- 15 类 Polarion 写工具继续在网络写入前全部拒绝；所有新增写入只发生在系统临时隔离导出目录，没有创建、编辑或删除任何 Polarion 内容。

## v1.3.0 项目发现与只读导出闭环

- 32 个 MCP 工具通过 stdio smoke：名称、触发场景 description、严格 Schema、annotations 和强制只读策略均符合预期。
- 单元/契约测试覆盖根项目组递归项目发现、项目限定 Module 查询、PDF/附件 Base64 解码、隔离路径约束、原子落盘、SHA-256、同内容复用和异内容拒绝覆盖。
- 目标 Polarion 强制只读最终在线闭环：认证成功，发现 56 个可读项目；验证项目 返回 10 个 LiveDoc，条件查询命中 4 个；完整 SWR PDF 导出 12,514,980 字节；`REDACTED-ITEM` 既有附件下载 402,540 字节。两个本地产物均返回 SHA-256；PDF 是服务器即时生成物，不要求跨运行哈希恒定。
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
- 真实 Polarion 强制只读进程验证 15 类写工具均在网络写入前拒绝。最终隔离项 `REDACTED-ITEM`、`REDACTED-ITEM` 完成评论、关系、附件、Simulink 链接和声明式同步后删除；再次独立读取均为 `unresolvable=true`、`live_object=false`。
- 负责人、审批和批量工作流执行仍为 partial：临时项没有允许负责人或审批样本，流程被负责人/解决结果必填规则拒绝；未修改任何既有工作项。

## v1.2.0 声明式追踪同步闭环

- TypeScript 严格编译通过；44/44 单元与契约测试通过；27 个 MCP 工具的名称、Schema、annotations 和“当……时使用”触发场景通过 smoke 验证。
- 同步算法覆盖：只删除显式 URL 前缀与角色范围内记录；非托管角色冲突不覆盖；摘要对输入顺序稳定，并随当前远端状态变化。
- MATLAB R2025b MCP 实际调用 Code Analyzer、Requirements Toolbox 和 Simulink Test；隔离需求 `SPE-TEMP-1` 建立 1 条模型 `Implement` 与 1 条测试 `Verify`，导出 2 条导航清单。
- Simulink Agentic Toolkit 实际执行 `model_overview` 与 `model_read`，均读取隔离 `trace_model.slx`；测试退出后整个系统临时目录删除。
- 真实 Polarion 强制只读进程验证 15 类写工具均在网络写入前拒绝，包含 `polarion_sync_simulink_trace`。
- 最终代码复测使用真实隔离项 `REDACTED-ITEM`、`REDACTED-ITEM`，完成声明式新增、清空和独立回读；测试删除两项后，再次独立读取均为 `unresolvable=true`、`live_object=false`。
- 负责人、审批和批量工作流执行仍为 partial：目标项目临时项没有允许负责人或审批样本，流程被负责人/解决结果必填规则拒绝；既有 PRO 内容未修改。

## v1.1.0 ReqIF—模型—测试追踪闭环

- MATLAB R2025b、Requirements Toolbox、Simulink Test、MATLAB MCP 与 Simulink Agentic Toolkit 全部实际调用。
- 隔离数据链：1 条编辑需求 → Polarion 模板 ReqIF → 1 条引用需求 → 隔离模型块 `Implement` → 隔离 Test Manager 用例 `Verify` → 追踪审计 → 追踪矩阵。
- 回读结果：`REQIF_IMPORTED=1`、`IMPLEMENT_LINK=1`、`VERIFY_LINK=1`、`AUDIT_IMPL=1`、`AUDIT_VERIFY=1`、`MATRIX_OPENED=1`、`CLEANED=1`。
- `polarion_batch_simulink_trace` 的映射规范化和摘要稳定性加入单元测试；40/40 通过，26 工具 smoke 通过。
- 真实只读进程对 14 类写工具执行网络前拒绝验证；新增批量追踪工具未向正式对象发送写请求。
- 真实隔离项 `REDACTED-ITEM`、`REDACTED-ITEM` 完成摘要预检、批量新增/解除和回读，随后删除；独立复核均为 `unresolvable=true`、`live_object=false`。

## v1.0.0 全量能力闭环

- 严格编译、39 项单元/契约测试、25 工具 MCP smoke、SVG 校验、安全扫描和生产依赖审计纳入发布 Gate。
- 真实只读测试：SOAP 认证成功；读取当前用户、项目用户、允许负责人、`REDACTED-ITEM` 的 4 条历史、1 条项目基线；13 类写操作全部在只读策略处、网络调用前拒绝。
- 真实隔离写测试：仅创建脚本自有项目级临时项 `REDACTED-ITEM`～`REDACTED-ITEM`。附件创建/更新/删除、Polarion 侧 Simulink 超链接新增/解除、评论、工作项关系及历史回读完成。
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
- v0.4.0 使用 `REDACTED-ITEM` 只读复核：工作项 ID 和查询结果一致，返回 2 个附件元数据、3 个自定义字段、2 个可执行动作和 0 个不可执行动作。
- 项目索引对 `HAS_VALUE:comments` 和 `HAS_VALUE:approvals` 均返回 0；因此评论、审批的非空现场解析状态为 partial，不能据此声称现场非空验证完成。
- v0.4.0 未调用流程动作、附件下载或任何变更接口。

## 真实 Polarion 隔离写入验证

- `polarion_list_link_roles` 已在真实目标项目完成端到端验证。
- 测试仅新建两条带 `MCP SELF-TEST` 标识的项目级临时 task：`REDACTED-ITEM` 和 `REDACTED-ITEM`，未把任何既有需求或既有工作项作为测试数据。
- 已依次完成创建、标题更新、使用 `relates_to` 建立关系、专用反向关联回读、解除关系、确认关系消失以及删除两条临时项。
- 测试脚本完成删除后重新连接并逐项确认不存在；另以独立只读查询检索 `title:"MCP SELF-TEST"`，返回总数 0、结果数 0。
- `polarion_add_work_item_link` 和 `polarion_remove_work_item_link` 的真实隔离写入闭环状态为完成。
- v0.5.0 仅新建临时项 `REDACTED-ITEM` 和 `REDACTED-ITEM`；在 `REDACTED-ITEM` 上新增临时评论，完成设为已解决和重新打开的双向回读验证。
- 两条临时项均已删除；独立读取结果为 `unresolvable=true`、`live_object=false`，评论随所属临时项一并清理。
- `polarion_add_work_item_comment` 和 `polarion_set_comment_resolved` 的真实隔离写入闭环状态为完成。
- v0.6.0 仅在新建临时项 `REDACTED-ITEM` 上执行流程 `action_id=3`，工作项状态回读为目标状态 `reviewed`，闭环状态为完成。
- 本次成功闭环的 `REDACTED-ITEM`、`REDACTED-ITEM` 已删除；独立读取确认 `unresolvable=true`、`live_object=false`。
- 前两轮隔离尝试中，Polarion 分别因负责人和解决结果为空拒绝 `Start Progress`/`Reject`；清理分支删除 `REDACTED-ITEM`～`REDACTED-ITEM`，独立读取同样确认四项均无存活对象。该现场结果证明“动作被列为可用”仍可能受业务必填字段约束。

## 当前验证边界

- 正式 LiveDoc 内创建、非空评论/审批样本、浏览器主动标签页选择仍保持原有条件或 partial 状态。
