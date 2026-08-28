# Polarion 与 Simulink 追踪

本项目提供两层能力：

1. `matlab/polarionLinkSimulink.m` 在 Simulink 侧建立指向 Polarion 工作项的直接链接，并把追踪数据外置保存到 `.slmx`，不改写正式 `.slx`。
2. `polarion_manage_simulink_trace` 在 Polarion 工作项侧增加或移除 Simulink/测试对象的可导航 URL，并执行独立回读。
3. `polarion_batch_simulink_trace` 对最多 100 条映射做完整预检、摘要绑定确认和批量回读。
4. `polarionImportReqIF`、`polarionLinkRequirementArtifacts`、`polarionAuditTraceability` 和 `polarionGenerateTraceabilityMatrix` 提供语义化需求—模型—测试闭环。

推荐追踪闭环：需求工作项 → 模型元素（Implement）→ 测试（Verify）→ 证据附件。正式批量关联前，先生成映射清单并由人工审核。对于需要 Requirements Toolbox 覆盖率、实现状态和验证状态分析的项目，优先把 Polarion ReqIF/ReqIFZ 导入为“可从外部源更新”的引用需求；直接 URL 链接主要解决点击导航，不等价于完整的 Requirements Toolbox 语义追踪。

## ReqIF 与语义链接

```matlab
importResult = polarionImportReqIF("SWR.reqifz", "BE14_SWR.slreqx");
linkResult = polarionLinkRequirementArtifacts( ...
    importResult.reqSetFile, "SPE-123", ...
    "TMS_SenCorr/SC_EmbTCal", testCaseObject);
audit = polarionAuditTraceability(importResult.reqSetFile);
polarionGenerateTraceabilityMatrix(importResult.reqSetFile, ...
    ["TMS_SenCorr.slx"; "TMS_SenCorr_Tests.mldatx"]);
```

导入默认 `AsReference=true`，Polarion 继续作为需求权威源。模型链接使用 `Implement`，Simulink Test 使用 `Verify`，因此能进入 Requirements Toolbox 的实现与验证状态统计。

## 使用边界

- 模型侧默认写入外部 `.slmx`；正式模型未获授权时只在隔离副本验证。
- Polarion 侧写入必须通过项目白名单和精确确认字符串。
- 反向链接 URL 可能依赖 MATLAB 本机 HTTP 服务和端口；跨机器长期可用时，应采用团队统一的模型仓库链接或官方 Polarion Connector for Simulink。
- 当前目标 Polarion SOAP 服务可维护 Hyperlink；REST 不可用时仍可完成该链路。
