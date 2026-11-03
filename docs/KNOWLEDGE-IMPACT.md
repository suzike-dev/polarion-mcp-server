# Vault 增量同步与关系影响分析

这两个模块只读取隔离导出快照；没有 Polarion 业务网络写入，也不修改原生 Simulink / Requirements Toolbox 文件。

## MCP 接入

```ts
import { vaultSyncInputSchema, handleVaultSync } from "./vault-sync.js";
import { impactAnalysisInputSchema, handleImpactAnalysis } from "./impact-analysis.js";
```

已注册为 `polarion_sync_vault` 与 `polarion_analyze_requirement_impact`，并通过真实 MCP 子进程集成验证。两个导出的 schema 均为完整 Zod object；handler 均为 `async (ctx, input)`，`ctx.exportRoot` 是已配置的隔离导出目录，返回 `{ structuredContent }`。`VaultSyncContext.afterOperation` 仅供本地故障注入测试，未映射为 MCP 输入。

## 既有 vault 同步

首次预览：

```json
{
  "snapshot_path": "snapshot.json",
  "target_root": "D:\\MyVault",
  "folder": "Polarion",
  "execute": false
}
```

`target_root` 必须是用户明确指定、已经存在的绝对目录。目标是该目录中的受管理子树 `Polarion/<project-and-document-hash>/`。工具不会自动接管已有的同名人工文件；这种碰撞返回 conflict。快照必须包含完整文档；片段不能隐含删除。

预览只在导出目录保存完整 preview JSON，不创建或修改 vault 内容。`expected_digest` 绑定规范化目标、来源文件路径及字节内容、快照、旧 manifest、当前文件摘要及完整写入计划。执行时重传同一输入，将 `execute` 改为 true，并加入预览摘要：

```json
{
  "snapshot_path": "snapshot.json",
  "target_root": "D:\\MyVault",
  "folder": "Polarion",
  "execute": true,
  "expected_digest": "<64-character SHA-256 from the preview>"
}
```

每个需求使用稳定文件 `nodes/req-<ID>-<ID-hash>.md`，文档正文使用 `document.md`。文件名包含大小写敏感 ID 的摘要，以避免 Windows 大小写碰撞和保留设备名。节点保留项目、文档、ID、源版本、URI、状态、类型、父级、大纲及更新时间。正文使用现有有效正文规范化器，包含 LiveDoc 中对应工作项的补充段落；未解析图片仍明确标识。

节点包含 `polarion-source:start/end` 来源区与 `polarion-human:start/end` 人工区。来源区以持久化的上次源版本为 base，按空行分隔的 Markdown 段落做三方合并：仅源端改动应用源内容，仅本地改动保留本地内容，不相交改动合并。两边修改同段且结果不同、人工删除托管文件、来源标记损坏等情况均返回 conflict，整批不写。段落比较具有规模上限，超限双边修改也作为人工复核冲突，不猜测内容。来源区外的前缀、人工区和后缀原样保留。

`.polarion-sync/manifest.json` 记录当前源快照、所有节点状态和最近写入摘要；`base/<sha256>.txt` 保存不可变的源区版本。人工修改来源区后，下一次仍与真正的源 base 比较，人工修订不会被吸收为来源事实。源端删除的需求保留文件和正文，标记 `removed_from_source`；恢复同一 ID 时复用稳定路径。

执行前持久化 `.polarion-sync/runs/<digest>/prepared.json`，建立 pending 指针，对将替换的内容先保存 backup，然后同目录临时文件加 rename 原子替换并回读。单个文件替换是原子的，整批采用日志恢复，不宣称整批事务原子性。异常后再次预览返回 `recovery_required`；使用原输入及原摘要恢复。恢复仅接受计划中的 before 或 after 内容，外部新编辑会使恢复停止；不自动覆盖或回滚新编辑。上次完成后同摘要重复执行可复核并复用。

同一受管文档具有进程锁，确认拥有进程不存在后可以回收崩溃遗留锁。嵌套符号链接/junction、目录越界、非普通文件和硬链接文件被拒绝。根目录本身可以是用户指定的目录别名，但会解析为真实路径并绑定摘要。每次替换前复查路径与内容；外部编辑器不参与该锁，因此这不是对任意外部并发文件修改的原子 CAS，也不保护具有本机目录修改权限的恶意竞争进程。

回滚资料是每次运行的 prepared 计划及 backup。工具不自动回滚；可逐项比较计划中的 before/after 与当前文件后恢复，防止覆盖运行之后的人工编辑。历史 base、备份和日志保留，当前无自动清理策略。

## 多文档、多项目影响分析

