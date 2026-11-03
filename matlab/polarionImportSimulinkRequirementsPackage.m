function result = polarionImportSimulinkRequirementsPackage(packageFile, reqSetFile)
%POLARIONIMPORTSIMULINKREQUIREMENTSPACKAGE 将 MCP 需求包导入 Simulink Requirements。
%  保留 Polarion ID、层级和富文本；目标已存在时拒绝覆盖。

arguments
    packageFile (1,1) string
    reqSetFile (1,1) string
end

if ~isfile(packageFile)
    error('polarion:PackageNotFound', '找不到需求包：%s', packageFile);
end
if ~license('test', 'Simulink_Requirements')
    error('polarion:RequirementsUnavailable', 'Simulink Requirements 许可证不可用。');
end
if isfile(reqSetFile)
    error('polarion:TargetExists', '目标需求集已存在，拒绝覆盖：%s', reqSetFile);
end
package = jsondecode(fileread(packageFile));
if ~isfield(package, 'schema_version') || ~strcmp(package.schema_version, '1.0') || ~isfield(package, 'requirements')
    error('polarion:InvalidPackage', '需求包 schema_version 或 requirements 无效。');
end

[targetFolder, targetName] = fileparts(reqSetFile);
if strlength(string(targetFolder)) > 0 && ~isfolder(targetFolder)
    mkdir(targetFolder);
end
oldFolder = pwd;
cleanupFolder = onCleanup(@() cd(oldFolder));
if strlength(string(targetFolder)) > 0
    cd(targetFolder);
end
reqSet = slreq.new(targetName);
cleanupSet = onCleanup(@() localClose(reqSet));
items = package.requirements;
created = containers.Map('KeyType', 'char', 'ValueType', 'any');
pending = true(numel(items), 1);

while any(pending)
    progressed = false;
    for index = find(pending)'
        item = localItem(items, index);
        id = string(item.id);
        parentId = localField(item, 'parent_id', "");
        if parentId ~= "" && ~isKey(created, char(parentId))
            continue;
        end
        args = {'Id', char(id), 'Summary', char(localField(item, 'summary', id)), ...
            'Description', polarionPrepareRequirementsDescription(localField(item, 'description_html', ""))};
        if parentId == ""
            requirement = add(reqSet, args{:});
        else
            requirement = add(created(char(parentId)), args{:});
        end
        requirement.Type = char(localField(item, 'requirement_type', "Informational"));
        requirement.Keywords = {'Polarion', ...
            ['type:' char(localField(item, 'polarion_type', "unknown"))], ...
            ['status:' char(localField(item, 'status', "unknown"))], ...
            ['outline:' char(localField(item, 'outline_number', ""))]};
        requirement.Rationale = sprintf('Polarion Project: %s\nDocument: %s\nWork Item: %s\nUpdated: %s\nURI: %s', ...
            package.source.project_id, package.source.document_location, id, ...
            localField(item, 'updated', ""), localField(item, 'source_uri', ""));
        created(char(id)) = requirement;
        pending(index) = false;
        progressed = true;
    end
    if ~progressed
        unresolved = strings(0,1);
        for index = find(pending)'
            item = localItem(items, index);
            unresolved(end+1,1) = string(item.id); %#ok<AGROW>
        end
        error('polarion:InvalidHierarchy', '存在缺失父项或层级环：%s', strjoin(unresolved, ', '));
    end
end

save(reqSet);
actual = find(reqSet, 'Type', 'Requirement');
actualIds = string({actual.Id});
expectedIds = strings(numel(items), 1);
for index = 1:numel(items)
    expectedIds(index) = string(localItem(items, index).id);
end
verified = numel(actual) == numel(items) && numel(unique(actualIds)) == numel(items) && isempty(setxor(actualIds, expectedIds));
if ~verified
    error('polarion:ImportVerificationFailed', '需求条目数量、唯一 ID 或覆盖率验证失败。');
end
result = struct('packageFile', char(packageFile), 'reqSetFile', reqSet.Filename, ...
    'importedCount', numel(actual), 'uniqueIdCount', numel(unique(actualIds)), ...
    'unresolvedInlineAssetCount', numel(package.audit.unresolved_inline_assets), ...
    'verified', verified, 'matlabRelease', version('-release'), ...
    'descriptionRendering', 'explicit_rich_text_fragment_v1');
end

function item = localItem(items, index)
if iscell(items), item = items{index}; else, item = items(index); end
end

function value = localField(item, name, fallback)
if isfield(item, name) && ~isempty(item.(name)), value = string(item.(name)); else, value = string(fallback); end
end

function localClose(reqSet)
if ~isempty(reqSet) && isvalid(reqSet), close(reqSet); end
end
