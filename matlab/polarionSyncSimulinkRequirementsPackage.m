function result = polarionSyncSimulinkRequirementsPackage(packageFile, reqSetFile, options)
%POLARIONSYNCSIMULINKREQUIREMENTSPACKAGE Preview/apply native incremental sync.
% Stable mapping: source project/document + original Polarion ID. Existing
% requirements are edited/moved in place, never replaced or source-deleted.
arguments
    packageFile (1,1) string
    reqSetFile (1,1) string
    options.Execute (1,1) logical = false
    options.ExpectedDigest (1,1) string = ""
    options.BasePackageFile (1,1) string = ""
    options.RecoveryAction (1,1) string {mustBeMember(options.RecoveryAction,["","inspect","restore_backup"])} = ""
    options.TestFailureAfterMutation (1,1) logical = false
end
if ~license('test','Simulink_Requirements')
    error('polarion:RequirementsUnavailable','Requirements Toolbox license is unavailable.');
end
target = localAbsolute(reqSetFile,'.slreqx');
if options.RecoveryAction ~= ""
    result = localRecover(target,options.ExpectedDigest,options.RecoveryAction);
    return;
end
pendingPath=fullfile([target '.polarion-sync'],'pending.json');
if isfile(pendingPath)
    pending=jsondecode(fileread(pendingPath));
    error('polarion:RecoveryRequired','Inspect/restore the interrupted run before a new preview: %s',string(pending.digest));
end
packagePath = localAbsolute(packageFile,'.json');
packageHash = localHashFile(packagePath);
package = localReadPackage(packagePath);
sourceKey = localHashText(jsonencode(package.sourceIdentity));
legacy = [];
baseHash = '';
if options.BasePackageFile ~= ""
    basePath = localAbsolute(options.BasePackageFile,'.json');
    legacy = localReadPackage(basePath); baseHash = localHashFile(basePath);
    if ~strcmp(jsonencode(legacy.sourceIdentity),jsonencode(package.sourceIdentity))
        error('polarion:SourceMismatch','Base package belongs to another project/document.');
    end
end
[set,owned] = localLoad(target);
cleanup = onCleanup(@() localClose(target,owned));
if ~isempty(set) && set.Dirty
    error('polarion:UnsavedRequirements','Save or discard target edits before preview; no unsaved changes were changed.');
end
before = localSnapshot(set);
beforeHash = localHashFile(target);
[entries,conflicts] = localPlan(set,package,legacy,sourceKey);
plan = struct('schema_version','1.0','target',target,'package_path',packagePath, ...
    'package_sha256',packageHash,'base_package_sha256',baseHash,'target_before_sha256',beforeHash, ...
    'state_before_sha256',localNativeDigest(set),'source_key',sourceKey, ...
    'source',package.sourceIdentity,'description_rendering','explicit_rich_text_fragment_v1','entries',entries);
digest = localHashText(jsonencode(plan));
result = struct('status','ready','executed',false,'verified',false,'expected_digest',digest, ...
    'target',target,'source',package.sourceIdentity,'changes',entries,'conflicts',conflicts, ...
    'matlab_release',version('-release'),'description_rendering','explicit_rich_text_fragment_v1');
if ~isempty(conflicts), result.status = 'conflict'; return; end
if ~options.Execute, return; end
if ~strcmp(options.ExpectedDigest,digest)
    error('polarion:StalePreview','Preview digest is missing or stale: package, target bytes, native state or base package changed.');
end
runRoot = [target '.polarion-sync']; localDirectory(runRoot);
lockCleanup = localAcquireLock(runRoot); %#ok<NASGU>
if ~strcmp(localHashFile(target),beforeHash) || ~strcmp(localHashFile(packagePath),packageHash) || ...
        ~strcmp(localNativeDigest(set),plan.state_before_sha256)
    error('polarion:StalePreview','Source or target drifted before execution.');
end
if ~isempty(set) && all(ismember(string({entries.action}),["unchanged","retained_removed"]))
    result.status='completed'; result.verified=true; result.reused=true;
    result.target_after_sha256=beforeHash; result.readback_mode='unchanged_native_state_and_file_hash'; return;
