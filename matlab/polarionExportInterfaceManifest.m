function manifest = polarionExportInterfaceManifest(modelFile, outputFile, options)
%POLARIONEXPORTINTERFACEMANIFEST Read declared root ports and named parameters.
% No compilation, expression evaluation, save_system, dictionary save or path
% modification is performed. IsolatedRoot is an explicit scope boundary.
arguments
    modelFile (1,1) string
    outputFile (1,1) string = ""
    options.IsolatedRoot (1,1) string = ""
    options.DataDictionaryFile (1,1) string = ""
    options.ParameterNames (:,1) string = strings(0,1)
end
if options.IsolatedRoot=="" || ~java.io.File(char(options.IsolatedRoot)).isAbsolute()
    error('polarion:IsolatedRootRequired','Supply an explicit absolute IsolatedRoot.');
end
root=localRealPath(options.IsolatedRoot);
if ~isfolder(root), error('polarion:IsolatedRootRequired','IsolatedRoot must exist.'); end
modelPath=localScoped(modelFile,root);
[~,modelName,extension]=fileparts(modelPath);
if ~ismember(lower(string(extension)),[".slx",".mdl"]) || ~isfile(modelPath)
    error('polarion:ModelMissing','Expected an existing isolated SLX/MDL model.');
end
modelHash=localHash(modelPath); loaded=bdIsLoaded(modelName);
if loaded
    if ~strcmpi(localCanonical(get_param(modelName,'FileName')),modelPath)
        error('polarion:ModelNameCollision','A different model with the same name is loaded.');
    end
    if strcmp(get_param(modelName,'Dirty'),'on'), error('polarion:UnsavedModel','Save or discard model edits before export.'); end
else
    load_system(modelPath);
end
modelCleanup=onCleanup(@()localCloseModel(modelName,loaded));
ports=struct('name',{},'direction',{},'port',{},'block_path',{},'sid',{},'data_type',{},'dimensions',{},'unit',{},'minimum',{},'maximum',{},'default_value',{},'sample_time',{});
for type=["Inport","Outport"]
    blocks=find_system(modelName,'SearchDepth',1,'LookUnderMasks','none','FollowLinks','off','BlockType',char(type));
    numbers=cellfun(@(block)str2double(get_param(block,'Port')),blocks); [~,order]=sort(numbers); blocks=blocks(order);
    for i=1:numel(blocks)
        block=blocks{i}; direction='input'; if type=="Outport", direction='output'; end
        row=struct('name',get_param(block,'Name'),'direction',direction,'port',str2double(get_param(block,'Port')), ...
            'block_path',block,'sid',Simulink.ID.getSID(block),'data_type',localParam(block,'OutDataTypeStr'), ...
            'dimensions',localParam(block,'PortDimensions'),'unit',localParam(block,'Unit'), ...
            'minimum',localParam(block,'OutMin'),'maximum',localParam(block,'OutMax'), ...
            'default_value',localParam(block,'InitialOutput'),'sample_time',localParam(block,'SampleTime'));
        ports(end+1)=row; %#ok<AGROW>
    end
end
parameters=struct('name',{},'class',{},'data_type',{},'unit',{},'minimum',{},'maximum',{},'value_matlab',{},'dimensions',{},'storage_class',{},'dictionary',{});
dictionaryPath=''; dictionaryHash='';
if options.DataDictionaryFile~=""
    dictionaryPath=localScoped(options.DataDictionaryFile,root);
    if ~isfile(dictionaryPath), error('polarion:DictionaryMissing','Explicit dictionary was not found.'); end
    dictionaryHash=localHash(dictionaryPath);
    prior=string(Simulink.data.dictionary.getOpenDictionaryPaths());
    alreadyOpen=any(strcmpi(prior,dictionaryPath));
    dictionary=Simulink.data.dictionary.open(dictionaryPath);
    dictionaryCleanup=onCleanup(@()localCloseDictionary(dictionary,alreadyOpen));
    if dictionary.HasUnsavedChanges, error('polarion:UnsavedDictionary','Dictionary has unsaved changes; export refused.'); end
    section=getSection(dictionary,'Design Data'); names=unique(options.ParameterNames,'stable');
    for i=1:numel(names)
        entry=getEntry(section,char(names(i)));
        [~,sourceName,sourceExtension]=fileparts(entry.DataSource);
        [~,expectedName,expectedExtension]=fileparts(dictionaryPath);
        if ~strcmpi([sourceName sourceExtension],[expectedName expectedExtension])
            error('polarion:ReferencedDictionary','Named entry is owned by a referenced dictionary; specify that dictionary explicitly.');
        end
        value=getValue(entry);
        if ~isa(value,'Simulink.Parameter')
            error('polarion:NotParameter','Named dictionary entry is not a Simulink.Parameter: %s',names(i));
        end
        if ~(isnumeric(value.Value) || islogical(value.Value))
            error('polarion:UnsupportedParameterValue','Only declared numeric/logical parameter values are exported: %s',names(i));
        end
        row=struct('name',char(names(i)),'class',class(value),'data_type',value.DataType,'unit',value.Unit, ...
            'minimum',mat2str(value.Min),'maximum',mat2str(value.Max),'value_matlab',mat2str(value.Value,17), ...
            'dimensions',size(value.Value),'storage_class',value.CoderInfo.StorageClass,'dictionary',dictionaryPath);
        parameters(end+1)=row; %#ok<AGROW>
    end
    if dictionary.HasUnsavedChanges || ~strcmp(localHash(dictionaryPath),dictionaryHash)
        error('polarion:DictionaryChanged','Dictionary changed during read-only export.');
    end
