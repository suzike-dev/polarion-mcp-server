# 原生需求集增量更新与模型接口清单

本轮实现并在本机 **MATLAB R2023b / Requirements Toolbox** 真实运行验证。目标是已有原生 `.slreqx` 的增量维护及隔离模型接口读取；没有修改业务需求集、正式模型、全局 MATLAB 路径或 MATLAB 安装配置。

## 需求集增量接口

```matlab
preview = polarionSyncSimulinkRequirementsPackage( ...
    "D:\Isolated\requirements-package.json", ...
    "D:\Isolated\requirements.slreqx");

result = polarionSyncSimulinkRequirementsPackage( ...
    "D:\Isolated\requirements-package.json", ...
    "D:\Isolated\requirements.slreqx", ...
    Execute=true, ExpectedDigest=preview.expected_digest);
```

输入文件必须是绝对路径，目标父目录必须已经存在。输入为现有 `buildSimulinkRequirementsPackage` 产生的 1.0 需求包，必须包含完整 `audit.total_work_items` 且与 requirements 数量一致；拒绝重复 ID、缺失父项、源层级环及超过 20000 条的包。

预览不创建需求集；返回 status、expected_digest、逐项 changes 与 conflicts。摘要绑定包文件 SHA-256、可选旧包 SHA-256、目标文件 SHA-256、当前原生需求与链接状态、来源 project/document 和完整计划。执行前再次检查漂移；有未保存人工编辑时拒绝，不丢弃人工内容。无变化执行复用当前文件，原生文件字节不变。

来源项目、文档和原 ID 保存在原生自定义属性中，使用 `PolarionSyncSource` 与 `PolarionSyncId` 稳定映射，不依赖人工可改的显示 Id 或层级编号。已有条目通过原 SID 查找并就地更新；源删除不调用 remove，而将 `PolarionSyncState` 标为 `removed_from_source`。

受管字段是 Summary、Description、Type、来源 Metadata/State 和父级；上次源版本保存在 `PolarionSyncBase`，其 SHA-256 保存在 `PolarionSyncBaseHash`。每个字段采用 base / current / incoming 三方比较：仅源变化更新、仅人工变化保留、双边同字段不同值列为 conflict 并整批不写。不对富文本做未经证实的语义合并。人工 Id、Rationale、Keywords、Comments、自定义索引和非保留自定义属性，以及已有入/出链接均保留并回核。

父级变化使用原生 `promote` / `move`，不删除再创建条目；先暂时提升真正需要移动的节点，再按目标父级顺序移动，支持合法父子反转。条目 SID 和链接目标保持不变。合并后若出现层级环，执行失败并恢复原文件。

对旧 `polarionImportSimulinkRequirementsPackage` 产生、尚未存储 sync base 的需求集，必须明确提供旧源包：

```matlab
preview = polarionSyncSimulinkRequirementsPackage(newPackage, reqSet, ...
    BasePackageFile=oldPackage);
result = polarionSyncSimulinkRequirementsPackage(newPackage, reqSet, ...
    BasePackageFile=oldPackage, Execute=true, ...
    ExpectedDigest=preview.expected_digest);
```

接管时同时核对旧包 project/document、唯一原 ID，以及原 importer 写入 Rationale 的来源前缀。不会仅按相同 ID 猜测来源或把当前文本当作旧源基线。

## R2023b 富文本显示适配与旧数据迁移

`polarionPrepareRequirementsDescription` 是两个原生导入入口共用的显示适配层。R2023b 对 `before\n<br/>after` 这样的“首行纯文本、后续行含 HTML”片段会发出 `Slvnv:slreq:IncompatibleCharForRichEditor`，并将其按纯文本处理；这与源内容中含表格、列表等合法 HTML 并不矛盾。现场完整包的 7 条警告均属于这种情况，源 HTML 没有未转义的比较符，因此不修改源包或 TS 导出内容。

适配层保留已有标签和实体，在必要时增加明确的 `<div>` 根元素，并将文本中的字面 `<` 编码为 `&lt;`。它不负责 HTML 安全净化，也不替换比较符的工程含义；输入仍应来自既有净化后的 `description_html`。`getDescriptionAsText` 原生回读测试确认 `<`、`<=`、`&lt;` 和 `&amp;` 显示为预期字符，表格、列表和图片标签保持原样。纯文本及空字符串在不需要适配时保持不变，转换具有幂等性。