end
run = fullfile(runRoot,digest); localDirectory(run);
preparedPath = fullfile(run,'prepared.json');
localWriteJSON(preparedPath,struct('plan',plan,'before_state',before));
backup = fullfile(run,'before.slreqx');
if isfile(target)
    copyfile(target,backup,'f');
    if ~strcmp(localHashFile(backup),beforeHash), error('polarion:BackupFailed','Backup hash mismatch.'); end
end
localWriteJSON(fullfile(runRoot,'pending.json'),struct('digest',digest));
mutated = false; afterHash = ''; applyDiskHash=beforeHash;
try
    if isempty(set)
        set = slreq.new(target); owned = true;
        % slreq.new creates an initial native file before the first save.
        applyDiskHash=localHashFile(target); afterHash=applyDiskHash;
        localWriteJSON(fullfile(run,'initial-created.json'),struct('sha256',applyDiskHash));
        % onCleanup captures the original handle value, so replace it here.
        clear cleanup;
        cleanup = onCleanup(@() localClose(target,owned));
    end
    localEnsureAttributes(set);
    mutated = true;
    localApply(set,entries,sourceKey,package.sourceIdentity);
    if options.TestFailureAfterMutation
        error('polarion:InjectedFailure','Injected failure before native save.');
    end
    desired = localSnapshot(set);
    localAssertPreserved(before,desired,entries);
    desiredDigest=localNativeDigest(set);
    localWriteJSON(fullfile(run,'desired-state.json'),struct('state',desired,'sha256',desiredDigest));
    if ~strcmp(localHashFile(target),applyDiskHash), error('polarion:ConcurrentEdit','Target file changed during apply.'); end
    save(set);
    afterHash = localHashFile(target);
    if owned
        close(set); set = slreq.load(target);
        readbackMode = 'native_reload';
    else
        readbackMode = 'live_objects_and_saved_file_hash';
    end
    actual = localSnapshot(set);
    if ~strcmp(localNativeDigest(set),desiredDigest)
        error('polarion:ReadbackFailed','Native requirement state does not match the planned saved state.');
    end
    localWriteJSON(fullfile(run,'outcome.json'),struct('status','completed','target_after_sha256',afterHash,'readback_mode',readbackMode));
    delete(fullfile(runRoot,'pending.json'));
    result.status = 'completed'; result.executed = true; result.verified = true;
    result.target_after_sha256 = afterHash; result.backup_file = backup;
    result.recovery_file = preparedPath; result.readback_mode = readbackMode;
    result.requirement_count = numel(actual);
catch cause
    restored = false;
    if mutated
        localDiscard(set);
        diskHash = localHashFile(target);
        if strcmp(diskHash,beforeHash)
            restored = true;
        elseif ~isempty(afterHash) && strcmp(diskHash,afterHash)
            if isempty(beforeHash), if isfile(target), delete(target); end
            else, copyfile(backup,target,'f'); end
            restored = strcmp(localHashFile(target),beforeHash);
        end
        if ~owned && restored && isfile(target), slreq.load(target); end
    end
    localWriteJSON(fullfile(run,'outcome.json'),struct('status','failed','restored',restored,'error_id',cause.identifier));
    if restored && isfile(fullfile(runRoot,'pending.json')), delete(fullfile(runRoot,'pending.json')); end
    detail = MException('polarion:SyncRecovery','Recovery record: %s; original bytes restored: %d.',preparedPath,double(restored));
    cause = addCause(cause,detail); rethrow(cause);
end
end

function package = localReadPackage(path)
package = jsondecode(fileread(path));
if ~isfield(package,'schema_version') || ~strcmp(package.schema_version,'1.0') || ...
        ~isfield(package,'requirements') || ~isfield(package,'source') || ...
        ~isfield(package.source,'project_id') || ~isfield(package.source,'document_location')
    error('polarion:InvalidPackage','A complete version 1.0 Simulink requirements package is required.');
end
package.sourceIdentity = struct('project_id',package.source.project_id,'document_location',package.source.document_location);
items = package.requirements;
if numel(items) > 20000, error('polarion:PackageLimit','Package exceeds 20000 requirements.'); end
ids = strings(numel(items),1);
for i=1:numel(items)
    item = localItem(items,i); ids(i) = string(item.id);
    if isempty(regexp(ids(i),'^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$','once'))
        error('polarion:InvalidId','Invalid requirement ID.');
    end
