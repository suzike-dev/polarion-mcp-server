# 本地增强工具与验证边界

开发基线是 Release **V1.9.1 / f7953d8**，上游当时的包版本为 1.9.0。当前版本 **1.10.0**。本页保留首三批工具的详细参数；第四批完整入口、69 个工具及现场边界见 [COMPLETION.md](COMPLETION.md)。

## 部署与实例诊断

`polarion_diagnose` 默认不访问网络。返回包版本、基线提交及标签、源码是否含本地改动、编译 JS 摘要、构建时间、进程启动时间及构建工具清单。运行进程在启动时固定构建标识；磁盘重新构建后需要重启才能加载新代码。

`include_remote=true` 时读取三个 SOAP 服务的 WSDL，校验真实 XML 合约并列出方法。可传 `project_id` / `polarion_url`、`document_location`、`work_item_id` 做业务读取探测。已知文档直接读取与最小字段枚举分别执行。

诊断区分认证失败、权限不足、对象不可解析、接口不支持、字段不兼容、临时传输、配置缺失和未知错误。空对象及空枚举标为 inconclusive；不因此认定项目为空。WSDL 方法清单不证明业务授权，也不能可靠确认 Polarion 产品版本，产品版本字段明确保持 unverified。

## 章节上下文

`polarion_get_document_context` 接收项目、文档位置以及可选 `work_item_id`。返回该项及大纲子项、父级链和兄弟项导航，保留原始工作项与 LiveDoc 正文。未归属到工作项的段落通过完整文档正文保留，文档级内容明确标注 whole_document。

完整内容写入 `POLARION_EXPORT_ROOT` 下以内容哈希命名的 JSON，聊天响应仅提供前 20 条导航和产物引用。缺图、源端空正文及未检查的外部引用分别记录。本工具不下载附件，因此未解析引用不能直接当作源文件丢失。后续下载和恢复仍使用已有导出与恢复清单工具。

读前后文档 updated 相同只提供 best-effort 检查，不证明 HEAD 的所有工作项构成原子快照。文档修改时拒绝输出；无时间戳时明确标为 unavailable。

## I/O 表维护与显式校验

`polarion_manage_work_item_table`：

- `edits=[]`、`structure=[]`、`execute=false`：读取表格目录和指定 `table_index` 的单元格；使用 `offset`、`limit` 分页。
- `edits=[{table,row,column,text}]`：预览逐格替换。
- `structure=[...]`：按顺序插入/删除行列；每步坐标作用于上一步的结果。单元格 edits 与 structure 分两次预览，避免混淆坐标。
- `io_validation={...}`：按显式列映射校验当前表或拟写入结果；可单独读取校验，也可随编辑使用。
- `execute=true`：必须重传相同编辑、校验规则、文档范围，以及预览的 `expected_digest`、`confirmation`。写前重新读取；内容、时间戳、文档范围或校验规则变化会使原摘要失效。校验 failed 或 inconclusive 时不写入。

索引从 0 开始，合并格只能用左上角坐标。纯文本替换会替换目标格的内部富文本；表格属性、格属性及非目标内容保留。换行转为 br，文本中的 HTML 被转义。嵌套表、隐式闭合、非法合并和重复编辑拒绝执行。

执行沿用写入总开关及项目限制。可传 document_location 或 Wiki URL；配置文档白名单时必须能解析文档范围。工具独立读取目标 LiveDoc 的最小字段清单，同时核对工作项 URI 和所属 module URI；单纯在文档中被引用或 ID 相同不能证明归属。文档不可解析、归属缺失/不一致会拒绝操作。禁止的写入范围在访问网络前被拒绝。

写后沿用 description 全文独立回读；不一致返回 verified=false。归属核验和更新时间检查均为 best-effort，不是服务器原子 CAS。ready 只表示内容和时间戳具备执行条件，写入配置仍在 execute 时检查。

真正写入前先持久化 prepared.json，包含原正文、期望正文及摘要；记录无法保存时不调用写入。成功后保存 outcome.json。异常会返回 recovery_artifact，不把超时或响应丢失直接等同于未写入。

`polarion_inspect_table_write(prepared_path)` 对记录中的工作项独立回读，返回 desired_content_present、original_content_present 或 diverged。它不自动重试、回滚或证明历史因果。只有新的预览才能生成适用于当前状态的后续写入确认。

预览或校验会在隔离目录 `table-previews/` 保存完整 JSON，返回 preview_artifact。聊天中的单元格文字/HTML、逐格差异和问题列表有长度/数量上限；完整内容以该文件为准。cells 是写前快照，result_cells_preview 和 result_tables 表示拟写入结果。

### 行列操作

| operation | 参数 | 行为 |
|---|---|---|
| insert_row | table、index、values、可选 cell_tag(td/th) | 在 index 前插入；index 等于行数时追加。values 必须覆盖每一列 |
| delete_row | table、index | 删除整行；完整预览保留被移除的富文本 |
| insert_column | table、index、values | 在 index 前插入；values 必须覆盖现有每一行，包括表头 |
| delete_column | table、index | 删除每行对应单元格；完整预览保留被移除内容 |

