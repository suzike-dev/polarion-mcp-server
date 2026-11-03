function tests = testPolarionIncrementalSync
tests=functiontests(localfunctions);
end
function setupOnce(testCase)
testCase.TestData.oldPath=path;
testCase.TestData.helperRoot=fileparts(fileparts(mfilename('fullpath')));
addpath(testCase.TestData.helperRoot);
end
function teardownOnce(testCase)
path(testCase.TestData.oldPath);
end
function setup(testCase)
root=tempname; mkdir(root); testCase.TestData.root=root;
testCase.TestData.packageFile=fullfile(root,'package.json');
[~,uniqueName]=fileparts(root);
testCase.TestData.reqFile=fullfile(root,[uniqueName '.slreqx']);
testCase.TestData.modelName=['m_' regexprep(uniqueName,'[^A-Za-z0-9_]','')];
testCase.TestData.package=localPackage();
localWrite(testCase.TestData.packageFile,testCase.TestData.package);
end
function teardown(testCase)
root=testCase.TestData.root; loaded=slreq.find('Type','ReqSet');
for i=1:numel(loaded)
    if startsWith(string(loaded(i).Filename),string(root)), discard(loaded(i)); end
end
if bdIsLoaded(testCase.TestData.modelName), close_system(testCase.TestData.modelName,0); end
% These are only test-created paths below the mkdtemp-style tempname root.
if isfolder(root) && startsWith(string(root),string(tempdir)), rmdir(root,'s'); end
end

function testFirstAndSourceUpdateKeepSid(testCase)
d=testCase.TestData;
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile);
verifyEqual(testCase,preview.status,'ready'); verifyFalse(testCase,isfile(d.reqFile));
first=localExecute(d); verifyTrue(testCase,first.verified); verifyEqual(testCase,first.readback_mode,'native_reload');
set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1'); sid=req.SID; close(set);
package=d.package; package.requirements(2).summary='Updated source summary'; localWrite(d.packageFile,package);
second=localExecute(d); verifyTrue(testCase,second.verified);
set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1');
verifyEqual(testCase,req.SID,sid); verifyEqual(testCase,req.Summary,'Updated source summary');
verifyTrue(testCase,isfile(second.backup_file));
same=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile);
verifyTrue(testCase,all(strcmp({same.changes.action},'unchanged')));
beforeBytes=localBytes(d.reqFile); reused=localExecute(d);
verifyTrue(testCase,reused.reused); verifyEqual(testCase,localBytes(d.reqFile),beforeBytes);
end

function testHumanFieldsAndManagedConflict(testCase)
d=testCase.TestData; localExecute(d); set=slreq.load(d.reqFile);
addAttribute(set,'EngineerNote','Edit'); req=find(set,'Type','Requirement','ID','R-1');
req.Rationale='Human rationale remains'; req.Keywords={'human','reviewed'}; setAttribute(req,'EngineerNote','Do not lose');
addComment(req,'Human comment remains');
req.Summary='Human summary'; save(set); originalSid=req.SID;
localExecute(d); verifyEqual(testCase,req.SID,originalSid); verifyEqual(testCase,req.Summary,'Human summary');
verifyEqual(testCase,req.Rationale,'Human rationale remains'); verifyEqual(testCase,getAttribute(req,'EngineerNote'),'Do not lose');
verifyTrue(testCase,contains(jsonencode(req.Comments),'Human comment remains'));
package=d.package; package.requirements(2).summary='Source also changes summary'; localWrite(d.packageFile,package);
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile);
verifyEqual(testCase,preview.status,'conflict'); verifyEqual(testCase,preview.conflicts(1).field,'Summary');
attempt=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,Execute=true,ExpectedDigest=preview.expected_digest);
verifyFalse(testCase,attempt.executed); verifyEqual(testCase,req.Summary,'Human summary');
verifyEqual(testCase,string(req.Keywords),["human","reviewed"]);
end