end
if numel(unique(ids)) ~= numel(ids), error('polarion:DuplicateId','Duplicate source requirement IDs.'); end
parents = strings(size(ids));
for i=1:numel(items)
    item = localItem(items,i); parents(i)=localField(item,'parent_id','');
    if parents(i) ~= "" && ~any(ids==parents(i)), error('polarion:InvalidHierarchy','Missing parent: %s',parents(i)); end
    if ~ismember(localField(item,'requirement_type','Informational'),["Functional","Container","Informational"])
        error('polarion:InvalidType','Unsupported requirement type.');
    end
end
for i=1:numel(items)
    cursor=parents(i); seen=ids(i);
    while cursor ~= ""
        if any(seen==cursor), error('polarion:InvalidHierarchy','Source hierarchy contains a cycle.'); end
        seen(end+1)=cursor; cursor=parents(find(ids==cursor,1)); %#ok<AGROW>
    end
end
if ~isfield(package,'audit') || ~isfield(package.audit,'total_work_items') || package.audit.total_work_items ~= numel(items)
    error('polarion:IncompletePackage','Package item count does not match its audit total.');
end
end

function [entries,conflicts] = localPlan(set,package,legacy,sourceKey)
entries=struct('id',{},'sid',{},'action',{},'before',{},'desired',{},'source_base',{});
conflicts=struct('id',{},'field',{},'base',{},'local',{},'incoming',{});
managed=containers.Map('KeyType','char','ValueType','any');
baseMap=containers.Map('KeyType','char','ValueType','any');
all=slreq.Requirement.empty;
if ~isempty(set), all=find(set,'Type','Requirement'); end
for i=1:numel(all)
    req=all(i);
    if strcmp(localAttribute(req,'PolarionSyncSource'),sourceKey)
        id=localAttribute(req,'PolarionSyncId');
        if isempty(id) || isKey(managed,id), error('polarion:InvalidMapping','Missing/duplicate managed original ID.'); end
        baseText=localAttribute(req,'PolarionSyncBase');
        if ~strcmp(localHashText(baseText),localAttribute(req,'PolarionSyncBaseHash'))
            error('polarion:BaseIntegrity','Persisted source base hash is missing or changed: %s',id);
        end
        managed(id)=req; baseMap(id)=jsondecode(baseText);
    end
end
if ~isempty(legacy)
    for i=1:numel(legacy.requirements)
        item=localItem(legacy.requirements,i); id=char(item.id);
        if isKey(managed,id), continue; end
        matches=all(strcmp(string({all.Id}),id));
        if numel(matches)~=1, error('polarion:LegacyMapping','Legacy ID must match exactly one requirement: %s',id); end
        req=matches(1);
        expected=sprintf('Polarion Project: %s\nDocument: %s\nWork Item: %s\n',legacy.source.project_id,legacy.source.document_location,id);
        if ~startsWith(string(req.Rationale),string(expected)) || ~isempty(localAttribute(req,'PolarionSyncSource'))
            error('polarion:LegacyMapping','Legacy provenance does not match source: %s',id);
        end
        managed(id)=req; baseMap(id)=localIncoming(item,legacy);
    end
