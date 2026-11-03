# Polarion 与 Simulink 追踪

本项目提供六层能力：

1. `polarion_export_simulink_requirements_package` 与 `matlab/polarionImportSimulinkRequirementsPackage.m` 保留 LiveDoc 层级、富文本和图片，创建新的隔离 `.slreqx` 并验证 ID 覆盖。
2. `matlab/polarionLinkSimulink.m` 在 Simulink 侧建立指向 Polarion 工作项的直接链接，并把追踪数据外置保存到 `.slmx`，不改写正式 `.slx`。
3. `polarion_manage_simulink_trace` 在 Polarion 工作项侧增加或移除 Simulink/测试对象的可导航 URL，并执行独立回读。
4. `polarion_batch_simulink_trace` 对最多 100 条映射做完整预检、摘要绑定确认和批量回读。
5. `polarionImportReqIF`、`polarionLinkRequirementArtifacts`、`polarionAuditTraceability` 和 `polarionGenerateTraceabilityMatrix` 提供语义化需求—模型—测试闭环。
6. `polarionExportTraceManifest` 从真实 Requirements Toolbox 链接源导出期望清单，`polarion_sync_simulink_trace` 对远端当前状态做声明式增量同步。

## LiveDoc 直接导入

```matlab
result = polarionImportSimulinkRequirementsPackage( ...
    "Software-Requirements-simulink-requirements-package.json", ...
    "验证项目_SWR.slreqx");
```

导入器拒绝覆盖已有需求集，并对条目数量、唯一 ID 和全量覆盖做回读验证。模块级图片不属于 Tracker 工作项附件；若 SOAP 未返回图片字节，导出工具会生成恢复计划，按文件汇总引用次数、工作项和原始 token，并可附带原生 PDF 作为只读恢复来源。需求包默认失败关闭，只有提供经字节数与 SHA-256 复核的隔离恢复清单后才标记为已解析；显式设置 `require_complete_images=false` 得到的只能视为部分包。

推荐追踪闭环：需求工作项 → 模型元素（Implement）→ 测试（Verify）→ 证据附件。正式批量关联前，先生成映射清单并由人工审核。对于需要 Requirements Toolbox 覆盖率、实现状态和验证状态分析的项目，优先把 Polarion ReqIF/ReqIFZ 导入为“可从外部源更新”的引用需求；直接 URL 链接主要解决点击导航，不等价于完整的 Requirements Toolbox 语义追踪。

## ReqIF 与语义链接

```matlab
importResult = polarionImportReqIF("SWR.reqifz", "验证项目_SWR.slreqx");
linkResult = polarionLinkRequirementArtifacts( ...
    importResult.reqSetFile, "REDACTED-ITEM", ...
    "TMS_SenCorr/SC_EmbTCal", testCaseObject);
audit = polarionAuditTraceability(importResult.reqSetFile);
polarionGenerateTraceabilityMatrix(importResult.reqSetFile, ...
    ["TMS_SenCorr.slx"; "TMS_SenCorr_Tests.mldatx"]);
manifest = polarionExportTraceManifest(importResult.reqSetFile, ...
    "验证项目_trace_manifest.json", ProjectId="MY_PROJECT");
```

导入默认 `AsReference=true`，Polarion 继续作为需求权威源。模型链接使用 `Implement`，Simulink Test 使用 `Verify`，因此能进入 Requirements Toolbox 的实现与验证状态统计。

## 声明式同步

先把 `manifest.scope_work_item_ids`、`manifest.desired_entries`、`manifest.managed_url_prefixes` 和 `manifest.managed_roles` 交给 `polarion_sync_simulink_trace`，并保持 `execute=false`。预检会返回精确差异和 `confirmation_required`。人工确认范围、删除项和冲突后，再以同一清单、返回的 `digest` 和确认值执行。

同步不会扫描或修改范围外工作项，也不会删除 URL 前缀或角色不匹配的超链接。同一 URL 若已使用非托管角色，会作为冲突返回。摘要绑定预检时的远端状态，因此预检后有人修改链接时，执行会停止并要求重新预检。

## 使用边界

- 模型侧默认写入外部 `.slmx`；正式模型未获授权时只在隔离副本验证。
- Polarion 侧写入必须通过项目白名单和精确确认字符串。
- 已验证兼容版本为 MATLAB R2023b 与 R2025b；自动选择时优先 R2023b。其他版本属于未验证范围。
- 本地最后一条链接删除后，导出空清单时必须显式传入 `ManagedUrlPrefixes`，确保远端清理仍处于稳定管理边界内。
- `Verify` 只接受测试工件来源，`Implement` 只接受模型来源；来源语义不正确时导出器会拒绝生成清单。
- `slreq.getExternalURL` 在当前 R2025b 环境返回本机 MATLAB HTTP 导航服务 URL；导出器把完整 `协议 + 主机 + 端口 + /matlab/` 作为建议托管前缀，避免仅使用 `http:` 造成范围过宽。跨机器长期可用时，应采用团队统一导航服务、模型仓库链接或官方 Polarion Connector for Simulink。
- 当前目标 Polarion SOAP 服务可维护 Hyperlink；REST 不可用时仍可完成该链路。