function testDeletionParentMoveAndModelLinkPreserved(testCase)
d=testCase.TestData; localExecute(d); set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1'); originalSid=req.SID;
new_system(d.modelName); block=[d.modelName '/Gain']; add_block('simulink/Math Operations/Gain',block);
save_system(d.modelName,fullfile(d.root,[d.modelName '.slx'])); link=slreq.createLink(block,req); link.Type='Implement'; save(linkSet(link));
linksBefore=jsonencode(source(link));
package=d.package; package.requirements(2).parent_id='H-2'; package.requirements(3)=[]; package.audit.total_work_items=numel(package.requirements); localWrite(d.packageFile,package);
result=localExecute(d); verifyTrue(testCase,result.verified); verifyEqual(testCase,req.SID,originalSid);
verifyEqual(testCase,parent(req).Id,'H-2'); links=inLinks(req); verifyEqual(testCase,numel(links),1);
verifyEqual(testCase,links.Type,'Implement'); verifyEqual(testCase,jsonencode(source(links)),linksBefore);
retired=find(set,'Type','Requirement','ID','R-2'); verifyEqual(testCase,numel(retired),1);
verifyEqual(testCase,getAttribute(retired,'PolarionSyncState'),'removed_from_source');
close(set); reopened=slreq.load(d.reqFile); persisted=find(reopened,'Type','Requirement','SID',double(originalSid));
verifyEqual(testCase,parent(persisted).Id,'H-2'); verifyEqual(testCase,numel(inLinks(persisted)),1);
end

function testParentReversalAndManualParentPreservation(testCase)
d=testCase.TestData; localExecute(d); set=slreq.load(d.reqFile);
package=d.package; package.requirements(1).parent_id='R-1'; package.requirements(2).parent_id=''; localWrite(d.packageFile,package);
localExecute(d); root=find(set,'Type','Requirement','ID','R-1'); heading=find(set,'Type','Requirement','ID','H-1');
verifyEqual(testCase,parent(heading).SID,root.SID); verifyClass(testCase,parent(root),'slreq.ReqSet');
manual=add(set,'Id','MANUAL','Summary','Human parent'); move(root,'under',manual); save(set);
localExecute(d); verifyEqual(testCase,parent(root).SID,manual.SID);
end

function testStalePreviewAndFailureBackupRecovery(testCase)
d=testCase.TestData; localExecute(d); set=slreq.load(d.reqFile);
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile); req=find(set,'Type','Requirement','ID','R-1');
req.Rationale='Changed since preview'; save(set);
verifyError(testCase,@()polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,Execute=true,ExpectedDigest=preview.expected_digest),'polarion:StalePreview');
package=d.package; package.requirements(2).description_html='<p>New source description</p>'; localWrite(d.packageFile,package);
beforeBytes=localBytes(d.reqFile); preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile);
verifyError(testCase,@()polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,Execute=true,ExpectedDigest=preview.expected_digest,TestFailureAfterMutation=true),'polarion:InjectedFailure');
verifyEqual(testCase,localBytes(d.reqFile),beforeBytes);
inspect=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,RecoveryAction="inspect",ExpectedDigest=preview.expected_digest);
verifyEqual(testCase,inspect.status,'original_content_present');
result=localExecute(d); inspect=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,RecoveryAction="inspect",ExpectedDigest=result.expected_digest);
verifyEqual(testCase,inspect.status,'desired_content_present');
restored=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,RecoveryAction="restore_backup",ExpectedDigest=result.expected_digest);
verifyTrue(testCase,restored.verified); verifyEqual(testCase,localBytes(d.reqFile),beforeBytes);
end