end
source=containers.Map('KeyType','char','ValueType','any');
for i=1:numel(package.requirements), item=localItem(package.requirements,i); source(char(item.id))=item; end
ids=sort(unique([string(keys(source)),string(keys(managed))]));
for id=ids
    name=char(id); exists=isKey(managed,name); active=isKey(source,name);
    if active, incoming=localIncoming(source(name),package);
    else, incoming=baseMap(name); incoming.State='removed_from_source'; end
    if exists
        req=managed(name); base=baseMap(name); current=localCurrent(req,managed,base);
        desired=current;
        fields=fieldnames(base);
        for f=1:numel(fields)
            field=fields{f}; b=base.(field); l=current.(field); r=incoming.(field);
            if strcmp(field,'Description')
                % Persisted base remains the exact source HTML. Compare local
                % native text against both the old raw representation and the
                % current rendering so adoption is not mistaken for an edit.
                renderedBase=polarionPrepareRequirementsDescription(b);
                renderedIncoming=polarionPrepareRequirementsDescription(r);
                if isequal(l,b) || isequal(l,renderedBase) || isequal(l,renderedIncoming)
                    desired.(field)=renderedIncoming;
                elseif ~isequal(renderedIncoming,renderedBase)
                    conflicts(end+1)=struct('id',name,'field',field,'base',b,'local',l,'incoming',r); %#ok<AGROW>
                end
                continue;
            end
            if isequal(l,b) || isequal(l,r), desired.(field)=r;
            elseif ~isequal(r,b)
                conflicts(end+1)=struct('id',name,'field',field,'base',b,'local',l,'incoming',r); %#ok<AGROW>
            end
        end
        sid=double(req.SID); action='updated';
        if isequal(current,desired) && isequal(base,incoming), action='unchanged'; end
        if isempty(localAttribute(req,'PolarionSyncSource')), action='adopted'; end
    else
        if any(strcmp(string({all.Id}),id))
            conflicts(end+1)=struct('id',name,'field','mapping','base','','local','unmanaged ID exists','incoming','explicit BasePackageFile required'); %#ok<AGROW>
        end
        current=struct; desired=incoming;
        desired.Description=polarionPrepareRequirementsDescription(incoming.Description);
        sid=0; action='added';
    end
    if ~active
        if strcmp(action,'unchanged'), action='retained_removed'; else, action='removed_from_source'; end
    end
    entries(end+1)=struct('id',name,'sid',sid,'action',action,'before',current,'desired',desired,'source_base',incoming); %#ok<AGROW>
end
end

function value=localIncoming(item,package)
metadata=struct('status',char(localField(item,'status','unknown')),'outline',char(localField(item,'outline_number','')), ...
    'updated',char(localField(item,'updated','')),'source_uri',char(localField(item,'source_uri','')), ...
    'polarion_type',char(localField(item,'polarion_type','unknown')),'source_revision',char(localField(package.source,'source_revision','head')), ...
    'baseline_revision',char(localField(package.source,'baseline_revision','')));
value=struct('Summary',char(localField(item,'summary',item.id)),'Description',char(localField(item,'description_html','')), ...
    'Type',char(localField(item,'requirement_type','Informational')),'ParentId',char(localField(item,'parent_id','')), ...
    'Metadata',jsonencode(metadata),'State','active');
end

function value=localCurrent(req,managed,base)
parentObj=parent(req); parentId='';
if isa(parentObj,'slreq.Requirement')
    parentId=sprintf('manual-sid:%d',parentObj.SID);
    ids=keys(managed);
    for i=1:numel(ids), if managed(ids{i}).SID==parentObj.SID, parentId=ids{i}; break; end, end
end
metadata=localAttribute(req,'PolarionSyncMetadata'); state=localAttribute(req,'PolarionSyncState');
% Legacy import has no sync-only attributes; its supplied old package is the
% explicit baseline for these fields, never a guessed baseline for text.
if isempty(localAttribute(req,'PolarionSyncSource')), metadata=base.Metadata; state=base.State; end
value=struct('Summary',req.Summary,'Description',req.Description,'Type',req.Type,'ParentId',parentId,'Metadata',metadata,'State',state);
end

function localApply(set,entries,sourceKey,sourceIdentity)
map=containers.Map('KeyType','char','ValueType','any');
for i=1:numel(entries)
    entry=entries(i);
    if entry.sid==0
        req=add(set,'Id',entry.id); req.Keywords={'Polarion'};
    else
        req=find(set,'Type','Requirement','SID',entry.sid);
        if numel(req)~=1, error('polarion:MissingSid','Existing SID is missing.'); end
    end
    map(entry.id)=req;
    req.Summary=entry.desired.Summary;
    % Do not re-assign preserved manual rich text merely because another
    % requirement changed; only source-derived renderings are normalized.
    if ~strcmp(req.Description,entry.desired.Description), req.Description=entry.desired.Description; end
    req.Type=entry.desired.Type;
    setAttribute(req,'PolarionSyncSource',sourceKey); setAttribute(req,'PolarionSyncId',entry.id);
    setAttribute(req,'PolarionSyncProject',sourceIdentity.project_id); setAttribute(req,'PolarionSyncDocument',sourceIdentity.document_location);
    setAttribute(req,'PolarionSyncBase',jsonencode(entry.source_base));
    setAttribute(req,'PolarionSyncBaseHash',localHashText(jsonencode(entry.source_base)));
    setAttribute(req,'PolarionSyncMetadata',entry.desired.Metadata); setAttribute(req,'PolarionSyncState',entry.desired.State);
