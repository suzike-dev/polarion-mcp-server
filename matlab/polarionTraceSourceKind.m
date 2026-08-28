function kind = polarionTraceSourceKind(sourceStruct)
%POLARIONTRACESOURCEKIND 将 Requirements Toolbox 链接来源归类为模型、测试或未知。

arguments
    sourceStruct (1,1) struct
end

domain = lower(string(localField(sourceStruct, 'domain')));
artifact = lower(string(localField(sourceStruct, 'artifact')));
if contains(domain, "test") || endsWith(artifact, ".mldatx")
    kind = "test";
elseif contains(domain, "simulink") || endsWith(artifact, [".slx", ".mdl"])
    kind = "model";
else
    kind = "unknown";
end
end

function value = localField(input, name)
if isfield(input, name)
    value = input.(name);
else
    value = "";
end
end
