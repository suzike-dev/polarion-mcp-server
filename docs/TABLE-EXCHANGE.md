# 复杂表格、原生 XLSX 往返与模型接口对照

三个新模块都是本地纯 planner / validator，不调用业务网络写入。主 MCP 注册层负责读取当前工作项、验证项目/文档归属、检查写开关、保存写前 journal、校验时间戳及写后独立回读。

## 导出接口

```ts
import { advancedTableInputSchema, planAdvancedTableEdits } from "./advanced-tables.js";
import { tableExchangeSourceSchema, createTableWorkbook, planTableWorkbookImport } from "./table-exchange.js";
import { interfaceValidationInputSchema, validateModelInterface } from "./interface-validation.js";
```

`planAdvancedTableEdits(input)` 返回 description、source_description、source_hash、digest、changes、expected_updated、confirmation、changed。

`createTableWorkbook(source)` 返回 `{ data: Buffer, manifest, sheet_names }`；data 是可直接保存/下载的原生 `.xlsx` 文件。

`planTableWorkbookImport(source, workbookBytes)` 返回兼容现有 `planTableEdits` 的写入计划，附 source_hash、workbook_manifest、workbook_sha256、imported_cell_changes 和 rich_text_policy。只输出计划，不自动写回。

`validateModelInterface(input)` 返回 status(passed/failed/inconclusive)、逐字段 issues/comparisons、显式转换依据、源/模型摘要、IEEE 编码回读记录及判定限制。

## 合并表格与富文本编辑

advancedTableInputSchema 包含 project_id、work_item_id、description、可选 document_location/updated，以及最多 50 个顺序 operations。每个坐标作用于前一步结果，均从 0 开始：

| operation | 主要参数 | 行为 |
|---|---|---|
| insert_row | table, index, values, cell_tag(td/th) | 插入行，跨插入点的 rowspan 增加；合并覆盖位置必须给空值 |
| delete_row | table, index | 缩小穿过删除行的 rowspan；删除锚点时把原格内容和属性移到下一行 |
| insert_column | table, index, values | 插入列，跨插入点的 colspan 增加；合并覆盖位置必须给空值 |
| delete_column | table, index | 缩小受影响 colspan；宽度为 1 的目标格删除 |
| merge_cells | table, row, column, end_row, end_column | 合并完整矩形，按行/列保留全部原内容，以 br 分隔，保留左上角属性 |
| split_cell | table, row, column | 解除合并；原富文本留在左上角，其余格为空，不复制唯一 ID |
| rich_text | table, row, column, html | 仅替换目标格内部 HTML；白名单净化，拒绝脚本、事件属性和可执行 URL |

实现仅使用局部偏移补丁，非目标内容不重新序列化。支持 rowspan/colspan 完整矩形网格；跨 thead/tbody/tfoot 合并、切穿现有合并格的矩形、洞格、嵌套表、隐式闭合结构均拒绝。限制为正文 500000 字符、500 行、200 列、span≤50；含显式 col/colgroup 的列修改需要单独协调布局，当前拒绝自动修改。

富文本允许段落、强调、列表、上下标、代码、安全链接/图片和有限颜色样式。只有目标格被净化，未修改源富文本原样保留。

## XLSX 原生往返

source 为 project_id、work_item_id、table_index、description 和可选 document_location/updated。导出 Data 工作表与 veryHidden 的 `_polarion_meta`，保存来源身份、完整源正文 SHA-256、更新时间、网格范围、每个基础格的坐标/跨度/原文本/原 HTML 摘要及 base digest。

Data 保留合并区域；初始值是 OOXML inline strings，保护前导零、长整数和等号开头的文字。导入兼容 Excel 保存后的 shared strings/数值格及 `_xNNNN_` 转义。先对当前源重新生成并核对隐藏元数据；来源、版本、基础格、合并区或范围任一漂移均拒绝。不能跨表格或工作项复用。

未变格复用原 HTML 字节；改值格仅将内部 HTML 替换为转义文本，预览会明确该格式替换。删除 Data 格内容表示清空该格。不支持通过 Excel 增删行列、改合并范围或添加工作表。