end
% Detach only planned parent changes first. This handles a legal hierarchy
% reversal without temporarily attempting to put an ancestor below its child.
moving=false(size(entries));
for i=1:numel(entries)
    entry=entries(i); moving(i)=entry.sid==0 || ~strcmp(entry.before.ParentId,entry.desired.ParentId);
    if moving(i)
        req=map(entry.id);
        while isa(parent(req),'slreq.Requirement'), promote(req); end
    end
end
pending=moving;
while any(pending)
    progress=false;
    for i=find(pending)
        parentId=entries(i).desired.ParentId;
        if startsWith(parentId,'manual-sid:'), error('polarion:ManualParentMove','Manual parent can only be preserved, not synthesized.'); end
        if ~isempty(parentId)
            if ~isKey(map,parentId), error('polarion:MissingParent','Planned parent is missing.'); end
            parentIndex=find(strcmp({entries.id},parentId),1);
            if pending(parentIndex), continue; end
            if ~move(map(entries(i).id),'under',map(parentId)), error('polarion:MoveFailed','Native hierarchy move failed.'); end
        end
        pending(i)=false; progress=true;
    end
    if ~progress, error('polarion:HierarchyConflict','Merged local/source hierarchy contains a cycle.'); end
end
end

function localEnsureAttributes(set)
names={'PolarionSyncSource','PolarionSyncId','PolarionSyncProject','PolarionSyncDocument','PolarionSyncBase','PolarionSyncBaseHash','PolarionSyncMetadata','PolarionSyncState'};
for i=1:numel(names)
    if ~ismember(names{i},set.CustomAttributeNames), addAttribute(set,names{i},'Edit');
    else
        info=inspectAttribute(set,names{i});
        if ~strcmp(info.type,'Edit'), error('polarion:AttributeCollision','Sync attribute must be Edit: %s',names{i}); end
    end
end
end

function snapshot=localSnapshot(set)
snapshot=struct('sid',{},'id',{},'summary',{},'description',{},'type',{},'rationale',{},'keywords',{},'comments',{},'index_enabled',{},'index_number',{},'parent_sid',{},'attributes',{},'links',{});
if isempty(set), return; end
all=find(set,'Type','Requirement'); [~,order]=sort(double([all.SID])); all=all(order);
for i=1:numel(all)
    req=all(i); p=parent(req); parentSid=0;
    if isa(p,'slreq.Requirement'), parentSid=double(p.SID); end
    names=sort(string(set.CustomAttributeNames)); attrs=struct;
    for n=1:numel(names), attrs.(char(names(n)))=getAttribute(req,char(names(n))); end
    links=cell(0,1); incoming=inLinks(req); outgoing=outLinks(req);
    for j=1:numel(incoming), links{end+1,1}=jsonencode(struct('direction','in','type',incoming(j).Type,'source',source(incoming(j)),'destination',destination(incoming(j)))); end %#ok<AGROW>
    for j=1:numel(outgoing), links{end+1,1}=jsonencode(struct('direction','out','type',outgoing(j).Type,'source',source(outgoing(j)),'destination',destination(outgoing(j)))); end %#ok<AGROW>
    row=struct('sid',double(req.SID),'id',req.Id,'summary',req.Summary,'description',req.Description,'type',req.Type, ...
        'rationale',req.Rationale,'keywords',{cellstr(string(req.Keywords))},'comments',jsonencode(req.Comments), ...
        'index_enabled',req.IndexEnabled,'index_number',req.IndexNumber,'parent_sid',parentSid,'attributes',attrs,'links',{sort(links)});
    snapshot(end+1)=row; %#ok<AGROW>
end
end

