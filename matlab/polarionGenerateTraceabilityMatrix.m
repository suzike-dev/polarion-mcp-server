function result = polarionGenerateTraceabilityMatrix(reqSetFile, leftArtifacts)
%POLARIONGENERATETRACEABILITYMATRIX 打开需求—模型/测试追踪矩阵。

arguments
    reqSetFile (1,1) string
    leftArtifacts (:,1) string
end

if ~isfile(reqSetFile)
    error('polarion:ReqSetNotFound', '找不到需求集：%s', reqSetFile);
end
if isempty(leftArtifacts)
    error('polarion:NoArtifacts', '至少提供一个模型或测试工件。');
end
opts = slreq.getTraceabilityMatrixOptions;
opts.topArtifacts = reqSetFile;
opts.leftArtifacts = leftArtifacts;
slreq.generateTraceabilityMatrix(opts);
result = struct('reqSetFile', char(reqSetFile), 'leftArtifacts', leftArtifacts, 'opened', true);
end