elseif ~isempty(options.ParameterNames)
    error('polarion:DictionaryRequired','ParameterNames require an explicit DataDictionaryFile.');
end
if strcmp(get_param(modelName,'Dirty'),'on') || ~strcmp(localHash(modelPath),modelHash)
    error('polarion:ModelChanged','Model changed during read-only export (including load callbacks).');
end
manifest=struct('schema_version','1.0','kind','polarion_model_interface','model_file',modelPath,'model_sha256',modelHash, ...
    'dictionary_file',dictionaryPath,'dictionary_sha256',dictionaryHash,'ports',ports,'parameters',parameters, ...
    'matlab_release',version('-release'),'scope','root_inports_outports_and_explicit_named_dictionary_parameters', ...
    'compiled',false,'expressions_evaluated',false,'source_files_unchanged',true);
if outputFile~=""
    destination=localScoped(outputFile,root);
    if strcmpi(destination,modelPath) || strcmpi(destination,dictionaryPath), error('polarion:OutputCollision','Output cannot overwrite source artifacts.'); end
    [folder,~,ext]=fileparts(destination);
    if ~isfolder(folder) || ~strcmpi(ext,'.json'), error('polarion:OutputPath','Output must be JSON in an existing isolated directory.'); end
    encoded=manifest; encoded.ports=num2cell(ports); encoded.parameters=num2cell(parameters);
    temporary=[destination '.' char(java.util.UUID.randomUUID()) '.tmp']; fid=fopen(temporary,'w','n','UTF-8');
    if fid<0, error('polarion:OutputWrite','Could not open manifest output.'); end
    try
        fwrite(fid,unicode2native(jsonencode(encoded),'UTF-8'),'uint8'); fclose(fid); fid=-1;
        movefile(temporary,destination,'f');
    catch cause
        if fid>=0, fclose(fid); end
        if isfile(temporary), delete(temporary); end
        rethrow(cause);
    end
end
end
function value=localParam(block,name)
parameters=get_param(block,'ObjectParameters');
if isfield(parameters,name), value=get_param(block,name); else, value=''; end
end
function path=localScoped(input,root)
if ~java.io.File(char(input)).isAbsolute(), error('polarion:AbsolutePathRequired','Explicit absolute paths are required.'); end
file=java.io.File(char(input));
if file.exists(), path=localRealPath(input);
else
    path=fullfile(localRealPath(char(file.getParent())),char(file.getName()));
end
if ~startsWith(lower(string(path)),lower(string([root filesep])))
    error('polarion:OutsideIsolatedRoot','Artifact path leaves IsolatedRoot.');
end
end
function path=localCanonical(input), path=char(java.io.File(char(input)).getCanonicalPath()); end
function path=localRealPath(input)
file=java.io.File(char(input));
if ~file.exists(), path=localCanonical(input); return; end
native=file.toPath(); resolved=native.toRealPath(javaArray('java.nio.file.LinkOption',0)); path=char(resolved.toString());
end
function hash=localHash(path)
fid=fopen(path,'rb'); if fid<0, error('polarion:ReadFailed','Cannot read source file.'); end
cleanup=onCleanup(@()fclose(fid));
bytes=fread(fid,Inf,'*uint8'); md=java.security.MessageDigest.getInstance('SHA-256'); md.update(typecast(bytes,'int8'));
hash=lower(reshape(dec2hex(typecast(md.digest(),'uint8'),2)',1,[]));
end
function localCloseModel(name,alreadyLoaded), if ~alreadyLoaded && bdIsLoaded(name), close_system(name,0); end, end
function localCloseDictionary(dictionary,alreadyOpen), if ~alreadyOpen, close(dictionary); end, end
