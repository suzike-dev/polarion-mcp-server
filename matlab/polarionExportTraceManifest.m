function manifest = polarionExportTraceManifest(reqSetFile, outputFile, options)
%POLARIONEXPORTTRACEMANIFEST 导出 Polarion 与模型/测试的声明式追踪清单。

arguments
    reqSetFile (1,1) string
    outputFile (1,1) string = ""
    options.ProjectId (1,1) string = ""
    options.WorkItemPattern (1,1) string = "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    options.ManagedUrlPrefixes (:,1) string = strings(0,1)
end

reqSet = slreq.load(reqSetFile);
references = find(reqSet, 'Type', 'Reference');
requirements = find(reqSet, 'Type', 'Requirement');
items = [num2cell(references(:)); num2cell(requirements(:))];
scopeIds = strings(0, 1);
entries = struct('work_item_id', {}, 'url', {}, 'role', {});
evidence = struct('work_item_id', {}, 'link_type', {}, 'source_label', {}, 'url', {});

for itemIndex = 1:numel(items)
    requirement = items{itemIndex};
    workItemId = string(requirement.Id);
    if isempty(regexp(workItemId, options.WorkItemPattern, 'once'))
        continue;
    end
    scopeIds(end + 1, 1) = workItemId; %#ok<AGROW>
    links = inLinks(requirement);
    for linkIndex = 1:numel(links)
        link = links(linkIndex);
        linkType = string(link.Type);
        if linkType == "Implement"
            role = "implements";
        elseif linkType == "Verify"
            role = "verifies";
        else
            continue;
        end
        sourceStruct = source(link);
        sourceKind = polarionTraceSourceKind(sourceStruct);
        if (linkType == "Verify" && sourceKind ~= "test") || (linkType == "Implement" && sourceKind ~= "model")
            error('polarion:InvalidTraceSource', ...
                '%s 链接的来源类型为 %s，不符合模型实现或测试验证语义：%s', ...
                linkType, sourceKind, string(getSourceLabel(link)));
        end
        url = string(slreq.getExternalURL(sourceStruct));
        row.work_item_id = char(workItemId);
        row.url = char(url);
        row.role = char(role);
        entries(end + 1) = row; %#ok<AGROW>
        evidenceRow.work_item_id = char(workItemId);
        evidenceRow.link_type = char(linkType);
        evidenceRow.source_label = char(getSourceLabel(link));
        evidenceRow.url = char(url);
        evidence(end + 1) = evidenceRow; %#ok<AGROW>
    end
end

scopeIds = unique(scopeIds, 'stable');
prefixes = unique(options.ManagedUrlPrefixes, 'stable');
if ~isempty(entries)
    urls = string({entries.url});
    detectedPrefixes = strings(size(urls));
    for urlIndex = 1:numel(urls)
        token = regexp(urls(urlIndex), '^https?://[^/]+/matlab/', 'match', 'once');
        if token == ""
            error('polarion:UnsupportedNavigationUrl', '不支持自动托管的导航 URL：%s', urls(urlIndex));
        end
        detectedPrefixes(urlIndex) = token;
    end
    prefixes = unique([prefixes; detectedPrefixes(:)], 'stable');
end
if isempty(prefixes)
    error('polarion:ManagedUrlPrefixesRequired', ...
        '空期望清单必须显式提供 ManagedUrlPrefixes，才能在受控边界内删除远端旧链接。');
end
manifest = struct( ...
    'schema_version', '1.0', ...
    'project_id', char(options.ProjectId), ...
    'requirement_set', char(reqSet.Filename), ...
    'scope_work_item_ids', {cellstr(scopeIds)}, ...
    'desired_entries', entries, ...
    'managed_url_prefixes', {cellstr(prefixes)}, ...
    'managed_roles', {{'implements', 'verifies'}}, ...
    'evidence', evidence);

if outputFile ~= ""
    outputFolder = fileparts(outputFile);
    if outputFolder ~= "" && ~isfolder(outputFolder)
        mkdir(outputFolder);
    end
    fileId = fopen(outputFile, 'w', 'n', 'UTF-8');
    if fileId < 0
        error('polarion:ManifestWriteFailed', '无法写入追踪清单：%s', outputFile);
    end
    cleanup = onCleanup(@() fclose(fileId));
    jsonManifest = manifest;
    jsonManifest.desired_entries = num2cell(entries);
    jsonManifest.evidence = num2cell(evidence);
    fwrite(fileId, jsonencode(jsonManifest, PrettyPrint=true), 'char');
end
end
