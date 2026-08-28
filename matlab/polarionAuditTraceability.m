function report = polarionAuditTraceability(reqSetFile)
%POLARIONAUDITTRACEABILITY 汇总每条需求的实现与验证追踪完整性。

arguments
    reqSetFile (1,1) string
end

reqSet = slreq.load(reqSetFile);
references = find(reqSet, 'Type', 'Reference');
requirements = find(reqSet, 'Type', 'Requirement');
items = [num2cell(references(:)); num2cell(requirements(:))];
rows = struct('id', {}, 'summary', {}, 'implementLinks', {}, 'modelImplementLinks', {}, 'invalidImplementSources', {}, 'verifyLinks', {}, 'testVerifyLinks', {}, 'invalidVerifySources', {}, 'otherLinks', {}, 'implemented', {}, 'verifiedByTest', {});
for index = 1:numel(items)
    requirement = items{index};
    links = inLinks(requirement);
    types = string({links.Type});
    row.id = requirement.Id;
    row.summary = requirement.Summary;
    row.implementLinks = sum(types == "Implement");
    implementLinks = links(types == "Implement");
    implementKinds = strings(size(implementLinks));
    for implementIndex = 1:numel(implementLinks)
        implementKinds(implementIndex) = polarionTraceSourceKind(source(implementLinks(implementIndex)));
    end
    row.modelImplementLinks = sum(implementKinds == "model");
    row.invalidImplementSources = sum(implementKinds ~= "model");
    row.verifyLinks = sum(types == "Verify");
    verifyLinks = links(types == "Verify");
    verifyKinds = strings(size(verifyLinks));
    for verifyIndex = 1:numel(verifyLinks)
        verifyKinds(verifyIndex) = polarionTraceSourceKind(source(verifyLinks(verifyIndex)));
    end
    row.testVerifyLinks = sum(verifyKinds == "test");
    row.invalidVerifySources = sum(verifyKinds ~= "test");
    row.otherLinks = numel(types) - row.implementLinks - row.verifyLinks;
    row.implemented = row.modelImplementLinks > 0;
    row.verifiedByTest = row.testVerifyLinks > 0;
    rows(end + 1) = row; %#ok<AGROW>
end
report = struct( ...
    'reqSetFile', reqSet.Filename, ...
    'requirementCount', numel(rows), ...
    'implementedCount', sum([rows.implemented]), ...
    'invalidImplementSourceCount', sum([rows.invalidImplementSources]), ...
    'verifiedByTestCount', sum([rows.verifiedByTest]), ...
    'invalidVerifySourceCount', sum([rows.invalidVerifySources]), ...
    'missingImplementationIds', {string({rows(~[rows.implemented]).id})}, ...
    'missingVerificationIds', {string({rows(~[rows.verifiedByTest]).id})}, ...
    'rows', rows);
end