function testLegacyImporterCanBeAdoptedOnlyWithExplicitBase(testCase)
d=testCase.TestData; baseFile=fullfile(d.root,'base.json'); localWrite(baseFile,d.package);
polarionImportSimulinkRequirementsPackage(baseFile,d.reqFile);
set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1'); sid=req.SID; req.Rationale=[req.Rationale newline 'Human note']; save(set);
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile); verifyEqual(testCase,preview.status,'conflict');
package=d.package; package.requirements(2).summary='Updated after legacy import'; localWrite(d.packageFile,package);
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,BasePackageFile=baseFile);
verifyEqual(testCase,preview.status,'ready');
result=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,BasePackageFile=baseFile,Execute=true,ExpectedDigest=preview.expected_digest);
verifyTrue(testCase,result.verified); verifyEqual(testCase,req.SID,sid); verifyEqual(testCase,req.Summary,'Updated after legacy import');
verifyTrue(testCase,endsWith(string(req.Rationale),"Human note"));
end

function testRootPortsAndExplicitDictionaryParametersAreReadOnly(testCase)
d=testCase.TestData; model=d.modelName; new_system(model);
add_block('simulink/Sources/In1',[model '/Temperature'],'OutDataTypeStr','single','PortDimensions','2','Unit','degC','OutMin','-40','OutMax','100');
add_block('simulink/Sinks/Out1',[model '/Command']); add_line(model,'Temperature/1','Command/1');
add_block('simulink/Ports & Subsystems/Subsystem',[model '/Nested']);
modelFile=fullfile(d.root,[model '.slx']); save_system(model,modelFile);
dictionaryFile=fullfile(d.root,'params.sldd'); dictionary=Simulink.data.dictionary.create(dictionaryFile);
section=getSection(dictionary,'Design Data'); parameter=Simulink.Parameter(23.5); parameter.DataType='single'; parameter.Unit='degC'; parameter.Min=-40; parameter.Max=80;
addEntry(section,'TargetTemperature',parameter); saveChanges(dictionary); close(dictionary);
modelBytes=localBytes(modelFile); dictionaryBytes=localBytes(dictionaryFile); manifestFile=fullfile(d.root,'interfaces.json');
result=polarionExportInterfaceManifest(modelFile,manifestFile,IsolatedRoot=d.root,DataDictionaryFile=dictionaryFile,ParameterNames="TargetTemperature");
verifyEqual(testCase,numel(result.ports),2); verifyEqual(testCase,result.ports(1).data_type,'single');
verifyEqual(testCase,numel(result.parameters),1); verifyEqual(testCase,result.parameters(1).value_matlab,'23.5');
verifyFalse(testCase,result.compiled); verifyTrue(testCase,result.source_files_unchanged);
verifyEqual(testCase,localBytes(modelFile),modelBytes); verifyEqual(testCase,localBytes(dictionaryFile),dictionaryBytes);
decoded=jsondecode(fileread(manifestFile)); verifyEqual(testCase,numel(decoded.parameters),1);
verifyError(testCase,@()polarionExportInterfaceManifest(modelFile,IsolatedRoot=tempname),'polarion:IsolatedRootRequired');
verifyError(testCase,@()polarionExportInterfaceManifest(modelFile,IsolatedRoot=fullfile(d.root,'not-root')),'polarion:IsolatedRootRequired');
end

function testDirtyTargetAndIncompletePackageAreRejected(testCase)
d=testCase.TestData; localExecute(d); set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1'); req.Rationale='Unsaved human note';
verifyError(testCase,@()polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile),'polarion:UnsavedRequirements');
verifyEqual(testCase,req.Rationale,'Unsaved human note'); save(set);
package=d.package; package.audit.total_work_items=99; localWrite(d.packageFile,package);
verifyError(testCase,@()polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile),'polarion:IncompletePackage');
end

function testBaseIntegrityAndRecoveryDivergenceAreRejected(testCase)
d=testCase.TestData; localExecute(d);
package=d.package; package.requirements(2).summary='Updated'; localWrite(d.packageFile,package); result=localExecute(d);
set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1'); req.Rationale='Later human edit'; save(set);
verifyError(testCase,@()polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,RecoveryAction="restore_backup",ExpectedDigest=result.expected_digest),'polarion:RecoveryDiverged');
verifyEqual(testCase,req.Rationale,'Later human edit');
setAttribute(req,'PolarionSyncBase','{}'); save(set);
verifyError(testCase,@()polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile),'polarion:BaseIntegrity');
end

