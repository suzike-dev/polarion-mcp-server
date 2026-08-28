function result = polarionLinkRequirementArtifacts(reqSetFile, requirementId, modelSource, testItem)
%POLARIONLINKREQUIREMENTARTIFACTS 建立模型实现与测试验证语义链接。

arguments
    reqSetFile (1,1) string
    requirementId (1,1) string
    modelSource = []
    testItem = []
end

reqSet = slreq.load(reqSetFile);
requirements = find(reqSet, 'Type', 'Reference', 'ID', requirementId);
if isempty(requirements)
    requirements = find(reqSet, 'Type', 'Requirement', 'ID', requirementId);
end
if numel(requirements) ~= 1
    error('polarion:RequirementNotUnique', '需求 ID %s 必须且只能匹配一项，实际为 %d 项。', requirementId, numel(requirements));
end
requirement = requirements(1);

links = slreq.Link.empty;
if ~isempty(modelSource)
    implementationLink = slreq.createLink(modelSource, requirement);
    implementationLink.Type = 'Implement';
    links(end + 1) = implementationLink; %#ok<AGROW>
end
if ~isempty(testItem)
    verificationLink = slreq.createLink(testItem, requirement);
    verificationLink.Type = 'Verify';
    links(end + 1) = verificationLink; %#ok<AGROW>
end
if isempty(links)
    error('polarion:NoArtifacts', '至少提供一个模型元素或 Simulink Test 对象。');
end

linkFiles = strings(0,1);
for index = 1:numel(links)
    set = linkSet(links(index));
    save(set);
    linkFiles(end + 1,1) = string(set.Filename); %#ok<AGROW>
end
incoming = inLinks(requirement);
types = string({incoming.Type});
result = struct( ...
    'requirementId', char(requirementId), ...
    'implementLinkPresent', any(types == "Implement"), ...
    'verifyLinkPresent', any(types == "Verify"), ...
    'createdLinkCount', numel(links), ...
    'linkFiles', unique(linkFiles), ...
    'verified', numel(incoming) >= numel(links));
end