增量合并的 `PolarionSyncBase.Description` 始终保存原始源 HTML，`PolarionSyncBaseHash` 和包文件摘要仍绑定原始来源。预览中的 desired Description 是渲染后的形式，计划记录 `description_rendering=explicit_rich_text_fragment_v1`。比较时同时识别旧的原始形式与新的渲染形式：已有 native Description 等于旧源原文时可迁移显示形式，保留原 SID；已有人工修改则继续执行三方比较，不归一化或覆盖人工正文。只有需要变化的 Description 才重新赋值，避免其他需求更新时重写被保留的人工内容。

旧 importer 的接管仍需要显式 `BasePackageFile`，同时兼容旧 importer 保存的原始形式及新 importer 的渲染形式。历史预览会因显示策略和 desired 内容变化而失效，需要重新预览。原始 `.slreqx` 不自动替换；可先在隔离副本上迁移、回读并核对人工编辑。

## 备份、恢复与回读

执行前在 `<target>.slreqx.polarion-sync/<digest>/` 保存 prepared.json 和原 `.slreqx` 字节备份。Java FileChannel 原生文件锁在同一目标上串行化本工具，进程结束会释放锁。工具记录 desired-state.json，使用原生 save；成功记录 outcome.json。中断遗留 pending.json 时，新预览被阻止，必须先 inspect 或 restore_backup。

```matlab
inspection = polarionSyncSimulinkRequirementsPackage(packageFile, reqSetFile, ...
    RecoveryAction="inspect", ExpectedDigest=originalDigest);
restoration = polarionSyncSimulinkRequirementsPackage(packageFile, reqSetFile, ...
    RecoveryAction="restore_backup", ExpectedDigest=originalDigest);
```

inspect 返回 original_content_present、desired_content_present、initial_file_present 或 diverged。restore_backup 会先验证 prepared 摘要、备份摘要及当前状态，仅恢复该次运行的原始文件；检测到后续人工变更时拒绝覆盖。首次创建且没有原文件时，只删除与本次记录匹配的新建文件。工具捕获的执行异常会尽可能恢复已知原始字节并记录结果；损坏文件、外部并发修改等无法确认的状态需要保留备份人工核对。

工具自行加载的需求集在保存后关闭并重新 native load 回读，返回 `readback_mode=native_reload`。调用前已打开的干净需求集保持其现有对象，返回 `live_objects_and_saved_file_hash`；测试另行关闭重载验证持久化 SID、层级和链接。无变复用返回 `unchanged_native_state_and_file_hash`。不能将后两种模式称为独立磁盘重载验证。

原生 `.slreqx` save 不是由此 helper 实现的文件原子 CAS；本工具锁不约束外部编辑器。失败恢复针对需求集本身，不重写模型 `.slmx`；正常更新通过保留 SID 避免改变原链接目标。`TestFailureAfterMutation` 仅供隔离测试故障注入，禁止映射为 MCP 工具参数。

## 模型接口清单

```matlab
manifest = polarionExportInterfaceManifest( ...
    "D:\Isolated\controller.slx", ...
    "D:\Isolated\interfaces.json", ...
    IsolatedRoot="D:\Isolated", ...
    DataDictionaryFile="D:\Isolated\calibrations.sldd", ...
    ParameterNames=["TargetTemperature"; "MaximumSpeed"]);
```

IsolatedRoot 必须明确指定并已经存在。模型、字典和可选输出均必须位于其真实路径范围；已有文件按 Java NIO `toRealPath` 解析，目录别名不能用来越界。工具仅加载/读取显式模型，不调用 save_system、不编译、不计算端口类型继承结果、不执行表达式求值、不改全局 MATLAB path。模型加载自身仍遵守 MATLAB 的加载回调语义，因此应使用调用方提供的隔离副本；加载后出现 Dirty 或源文件字节变化会拒绝声称只读成功。

`ports` 只包含根级 Inport / Outport，保留 name、direction(input/output)、port、block_path、sid、data_type、dimensions、unit、minimum、maximum、default_value、sample_time。字符串是声明值，诸如继承类型、符号范围和未指定单位保持原样，不推断为已解析值。

