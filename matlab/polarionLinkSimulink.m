function result = polarionLinkSimulink(source, workItemUrl, workItemId)
%POLARIONLINKSIMULINK 在外部 SLMX 中建立 Simulink 到 Polarion 的直接链接。
% source 可以是块路径、端口句柄或其他 Simulink RMI 可链接对象。
% workItemUrl 必须是可在浏览器中打开的 Polarion 工作项 URL。

arguments
    source
    workItemUrl (1,1) string
    workItemId (1,1) string
end

validateattributes(char(workItemUrl), {'char'}, {'nonempty'});
uri = matlab.net.URI(workItemUrl);
if ~any(strcmpi(uri.Scheme, {'http','https'}))
    error('polarion:InvalidURL', 'Polarion 工作项 URL 必须使用 HTTP 或 HTTPS。');
end

if isa(source, 'Stateflow.Object')
    error('polarion:UnsupportedStateflowSource', ...
        '当前版本尚未支持 Stateflow 对象，请链接其所属的 Simulink 子系统或块。');
end
model = bdroot(source);
if isempty(model) || strcmp(model, '0')
    error('polarion:InvalidSource', 'source 必须属于已加载的 Simulink 模型。');
end

previousExternal = rmipref('StoreDataExternally');
cleanup = onCleanup(@() rmipref('StoreDataExternally', previousExternal));
rmipref('StoreDataExternally', true);

link = rmi('createempty');
link.doc = char(workItemUrl);
link.id = '';
link.description = sprintf('Polarion 工作项 %s', workItemId);
link.keywords = 'Polarion;SWR;traceability';
link.linked = true;
link.reqsys = 'linktype_rmi_url';
rmi('cat', source, link);
rmidata.save(model);
modelFile = get_param(model, 'FileName');
[modelFolder, modelName] = fileparts(modelFile);
linkStorage = fullfile(modelFolder, [modelName '~mdl.slmx']);

links = rmi('get', source);
matched = arrayfun(@(entry) strcmp(entry.doc, char(workItemUrl)), links);
result = struct( ...
    'model', model, ...
    'source', getfullname(source), ...
    'workItemId', char(workItemId), ...
    'workItemUrl', char(workItemUrl), ...
    'linkCount', numel(links), ...
    'verified', any(matched), ...
    'linkStorage', linkStorage);
clear cleanup
end
