function [description,conversion] = polarionPrepareRequirementsDescription(source)
%POLARIONPREPAREREQUIREMENTSDESCRIPTION Adapt source HTML to native rich text.
% R2023b can classify a text-first, multiline HTML fragment as plain text.
% Preserve tags/entities, encode literal '<' in text, and give mixed fragments
% an explicit root. This is a rendering adapter, not an HTML sanitizer.
% Call only for source descriptions; never normalize an engineer's local text.
arguments
    source (1,1) string
end
raw=char(source); description=raw;
conversion=struct('version','1.0','changed',false,'wrapped_fragment',false, ...
    'escaped_literal_less_than_count',0);
if isempty(raw), return; end
[starts,ends]=regexp(raw,'<(?:!--[\s\S]*?--|/?[A-Za-z][^<>]*)>');
pieces=cell(1,2*numel(starts)+1); cursor=1;
for i=1:numel(starts)
    text=raw(cursor:starts(i)-1);
    conversion.escaped_literal_less_than_count=conversion.escaped_literal_less_than_count+sum(text=='<');
    pieces{2*i-1}=strrep(text,'<','&lt;'); pieces{2*i}=raw(starts(i):ends(i));
    cursor=ends(i)+1;
end
text=raw(cursor:end);
conversion.escaped_literal_less_than_count=conversion.escaped_literal_less_than_count+sum(text=='<');
pieces{end}=strrep(text,'<','&lt;'); description=[pieces{:}];
hasEntity=~isempty(regexp(description,'&(?:#[0-9]+|#x[0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]+);','once'));
startsWithElement=~isempty(regexp(description,'^\s*<[A-Za-z][^<>]*>','once'));
if (~isempty(starts) || hasEntity) && ~startsWithElement
    description=['<div>' description '</div>'];
    conversion.wrapped_fragment=true;
end
conversion.changed=~strcmp(raw,description);
end