function testPendingJournalRequiresExplicitRecovery(testCase)
d=testCase.TestData; result=localExecute(d); root=[d.reqFile '.polarion-sync'];
localWrite(fullfile(root,'pending.json'),struct('digest',result.expected_digest));
verifyError(testCase,@()polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile),'polarion:RecoveryRequired');
inspect=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,RecoveryAction="inspect",ExpectedDigest=result.expected_digest);
verifyEqual(testCase,inspect.status,'desired_content_present');
restored=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,RecoveryAction="restore_backup",ExpectedDigest=result.expected_digest);
verifyTrue(testCase,restored.verified); verifyFalse(testCase,isfile(d.reqFile));
end

function testNativeRichTextClassifierAndComparisonSemantics(testCase)
d=testCase.TestData; set=slreq.new(d.reqFile); req=add(set,'Id','PROBE');
raw=sprintf('before\n<br/>after');
verifyWarning(testCase,@()localSetDescription(req,raw),'Slvnv:slreq:IncompatibleCharForRichEditor');
verifyTrue(testCase,contains(getDescriptionAsText(req),'<br/>'));
[rendered,conversion]=polarionPrepareRequirementsDescription(raw);
verifyTrue(testCase,conversion.wrapped_fragment);
verifyWarningFree(testCase,@()localSetDescription(req,rendered));
verifyFalse(testCase,contains(getDescriptionAsText(req),'<br/>'));
verifyTrue(testCase,contains(getDescriptionAsText(req),'before'));
verifyTrue(testCase,contains(getDescriptionAsText(req),'after'));
comparison=sprintf('Temperature < 20 and Current <= 5\n<br/>Pressure &lt; 10 &amp; ready');
rendered=polarionPrepareRequirementsDescription(comparison);
verifyEqual(testCase,polarionPrepareRequirementsDescription(rendered),rendered);
verifyWarningFree(testCase,@()localSetDescription(req,rendered));
text=getDescriptionAsText(req);
verifyTrue(testCase,contains(text,'Temperature < 20 and Current <= 5'));
verifyTrue(testCase,contains(text,'Pressure < 10 & ready'));
image='<p><img src="data:image/png;base64,AA==" alt="test"/></p>';
verifyEqual(testCase,polarionPrepareRequirementsDescription(image),image);
verifyEqual(testCase,polarionPrepareRequirementsDescription(''), '');
end

function testRenderedSourceKeepsRawBaseAndNoChangeState(testCase)
d=testCase.TestData; package=d.package;
raw=sprintf('text before table\n<table><tr><td>A &lt; 3</td></tr></table>');
package.requirements(2).description_html=raw; localWrite(d.packageFile,package);
verifyWarningFree(testCase,@()localExecute(d));
set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1');
verifyEqual(testCase,req.Description,polarionPrepareRequirementsDescription(raw));
base=jsondecode(getAttribute(req,'PolarionSyncBase')); verifyEqual(testCase,base.Description,raw);
sid=req.SID; close(set); beforeBytes=localBytes(d.reqFile);
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile);
verifyTrue(testCase,all(strcmp({preview.changes.action},'unchanged')));
result=localExecute(d); verifyTrue(testCase,result.reused); verifyEqual(testCase,localBytes(d.reqFile),beforeBytes);
set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1'); verifyEqual(testCase,req.SID,sid);
end