索引从 0 开始，表头计入行数。现有行/格属性、富文本、表格前后正文和 thead/tbody/tfoot 保留；新增格为转义后的纯文本，不复制邻格的 ID 或样式。一次最多 25 个结构操作，结果仍受 500 行、200 列、500000 字符上限约束。

本工具的结构操作限无合并格的矩形表，含 col/colgroup 的表拒绝列操作。原有合并格的单元格文字替换仍支持。含合并格的结构编辑和富文本使用新增 `polarion_edit_complex_table`，原生 Excel 往返使用 `polarion_export_table_xlsx`，章节移动使用 `polarion_move_document_part`，详见 [COMPLETION.md](COMPLETION.md)。

### I/O 检查规则

列映射显式指定，避免将“类型”误当存储数据类型。示例需按实际表格索引调整：

```json
{
  "project_id": "PROJECT",
  "work_item_id": "REQ-1",
  "execute": false,
  "io_validation": {
    "table": 0,
    "header_rows": 1,
    "columns": {
      "signal": 0,
      "data_type": 1,
      "unit": 2,
      "minimum": 3,
      "maximum": 4,
      "default_value": 5,
      "enum_values": 6,
      "direction": 7
    },
    "numeric_domain": "physical",
    "require_units": true,
    "allowed_units": ["degC", "1"]
  }
}
```

检查重复/空信号名、类型/单位/方向清单、上下限、默认值及枚举。枚举支持 `0=Off;1=On` 或换行分隔，代码可用十六进制；默认值可为代码或唯一枚举名称。不执行公式或推测占位符含义。错误保留行、列、字段和原因。

numeric_domain 默认 physical，不把 uint16 等存储类型的边界直接套用到缩放后的温度/压力。显式选择 raw 后，检查标准整数、布尔及浮点的有限范围；64 位整数和十进制比较不经 JavaScript Number 舍入。IEEE 编码精度、显式缩放/偏置及单位转换已由新增 `polarion_validate_model_interface` 承担。

自定义类型可用 allowed_types 提供项目清单；raw 模式缺乏具体类型边界时仍为 inconclusive。单位清单按明确字符串匹配，不自动换算。空数值格不参与数值比较，passed 只覆盖本次指定字段与规则；未映射的字段和模型接口不能视为已通过。没有数据、数据区含合并格/缺格时保持 inconclusive。

校验同时返回修改前后结果，允许修复已有错误。当结构操作改变列坐标时，映射解释为结果表的列，修改前校验标为 not_checked_column_mapping_targets_result，不错误复用新坐标。

## 批量导出分段执行

`polarion_export_documents_batch` 支持两个单次执行额度：`documents_per_call`（默认 50）控制本次尝试的未完成文档数，`attachments_per_call`（默认 50）控制本次新附件下载尝试数。失败的下载尝试也占额度，已校验的本地文件复用不占额度。到达边界后保存 paused 检查点；附件暂停原因是 `attachment_budget`，不算导出失败。保持原计划、`run_id` 和 `expected_digest` 即可续跑，这两个额度不参与计划摘要，可以在续跑时调整。

每个文档目录的 `.export-state` 保存来源快照摘要和逐文件完成记录。记录在附件写入成功后发布；恢复时先核对来源快照，再校验本地文件大小与 SHA-256，命中后直接复用。主 manifest 每 10 个附件及暂停、失败、完成边界落盘，异常退出时其计数可能滞后，但逐文件记录可用于恢复。正在下载的那个附件需要重新下载。PDF 和 DOCX 同样复用已验证的产物，避免重试时重复生成。此缓存用于统一文档导出及其快照、Markdown、DOCX、附件资源入口；独立 `polarion_get_attachment` 和 `polarion_export_document_pdf` 保持原行为。

来源改变返回 `source_changed`；文件被修改、记录损坏返回 `cache_integrity_failed`；已完成文件缺失返回 `cache_artifact_missing`。保留旧目录用于核对，使用新的 `run_id` 或 `output_directory` 重建。HEAD 元数据匹配和本地 SHA-256 校验不能证明读取期间服务端没有变化，也不能替代固定历史基线。已经完成的文档会先复核其记录产物的大小和 SHA-256，再跳过网络下载。失败文档已记录的附件数量和字节数仍占批量总额度，避免重试或继续下一文档时漏算。

`polarion_get_export_run` 读取本地检查点、恢复计划、当前主机跨进程活跃阶段/附件进度及后台最近事件，不访问 Polarion，也不为缺失任务创建目录。manifest 中 running 是最后记录状态；runtime.active 通过主机进程锁核对。状态查询不逐文件校验完整性，返回 artifact_integrity=not_checked_by_status_query；续跑时才执行文件校验。同一真实目录和 run_id 的并发执行被主机锁拒绝。

当前支持后台导出、取消和主机跨进程互斥；模块 HTTP 下载支持强 ETag 的 Range 分块恢复，SOAP Base64 附件继续采用整文件恢复。默认每段 50 个新附件，前台调用根据 paused 重复执行；background=true 的 worker 自动推进。一次调用返回或进程不活跃均不等于整批完成。