`parameters` 只包含显式 ParameterNames 在显式 DataDictionaryFile 的 Design Data 中对应的 `Simulink.Parameter`；不扫描全字典，也不自动跨引用字典取值。参数字段为 name、class、data_type、unit、minimum、maximum、value_matlab、dimensions、storage_class、dictionary。仅支持 numeric/logical Value，按 MATLAB 文本表达保留 NaN/Inf 等值，不强行转换为 JSON null。字典或模型有未保存改动时拒绝读取结论，避免把内存状态与文件摘要混为一谈。

清单包含 model_sha256、dictionary_sha256、matlab_release、compiled=false、expressions_evaluated=false、source_files_unchanged=true。文件字节不变是实际前后比较结果；这不是编译接口、运行结果或 IEEE 精度验证。

## 2026-11-03 本地验证记录

实际 MCP 会话报告 `version('-release')=2023b`、`matlabroot=C:\Program Files\MATLAB\R2023b`，`license('test','Simulink_Requirements')=1`。

执行命令：

```matlab
nativeResults = runtests( ...
    'E:/Agentic_Engineering/Codex/Polarion MCP/matlab/tests/testPolarionIncrementalSync.m');
disp(table(nativeResults));
```

三个本轮 MATLAB 文件分别执行 `checkcode(file,'-id')`：**0 findings**。原生功能测试：**10 passed / 10 total / 0 failed / 0 incomplete**。

| 原生测试 | 结果 |
|---|---|
| 首次预览不建文件、导入、源更新保持 SID、无变化文件字节不变 | PASS |
| 人工 Rationale / Keywords / Comments / 自定义属性保留，同字段冲突不写 | PASS |
| 源删除保留、父级移动、模型 Implement 链接及关闭重载后的 SID/链接保留 | PASS |
| 父子层级反转、人工父级变更保留 | PASS |
| 旧预览拒绝、注入失败恢复原字节、成功后显式备份恢复 | PASS |
| 旧 importer 需求集必须给旧包才接管，保留原对象 SID 与人工 Rationale | PASS |
| 根级端口 / 指定字典参数导出、嵌套端口排除、SLX/SLDD 字节不变 | PASS |
| 未保存人工编辑与不完整需求包拒绝 | PASS |
| 持久化 base 被改拒绝、恢复不覆盖后续人工编辑 | PASS |
| pending journal 阻止新预览、显式检查和恢复 | PASS |

测试使用 tempname 创建的隔离 `.slreqx`、`.slx`、`.sldd`、`.slmx` 和 JSON，测试结束关闭本轮加载的需求集/模型，删除本轮临时目录，恢复测试临时添加的 MATLAB 搜索路径。未运行车辆控制仿真、MIL/SIL/HIL；没有验证 R2025b 或正式业务工件。本记录保留了执行环境、命令、逐项判据和结果，原临时测试工件按约定清理。

