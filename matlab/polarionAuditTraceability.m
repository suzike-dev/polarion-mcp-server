function report = polarionAuditTraceability(reqSetFile)
%POLARIONAUDITTRACEABILITY 汇总每条需求的实现与验证追踪完整性。

arguments
    reqSetFile (1,1) string
end

reqSet = slreq.load(reqSetFile);
references = find(reqSet, 'Type', 'Reference');
requirements = find(reqSet, 'Type', 'Requirement');
items = [num2cell(references(:)); num2cell(requirements(:))];
rows = struct('id', {}, 'summary', {}, 'implementLinks', {}, 'verifyLinks', {}, 'otherLinks', {}, 'implemented', {}, 'verifiedByTest', {});
for index = 1:numel(items)
    requirement = items{index};
    links = inLinks(requirement);
    types = string({links.Type});
    row.id = requirement.Id;
    row.summary = requirement.Summary;
    row.implementLinks = sum(types == "Implement");
    row.verifyLinks = sum(types == "Verify");
    row.otherLinks = numel(types) - row.implementLinks - row.verifyLinks;
    row.implemented = row.implementLinks > 0;
    row.verifiedByTest = row.verifyLinks > 0;
    rows(end + 1) = row; %#ok<AGROW>
end
report = struct( ...
    'reqSetFile', reqSet.Filename, ...
    'requirementCount', numel(rows), ...
    'implementedCount', sum([rows.implemented]), ...
    'verifiedByTestCount', sum([rows.verifiedByTest]), ...
    'missingImplementationIds', {string({rows(~[rows.implemented]).id})}, ...
    'missingVerificationIds', {string({rows(~[rows.verifiedByTest]).id})}, ...
    'rows', rows);
end
