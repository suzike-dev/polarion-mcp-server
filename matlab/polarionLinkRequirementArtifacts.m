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
existingLinks = slreq.Link.empty;
if ~isempty(modelSource)
    [implementationLink, created] = localCreateUniqueLink(modelSource, requirement, "Implement", "model");
    if created
        links(end + 1) = implementationLink;
    else
        existingLinks(end + 1) = implementationLink;
    end
end
if ~isempty(testItem)
    [verificationLink, created] = localCreateUniqueLink(testItem, requirement, "Verify", "test");
    if created
        links(end + 1) = verificationLink;
    else
        existingLinks(end + 1) = verificationLink;
    end
end
if isempty(links) && isempty(existingLinks)
    error('polarion:NoArtifacts', '至少提供一个模型元素或 Simulink Test 对象。');
end

linkFiles = strings(0,1);
allLinks = [links, existingLinks];
for index = 1:numel(allLinks)
    set = linkSet(allLinks(index));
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
    'existingLinkCount', numel(existingLinks), ...
    'linkFiles', unique(linkFiles), ...
    'verified', numel(incoming) >= numel(links));
end

function [result, created] = localCreateUniqueLink(sourceArtifact, requirement, linkType, expectedKind)
candidate = slreq.createLink(sourceArtifact, requirement);
candidate.Type = char(linkType);
sourceStruct = source(candidate);
actualKind = polarionTraceSourceKind(sourceStruct);
if actualKind ~= expectedKind
    remove(candidate);
    error('polarion:InvalidTraceSource', '%s 链接要求 %s 来源，实际为 %s。', linkType, expectedKind, actualKind);
end
candidateSignature = localSourceSignature(sourceStruct);
incoming = inLinks(requirement);
matches = false(size(incoming));
for index = 1:numel(incoming)
    matches(index) = string(incoming(index).Type) == linkType && ...
        localSourceSignature(source(incoming(index))) == candidateSignature;
end
if sum(matches) == 1
    result = candidate;
    created = true;
else
    remove(candidate);
    incoming = inLinks(requirement);
    result = slreq.Link.empty;
    for index = 1:numel(incoming)
        if string(incoming(index).Type) == linkType && ...
                localSourceSignature(source(incoming(index))) == candidateSignature
            result = incoming(index);
            break;
        end
    end
    if isempty(result)
        error('polarion:DuplicateCleanupFailed', '重复链接清理后未找到原有 %s 链接。', linkType);
    end
    created = false;
end
end

function signature = localSourceSignature(sourceStruct)
fields = ["artifact", "id", "domain"];
parts = strings(size(fields));
for index = 1:numel(fields)
    if isfield(sourceStruct, fields(index))
        parts(index) = string(sourceStruct.(fields(index)));
    end
end
signature = join(parts, "|");
end