function testOldRawBaseMigrationPreservesSidAndHumanThreeWayEdits(testCase)
d=testCase.TestData; package=d.package; raw=sprintf('prefix\n<ol><li>Original</li></ol>');
package.requirements(2).description_html=raw; localWrite(d.packageFile,package); localExecute(d);
set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1'); sid=req.SID;
% Recreate the pre-adapter persisted representation while keeping its exact
% raw source base/hash. This is a migration fixture, not a base rewrite.
verifyWarning(testCase,@()localSetDescription(req,raw),'Slvnv:slreq:IncompatibleCharForRichEditor');
req.Rationale='Human rationale'; save(set); close(set);
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile);
verifyEmpty(testCase,preview.conflicts); verifyEqual(testCase,preview.changes(strcmp({preview.changes.id},'R-1')).action,'updated');
verifyWarningFree(testCase,@()localExecute(d)); set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1');
verifyEqual(testCase,req.SID,sid); verifyEqual(testCase,req.Rationale,'Human rationale');
req.Description='<p>Human text &lt; 7</p>'; save(set); localExecute(d);
verifyEqual(testCase,req.Description,'<p>Human text &lt; 7</p>');
package.requirements(2).description_html=sprintf('prefix\n<ol><li>Changed source</li></ol>');localWrite(d.packageFile,package);
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile);
verifyEqual(testCase,preview.status,'conflict'); verifyTrue(testCase,any(strcmp({preview.conflicts.field},'Description')));
verifyEqual(testCase,req.Description,'<p>Human text &lt; 7</p>');
end

function testLegacyImporterRendersAndAdoptsExactSourceBase(testCase)
d=testCase.TestData; package=d.package; raw=sprintf('prefix\n<ol><li>Value &lt; 10</li></ol>');
package.requirements(2).description_html=raw; localWrite(d.packageFile,package);
verifyWarningFree(testCase,@()polarionImportSimulinkRequirementsPackage(d.packageFile,d.reqFile));
set=slreq.load(d.reqFile); req=find(set,'Type','Requirement','ID','R-1'); sid=req.SID;
verifyEqual(testCase,req.Description,polarionPrepareRequirementsDescription(raw)); close(set);
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,BasePackageFile=d.packageFile);
verifyEmpty(testCase,preview.conflicts);
result=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,BasePackageFile=d.packageFile,Execute=true,ExpectedDigest=preview.expected_digest);
verifyTrue(testCase,result.verified); set=slreq.load(d.reqFile);req=find(set,'Type','Requirement','ID','R-1');
verifyEqual(testCase,req.SID,sid);base=jsondecode(getAttribute(req,'PolarionSyncBase'));verifyEqual(testCase,base.Description,raw);
end

function localSetDescription(req,value)
req.Description=value;
end

function result=localExecute(d)
preview=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile);
assert(strcmp(preview.status,'ready'),'Preview is not ready.');
result=polarionSyncSimulinkRequirementsPackage(d.packageFile,d.reqFile,Execute=true,ExpectedDigest=preview.expected_digest);
end
function package=localPackage()
template=struct('id','','summary','','description_html','<p>Original description</p>','requirement_type','Functional', ...
    'parent_id','','polarion_type','softwarerequirement','status','approved','outline_number','','updated','2026-11-03','source_uri','https://example.test/requirement');
items=repmat(template,1,4); ids={'H-1','R-1','R-2','H-2'};
for i=1:4, items(i).id=ids{i}; items(i).summary=['Summary ' ids{i}]; end
items(1).requirement_type='Container'; items(4).requirement_type='Container'; items(2).parent_id='H-1'; items(3).parent_id='H-1';
package=struct('schema_version','1.0','source',struct('project_id','P','document_location','D/SWR','source_revision','baseline','baseline_revision','100'), ...
    'requirements',items,'audit',struct('total_work_items',4,'unresolved_inline_assets',[]));
end
function localWrite(path,data)
fid=fopen(path,'w','n','UTF-8'); cleanup=onCleanup(@()fclose(fid));
fwrite(fid,unicode2native(jsonencode(data),'UTF-8'),'uint8');
end
function bytes=localBytes(path)
fid=fopen(path,'rb'); cleanup=onCleanup(@()fclose(fid));
bytes=fread(fid,Inf,'*uint8');
end