function localAssertPreserved(before,after,entries)
managedSids=[entries.sid];
for i=1:numel(before)
    prior=before(i); current=after([after.sid]==prior.sid);
    if numel(current)~=1 || ~isequal(prior.id,current.id) || ~isequal(prior.rationale,current.rationale) || ...
            ~isequal(prior.keywords,current.keywords) || ~isequal(prior.links,current.links) || ...
            ~isequal(prior.comments,current.comments) || ~isequal(prior.index_enabled,current.index_enabled) || ~isequal(prior.index_number,current.index_number)
        error('polarion:PreservationFailed','Original SID, manual fields or links changed unexpectedly: %d',prior.sid);
    end
    names=fieldnames(prior.attributes);
    for n=1:numel(names)
        if startsWith(names{n},'PolarionSync') && any(managedSids==prior.sid), continue; end
        if ~isequal(prior.attributes.(names{n}),current.attributes.(names{n})), error('polarion:PreservationFailed','Manual attribute changed.'); end
    end
    if ~any(managedSids==prior.sid)
        fields={'summary','description','type','parent_sid'};
        for n=1:numel(fields), if ~isequal(prior.(fields{n}),current.(fields{n})), error('polarion:PreservationFailed','Unmanaged requirement changed.'); end, end
    end
end
end

function result=localRecover(target,digest,action)
if isempty(regexp(digest,'^[a-f0-9]{64}$','once')), error('polarion:RecoveryDigest','Recovery requires its original ExpectedDigest.'); end
run=fullfile([target '.polarion-sync'],char(digest)); record=jsondecode(fileread(fullfile(run,'prepared.json')));
if ~strcmp(record.plan.target,target) || ~strcmp(localHashText(jsonencode(record.plan)),digest), error('polarion:RecoveryMismatch','Prepared plan digest/path mismatch.'); end
lockCleanup=localAcquireLock([target '.polarion-sync']); %#ok<NASGU>
[set,owned]=localLoad(target); cleanup=onCleanup(@()localClose(target,owned));
if ~isempty(set) && set.Dirty, error('polarion:UnsavedRequirements','Recovery will not discard unsaved user edits.'); end
actualHash=localHashFile(target); status='diverged';
if strcmp(actualHash,record.plan.target_before_sha256), status='original_content_present';
elseif isfile(fullfile(run,'desired-state.json'))
    desired=jsondecode(fileread(fullfile(run,'desired-state.json')));
    if strcmp(localNativeDigest(set),desired.sha256), status='desired_content_present'; end
end
outcomePath=fullfile(run,'outcome.json');
if strcmp(status,'desired_content_present') && isfile(outcomePath)
    outcome=jsondecode(fileread(outcomePath));
    if isfield(outcome,'target_after_sha256') && ~strcmp(actualHash,outcome.target_after_sha256), status='diverged'; end
end
if strcmp(status,'diverged') && isempty(record.plan.target_before_sha256) && isfile(fullfile(run,'initial-created.json'))
    initial=jsondecode(fileread(fullfile(run,'initial-created.json')));
    if strcmp(actualHash,initial.sha256), status='initial_file_present'; end
end
result=struct('status',status,'executed',false,'recovery_file',fullfile(run,'prepared.json'),'target_sha256',actualHash);
if action=="inspect", return; end
if strcmp(status,'diverged'), error('polarion:RecoveryDiverged','Current content diverges; automatic backup restoration refused.'); end
backup=fullfile(run,'before.slreqx');
if ~isempty(record.plan.target_before_sha256) && ~strcmp(localHashFile(backup),record.plan.target_before_sha256), error('polarion:BackupFailed','Backup is missing or corrupt.'); end
localDiscard(set);
if isempty(record.plan.target_before_sha256), if isfile(target), delete(target); end
else, copyfile(backup,target,'f'); end
if ~strcmp(localHashFile(target),record.plan.target_before_sha256), error('polarion:RecoveryFailed','Backup restoration readback failed.'); end
if ~owned && isfile(target), slreq.load(target); end
pending=fullfile([target '.polarion-sync'],'pending.json'); if isfile(pending), delete(pending); end
localWriteJSON(fullfile(run,'restored.json'),struct('status','restored','target_sha256',localHashFile(target)));
result.status='restored'; result.executed=true; result.verified=true;
end

