function report = polarionAuditSimulinkLinks(model)
%POLARIONAUDITSIMULINKLINKS 只读盘点模型中指向 Polarion 的直接链接。

arguments
    model (1,1) string
end

load_system(model);
objects = find_system(model, 'MatchFilter', @Simulink.match.allVariants, 'FollowLinks', 'on');
rows = struct('source', {}, 'workItemUrl', {}, 'description', {}, 'validUrl', {});
for index = 1:numel(objects)
    links = rmi('get', objects{index});
    for linkIndex = 1:numel(links)
        link = links(linkIndex);
        if strcmp(link.reqsys, 'linktype_rmi_url') && contains(string(link.doc), '/polarion/')
            row.source = objects{index};
            row.workItemUrl = link.doc;
            row.description = link.description;
            row.validUrl = startsWith(string(link.doc), ["https://", "http://"]);
            rows(end + 1) = row; %#ok<AGROW>
        end
    end
end
report = struct('model', char(model), 'count', numel(rows), 'links', rows);
end