## 版本差异和追踪复核

`polarion_compare_document_snapshots(before_path, after_path, trace_entries=[])` 接受隔离导出目录中的完整 JSON 快照，或未指定 work_item_id 的完整章节上下文。拒绝章节片段、数量不一致、不可解析对象、重复 ID 和跨项目/跨文档比较。

比较工作项原始字段，以及合并 LiveDoc 片段后的实际正文和父级，分类 added、removed、changed、metadata_only、unchanged；outline/父级改变另标 moved。文档级段落单独保留差异，比较不把 HEAD 视为原子基线。HTML 为字段级差异，不宣称自然语言语义等价。附件仅比较元数据，未比较附件字节。

可选 trace_entries 与现有需求包接口一致：work_item_id、artifact_type(model/test/requirement_set)、artifact_uri、role，以及可选 model_element、test_id、artifact_sha256。关联模型/测试标为 requires_review；这不等于测试失效或行为已受影响。没有输入的追踪、文档之外的关系、跨项目适用性不推断为已覆盖。该步骤尚不更新正式 slreqx。

## 增量知识节点

`polarion_sync_knowledge_snapshot(snapshot_path, previous_manifest_path?)` 将完整快照生成隔离目录 `knowledge/<文档标识>/nodes/` 下的 Markdown 节点和不可覆盖的清单。重复调用时把上次 artifact.path 传作 previous_manifest_path。

未变节点复用；变化内容写入新哈希文件；源端删除保留旧文件并在清单中标为 removed_from_source。应按当前清单选择 active 节点，不把目录中历史版本都当作当前知识。单独保存完整 LiveDoc 正文节点，缺图和空正文统计留在清单。每次先验证旧清单引用文件的哈希，发现人工改动即拒绝生成，避免覆盖。中断后可用相同旧清单重试，复用已生成文件并最后发布清单。

本工具仍生成隔离版本化节点；需要同步明确指定的既有 Obsidian vault 时，使用新增 `polarion_sync_vault` 的受管子树和三方合并。内容哈希用于一致性检查，不证明来源可信或知识已完成评审。

## 验证

新增单元测试覆盖错误分类、登录页误识别、WSDL 大小限制、空对象、附件实际大小、乱序大纲、缺图、表格合并与漂移。

本地协议集成测试启动真实 MCP 子进程和隔离 HTTP SOAP 测试服务，验证章节产物、表格预览/写入/旧摘要拒绝、批量 paused/恢复/完成复用及状态查询无目录副作用。测试服务不连接业务实例。

2026-11-02 目标实例只读验证：三个服务方法清单分别为 7、16、189 项；认证、项目、LiveDoc、最小字段枚举通过。文档上下文读取 457 条，187 条被现有内容审计标为源端空正文，49 处图片引用尚未解析字节。未进行真实业务写入；表格写入及分段导出的执行闭环目前由隔离协议测试覆盖。

依赖补丁后再次只读复验：457 条上下文内容哈希一致，复用既有 JSON；一个真实工作项的 3 张表成功解析，所选表返回 10 个单元格，executed=false。

后续使用上述 457 条完整上下文作离线验证：同源比较 457 条 unchanged，首次生成 457 个知识节点，再次全部复用，清单复用。期间没有网络访问或业务写入。现场暴露的 Windows 导出根目录别名读取问题已修复，并验证嵌套 junction 越界仍被拒绝。

第一批（2026-11-02）本地检查：110 项测试、58 工具协议检查、SVG、源码和 Git 历史扫描通过。新增协议测试还覆盖版本比较、知识节点增量，以及服务端已写入但返回失败后的只读核对。生产依赖固定更新为 MCP server 2.4.0、sanitize-html 2.18.1、Zod 4.6.7，传递依赖 source-map-js 更新为 1.2.2；当日官方 registry 生产依赖审计 0 个已知漏洞，锁文件离线重装成功。开发客户端保留 2.0.0，并已通过当前协议测试。

第二批（2026-11-03）检查：125 项测试、58 工具协议检查及完整 verify 通过。既有 457 条快照中的 387 张表全部可读，364 张矩形表通过行/列插入删除往返并逐字恢复，23 张合并/不规则表按范围跳过。真实实例只读核验了工作项的文档归属，以及一个表的 10 行信号名和方向；实际写入仍仅在隔离 SOAP 测试服务验证。详见 VERIFICATION.md。

第三批（2026-11-03）检查：129 项测试、58 工具协议检查及完整 verify 通过。隔离协议测试覆盖跨进程恢复、活跃进度、同进程重复执行拒绝、PDF/DOCX 复用、传输失败后恢复、来源变化、本地文件损坏和失败文档的容量预留。真实实例只读读取 457 个工作项、121 个附件元数据；第一段下载 1 个附件，重启 MCP 后第二段复用 1 个并新增 1 个，共保存 2 个附件、682,761 字节。验证任务按预定范围停在 paused，未执行整份业务文档导出或业务写入。