原生 API 依据：[Requirement.move](https://www.mathworks.com/help/slrequirements/ref/slreq.requirement.move.html)、[Requirement.parent](https://www.mathworks.com/help/slrequirements/ref/slreq.requirement.parent.html)、[ReqSet.save](https://www.mathworks.com/help/slrequirements/ref/slreq.reqset.save.html)。实现以当前 R2023b 的本地 help 和上述实际运行结果为验证依据。

## 2026-11-03 显示警告修复验收

同一现场完整包逐条设置原生 Description，准确复现 **7 条** `Slvnv:slreq:IncompatibleCharForRichEditor`。最小触发为 `before\n<br/>after`：修复前 `getDescriptionAsText` 仍返回字面 `<br/>`；显示适配后返回正常文本换行，不再将标签作为正文。比较符 `<`、`<=` 及 `&lt;`、`&amp;` 的原生文本语义均通过测试。[MathWorks getDescriptionAsText](https://www.mathworks.com/help/slrequirements/ref/slreq.requirement.getdescriptionastext.html) 定义了这里使用的原生纯文本回读接口。

更新后的 `matlab/tests/testPolarionIncrementalSync.m` 在 R2023b 实际运行：**14 passed / 14 total / 0 failed / 0 incomplete**。新增用例覆盖富文本分类的真实复现、比较符语义、原始 base 保留、无变复用、旧 raw base 迁移保 SID、人工正文保留/双边冲突，以及旧 importer 接管。显示适配函数、两个导入入口与测试文件 `checkcode(...,'-id')` 均 **0 findings**。

现场约 54 MB 的完整源包保持只读；在 `enhancement-dev/completion-validation/native-display-warning-d215f97e-3423-4c88-8c64-c9f12d17625a` 下完成两条原生验证路径：

| 检查 | 新建 Display_Fixed_Full.slreqx | 原始需求集的隔离副本迁移 |
|---|---|---|
| 目标显示警告 | 0，验收时提升为 error，未关闭警告 | 0，采用相同严格配置 |
| 原生数量 / 唯一 ID | 457 / 457 | 457 / 457 |
| 层级 | 456 条父子边、1 根；0 差异 | 原 SID 与父级完整保留 |
| 正文及类型 | 与显示适配结果逐条一致 | 与显示适配结果逐条一致 |
| 原始源 Description 基线 | 457 条原文一致 | 457 条原文一致 |
| 图片 / 有效空正文 | 155 个内嵌图片引用 / 187 条有效空正文 | 相同 |
| 同包再次执行 | 全部 unchanged、文件字节/SID/层级不变 | 相同 |

确定性适配共规范化 53 条 text-first 或实体片段的显示形式，包含原先报警的 7 条；每条转换的原文及渲染 SHA-256 均进入验收记录。原始包和上轮原始 `.slreqx` 摘要均未变化。首次保存与迁移的 helper 回读为 `native_reload`；同包复用为 `unchanged_native_state_and_file_hash`，并另有独立磁盘加载审计。

证据保存在 `work/matlab-display-warning-validation.json`。长验证调用达到 MCP 的 600 秒等待上限后，MATLAB 继续执行并完成报告；后续实时调用再次确认环境及结果。MATLAB 路径和警告状态已恢复，验收需求集均关闭。保留修复后的完整原生需求集、迁移副本和 `Comparison_Syntax_Validation.slreqx` 供审阅，临时脚本删除。

原生编辑器已打开并通过 `slreq.show` 选中比较符样例，原生纯文本回读确认 `Temperature < 20`、`Current <= 5`、`Pressure < 10 & ready`。当前 CUA 能读取需求编辑器树，但返回 `coordinate input geometry is unavailable`，截图显示的是前台桌面而非所选原生窗口，因此 **像素级显示未验证**，没有把编辑器已打开表述为界面显示通过。未扩大到历史包、正式模型、仿真或车辆验证。

## 完整真实来源包的隔离原生验收

2026-11-03 额外使用本轮只读导出的完整 457 条需求包，直接通过 sync helper 创建隔离 `.slreqx`，首次 readback_mode=native_reload。再以独立 `slreq.load` 核对 457 个唯一来源 ID、456 条父子关系、1 个根，Summary/Description/Type/父级均 0 差异。155 个内嵌图片引用全部保存；187 条有效空正文保留，其中 31 条是原始空字符串。

同包再次 preview 得到 457 unchanged、0 conflicts；execute 返回 executed=false、reused=true、verified=true、unchanged_native_state_and_file_hash。另一次独立磁盘重载证明 SID/父级状态和文件字节不变。原生文件 78,560,011 字节，SHA-256 `4d62e305bc54a40d74b881f420dd26f7b59378f2d7b0f39272d71ca037c13ba1`；本地证据 `work/native-full-package-validation.json`。

本段保留的是修复前验收记录，当时观察到 7 条与 `<` 相关的 MATLAB 显示警告，尚未定位原因。本轮逐字段复现已修正归因：这 7 条均是首行普通文字、换行后含合法 HTML 的片段，被 R2023b 误判为纯文本，并非源正文存在未转义比较符。原始需求包未改写；显示适配、旧副本迁移和目标警告归零的证据见上方“显示警告修复验收”。本历史工件的描述逐字及图片数据曾通过验证，未做像素级显示验收。该需求集不含新增正式模型链接；原生链接保留由上述独立测试覆盖。验收结束已关闭本轮需求集、恢复 MATLAB 搜索路径并删除临时脚本；有用的隔离原生需求集保留供审阅。