解压前检查 ZIP 中央目录、条目数、路径、本地头一致性和大小：压缩包≤10 MB、最多64条、单条目≤16 MB、总展开≤40 MB。拒绝公式、外部关系、宏/嵌入对象/ActiveX、DTD/实体声明、未知包部件、未知坐标范围、覆盖格非空数据和更改的隐藏基础信息。不运行公式或宏。

## I/O 与原生模型清单对照

输入使用现有 io_validation 显式列映射，manifest 来自 `polarionExportInterfaceManifest`。名称、方向、类型、单位默认逐字符串比较；name_mappings、direction_mappings、type_mappings 可提供项目明确映射，不自动推断等价。

`signal_transforms=[{signal,scale,offset}]` 先计算 `value * scale + offset`；单位不同必须提供 `unit_conversions=[{from,to,scale,offset}]` 再做第二次变换。scale/offset 是有限十进制字符串且 scale 非零。负比例交换量程端点；符号、继承类型、非有限值及矢量默认值保持 inconclusive。使用 BigInt 十进制比较声明值，避免 double 舍入把不同十进制数判为相同。

parameters 对应清单中明确导出的 Simulink.Parameter，方向 parameter 需要相应 allowed_directions 或明确映射。require_all_manifest_entries 默认 false；为 true 时，清单有而当前表没有的条目判为不匹配。未映射字段和未提供接口不推断为已验证。

当 numeric_domain 明确为 raw、类型为 single/float32 或 double/float64 等标准别名时，对已映射的最小/最大/默认值做 IEEE 编码回读，返回 roundtrip_value、roundtrip_exact_decimal、绝对及相对误差，以精确有理数与输入十进制比较：

- 0.5 等精确值标为 exact。
- 0.1 等非精确值且没有容差时标为 inexact_requires_tolerance，整体 inconclusive。
- `float_tolerances=[{signal,absolute?,relative?}]` 明确至少一种容差，按 `abs_error <= absolute + relative * abs(input)` 判定 within_tolerance / exceeds_tolerance。
- 编码溢出标为 overflow，整体 failed，容差不能忽略溢出。
- 未请求 raw 浮点数值检查时 ieee_precision=not_requested。

编码采用 JavaScript 十进制转 binary64，再通过 float32/float64 编码回读；float32 路径对应先解析 double 再 cast 的流程。这不代替编译接口、算法运算误差、仿真或实车验证。即使映射字段 passed，compiled_interface_verified 和 physical_behavior_verified 仍为 false。

## 2026-11-03 验证记录

```powershell
npm run build
node --test dist/test/advanced-tables.test.js dist/test/table-exchange.test.js dist/test/interface-validation.test.js
```

结果：**22 tests / 22 passed / 0 failed / 0 skipped**。覆盖合并跨插入点、删除锚点、富文本、合并/拆分、行组边界拒绝、脚本拒绝、XLSX 改值/摘要/元数据/公式/外链/ZIP/范围/共享字符串/转义、精确十进制转换，以及 IEEE 0.5、0.1、容差、float32 16777216/16777217、溢出。

另以本机 **Excel COM 16.0** 完成真实产品往返：打开生成的 XLSX，在 Data!B2 将 23.5 改为 24.25，Save 后导入成功，结果为 **1 格变化**，另一格的 `<b>Temperature</b>` 原 HTML 完全保留，两个工作表及 veryHidden 元数据仍在。保存工作簿 SHA-256：`a92ba9abe4e32bc38273b21a12c1595814bc30fd8da4c8cacfbc70fbab1e1800`。Excel 实例已关闭；本次两个临时文件和空目录逐一删除。

已接入 `polarion_export_table_xlsx`、`polarion_edit_complex_table` 和 `polarion_validate_model_interface`；主工具注册层已完成来源归属、权限、写前记录及写后独立回读，并通过真实 MCP 子进程与隔离 SOAP/REST 服务验证。未执行真实业务写回。