function [set,owned]=localLoad(target)
set=[]; owned=false; loaded=slreq.find('Type','ReqSet');
for i=1:numel(loaded)
    if strcmpi(localCanonical(loaded(i).Filename),target), set=loaded(i); return; end
end
if isfile(target), set=slreq.load(target); owned=true; end
end
function value=localAttribute(req,name)
set=reqSet(req);
if ismember(name,set.CustomAttributeNames), value=char(string(getAttribute(req,name))); else, value=''; end
end
function value=localField(item,name,fallback)
if isfield(item,name) && ~isempty(item.(name)), value=string(item.(name)); else, value=string(fallback); end
end
function item=localItem(items,index)
if iscell(items), item=items{index}; else, item=items(index); end
end
function path=localAbsolute(input,extension)
file=java.io.File(char(input));
if ~file.isAbsolute(), error('polarion:AbsolutePathRequired','Explicit absolute file paths are required.'); end
path=localCanonical(char(input)); [folder,~,ext]=fileparts(path);
if ~strcmpi(ext,extension) || ~isfolder(folder), error('polarion:InvalidPath','Expected %s in an existing directory.',extension); end
if isfile(path) && java.nio.file.Files.isSymbolicLink(file.toPath()), error('polarion:SymbolicLink','Symbolic-link targets are not supported.'); end
end
function path=localCanonical(input), path=char(java.io.File(char(input)).getCanonicalPath()); end
function hash=localHashFile(path)
if ~isfile(path), hash=''; return; end
fid=fopen(path,'rb'); if fid<0, error('polarion:ReadFailed','Cannot read file.'); end
cleanup=onCleanup(@()fclose(fid));
bytes=fread(fid,Inf,'*uint8'); hash=localHashBytes(bytes);
end
function hash=localHashText(text), hash=localHashBytes(unicode2native(char(text),'UTF-8')); end
function hash=localHashBytes(bytes)
md=java.security.MessageDigest.getInstance('SHA-256'); md.update(typecast(uint8(bytes(:)),'int8'));
hash=lower(reshape(dec2hex(typecast(md.digest(),'uint8'),2)',1,[]));
end
function localWriteJSON(path,data)
temporary=[path '.' char(java.util.UUID.randomUUID()) '.tmp'];
fid=fopen(temporary,'w','n','UTF-8'); if fid<0, error('polarion:JournalWrite','Cannot write recovery journal.'); end
try
    fwrite(fid,unicode2native(jsonencode(data),'UTF-8'),'uint8'); fclose(fid); fid=-1;
    movefile(temporary,path,'f');
catch cause
    if fid>=0, fclose(fid); end
    if isfile(temporary), delete(temporary); end
    rethrow(cause);
end
end
function localDirectory(path), if ~isfolder(path), mkdir(path); end, end
function localClose(target,owned)
if ~owned, return; end
loaded=slreq.find('Type','ReqSet');
for i=1:numel(loaded), if strcmpi(localCanonical(loaded(i).Filename),target), close(loaded(i)); end, end
end
function localDiscard(set), if ~isempty(set) && isvalid(set), discard(set); end, end
function localRelease(lock,channel,file), lock.release(); channel.close(); file.close(); end
function digest=localNativeDigest(set)
description=''; definitions=cell(0,1);
if ~isempty(set)
    description=set.Description; names=sort(string(set.CustomAttributeNames));
    for i=1:numel(names), definitions{end+1,1}=jsonencode(inspectAttribute(set,char(names(i)))); end %#ok<AGROW>
end
digest=localHashText(jsonencode(struct('requirements',localSnapshot(set),'description',description,'custom_attributes',{definitions})));
end
function cleanup=localAcquireLock(root)
file=java.io.RandomAccessFile(fullfile(root,'sync.lock'),'rw'); channel=file.getChannel();
try
    lock=channel.tryLock();
catch cause
    channel.close(); file.close(); rethrow(cause);
end
if isempty(lock), channel.close(); file.close(); error('polarion:SyncLocked','Another process owns this requirement set lock.'); end
cleanup=onCleanup(@()localRelease(lock,channel,file));
end