输入 `snapshot_pairs` 支持多个完整快照。每对可提供 `before_path` 与 `after_path` 自动产生变化种子；只给 after 时用 `seeds` 显式指定复核起点。每个项目/文档只能选一个 current 版本。所有关系端点、种子、追踪及适用性使用 `{ project_id, work_item_id }`，不凭 ID 字符串合并不同项目。

```json
{
  "snapshot_pairs": [
    { "before_path": "P-before.json", "after_path": "P-after.json" },
    { "after_path": "Q-current.json" }
  ],
  "seeds": [{ "project_id": "P", "work_item_id": "REQ-1" }],
  "edges": [{
    "from": { "project_id": "P", "work_item_id": "REQ-1" },
    "to": { "project_id": "Q", "work_item_id": "REQ-5" },
    "role": "derived_from",
    "direction": "forward",
    "evidence": "Relationship export / mapping record 12"
  }],
  "project_applicability": [{
    "from": { "project_id": "P", "work_item_id": "REQ-1" },
    "to": { "project_id": "Q", "work_item_id": "REQ-5" },
    "status": "confirmed",
    "evidence": "Reviewed applicability decision 2026-11-03"
  }],
  "traversal": "outgoing",
  "max_depth": 8,
  "max_nodes": 5000,
  "max_edges": 50000
}
```

`edges` 是明确提供的关系，并保留 role、方向和证据；不从缺少项目标识的 URI 猜测跨项目目标。`traversal` 支持 outgoing / incoming / both，`roles` 可过滤。跨项目传播要求对应 qualified from/to 适用性记录明确为 confirmed；未给、requires_review、not_applicable 都不穿透，单独列出。该确认只表示输入中的项目复核决定，工具不推导适用性。

BFS 按 qualified ID 去重并防止循环，每个节点保留第一条最短路径及每条边的证据。不是所有路径枚举。max_depth、max_nodes、max_edges 约束传播；`max_total_snapshot_items` 默认 100000、最大 200000，约束输入所有 before/after 工作项总数。触达边界返回 `bounds.truncated=true` 和原因，不能解释成完整影响范围。

`trace_entries` 包含 requirement、artifact_type、artifact_uri、role，以及可选 test_id、artifact_sha256、artifact_version、artifact_path。模型要求 implements，测试要求 verifies。artifact_path 仅能读取隔离导出目录，传入时对实际文件字节独立计算 SHA-256。没有提供该路径时仅检查调用方提供的当前哈希，报告会明确 `artifact_bytes_checked=false`。

`test_evidence` 包含 requirement、test_id、artifact_uri、requirement_sha256、source_version、artifact_sha256、artifact_version、result 和 evidence 来源描述。来源指纹通过公开函数 `requirementEvidenceFingerprint(snapshot, id)` 计算，同时在影响报告各节点的 sources 中返回。它绑定原始需求字段、有效 LiveDoc 正文、文档上下文摘要、来源身份及版本。baseline 版本形如 `baseline:100`；HEAD 版本形如 `head:<complete-snapshot-sha256>`，避免不同 HEAD 被认为是同一版本。

| evidence status | 条件 |
|---|---|
| verified | 有 passed 结果，需求来源摘要、source_version、当前测试工件 SHA-256、artifact_version 全部匹配，且没有同一当前版本的冲突结果 |
| requires_review | 缺少用于匹配的信息、当前结果 failed/inconclusive/not_run、同版本结果冲突，或同一 qualified 需求有多个不同文档上下文 |
| stale | 完整证据指纹或版本不匹配，当前需求缺失/删除，或实际文件字节与声明工件摘要不符 |
| missing | 没有提供对应 requirement/test_id/artifact_uri 的结果 |

verified 只描述所提供证据的一致性，不证明测试实际执行、报告真实可信、覆盖充分或需求实际行为已被验证。传播得到的 `impact_status` 始终为 requires_review；它与测试证据状态独立。未提供追踪不等于实际没有追踪；未提供关系不等于不存在关系；HEAD 的原子一致性仍未证明。

完整结果保存到 `impact-analysis/<digest>.json`。聊天返回前 100 项节点、追踪和变化，节点路径证据文字截短；数量、边界和完整产物引用保留。

## 本地验证

```powershell
npm run build
node --test dist/test/vault-sync.test.js dist/test/impact-analysis.test.js
```

测试覆盖首次预览/导入、无变、源变、本地段落与人工区保留、同段冲突、删除/恢复、来源/本地文件/旧 manifest 摘要过期、模拟中断及真实子进程退出后的恢复、越界与 junction、旧 base 损坏、Windows 大小写与设备名，以及跨文档/跨项目传播、循环/方向/role/边界、证据四状态、哈希/版本不一致及实际工件字节校验。测试仅使用临时目录与隔离快照。
