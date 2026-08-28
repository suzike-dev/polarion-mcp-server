function result = polarionImportReqIF(reqifFile, reqSetFile, options)
%POLARIONIMPORTREQIF 将 Polarion ReqIF/ReqIFZ 导入为外部权威引用需求。

arguments
    reqifFile (1,1) string
    reqSetFile (1,1) string
    options.MappingFile (1,1) string = ""
    options.Profile (1,1) string = "Polarion"
    options.ProfileMapping (1,1) string = ""
    options.ImportLinks (1,1) logical = true
end

if ~isfile(reqifFile)
    error('polarion:ReqIFNotFound', '找不到 ReqIF 文件：%s', reqifFile);
end
[~,~,extension] = fileparts(reqifFile);
if ~any(strcmpi(extension, {'.reqif','.reqifz'}))
    error('polarion:InvalidReqIF', '输入文件必须使用 .reqif 或 .reqifz 扩展名。');
end

args = {'AsReference', true, 'ReqSet', char(reqSetFile), 'importLinks', options.ImportLinks};
if strlength(options.MappingFile) > 0
    args = [args, {'mappingFile', char(options.MappingFile)}]; %#ok<AGROW>
end
if strlength(options.ProfileMapping) > 0
    args = [args, {'profile', char(options.Profile), 'profileMapping', char(options.ProfileMapping)}]; %#ok<AGROW>
end

[count, reqSetPath, reqSet] = slreq.import(reqifFile, args{:});
references = find(reqSet, 'Type', 'Reference');
save(reqSet);
result = struct( ...
    'sourceReqIF', char(reqifFile), ...
    'reqSetFile', reqSetPath, ...
    'importedReferenceCount', count, ...
    'loadedReferenceCount', numel(references), ...
    'asReference', true, ...
    'importLinks', options.ImportLinks, ...
    'verified', count > 0 && numel(references) >= count);
end
