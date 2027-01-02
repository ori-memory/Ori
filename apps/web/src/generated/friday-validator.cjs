"use strict";
module.exports = validate10;
module.exports.default = validate10;
const schema11 = {"$defs":{"DownloadArtifact":{"additionalProperties":false,"properties":{"data":{"title":"Data","type":"string"},"name":{"title":"Name","type":"string"}},"required":["name","data"],"title":"DownloadArtifact","type":"object"},"FridayActivity":{"additionalProperties":false,"properties":{"approval_id":{"format":"uuid","title":"Approval Id","type":"string"},"duration_ms":{"anyOf":[{"minimum":0,"type":"integer"},{"type":"null"}],"default":null,"title":"Duration Ms"},"kind":{"const":"activity","default":"activity","title":"Kind","type":"string"},"label":{"title":"Label","type":"string"},"status":{"enum":["started","completed","failed","skipped"],"title":"Status","type":"string"}},"required":["approval_id","label","status"],"title":"FridayActivity","type":"object"},"FridayStreamEvent":{"additionalProperties":false,"properties":{"kind":{"enum":["audio","input_text","output_text","interrupted","turn_complete","ending","ready","error","resumed","quota","audio_idle","stopped"],"title":"Kind","type":"string"},"value":{"default":"","title":"Value","type":"string"}},"required":["kind"],"title":"FridayStreamEvent","type":"object"},"FridayTiming":{"additionalProperties":false,"properties":{"kind":{"const":"timing","default":"timing","title":"Kind","type":"string"},"metric":{"enum":["speech_to_proposal","speech_to_audio","speech_to_action","approval_to_result","interrupt_signal"],"title":"Metric","type":"string"},"milliseconds":{"minimum":0,"title":"Milliseconds","type":"integer"}},"required":["metric","milliseconds"],"title":"FridayTiming","type":"object"},"FridayToolOutcome":{"additionalProperties":false,"properties":{"approval_id":{"format":"uuid","title":"Approval Id","type":"string"},"detail":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Detail"},"download":{"anyOf":[{"$ref":"#/$defs/DownloadArtifact"},{"type":"null"}],"default":null},"kind":{"const":"outcome","default":"outcome","title":"Kind","type":"string"},"record_id":{"anyOf":[{"format":"uuid","type":"string"},{"type":"null"}],"default":null,"title":"Record Id"},"status":{"enum":["completed","declined","expired","failed","review_requested","queued"],"title":"Status","type":"string"}},"required":["approval_id","status"],"title":"FridayToolOutcome","type":"object"},"FridayToolPreview":{"additionalProperties":false,"properties":{"approval_id":{"format":"uuid","title":"Approval Id","type":"string"},"command":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Command"},"file":{"anyOf":[{"$ref":"#/$defs/SaveFile"},{"type":"null"}],"default":null},"kind":{"const":"proposal","default":"proposal","title":"Kind","type":"string"},"summary":{"title":"Summary","type":"string"},"tool":{"enum":["workspace_command","workspace_tasks","browser_open","desktop_launch","create_record","remember","save_file","project_folder","assisted_work","recall_memory","export_document","computer_plan","guide_followup","background_research"],"title":"Tool","type":"string"},"url":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Url"}},"required":["approval_id","tool","summary"],"title":"FridayToolPreview","type":"object"},"SaveFile":{"additionalProperties":false,"properties":{"content":{"maxLength":8192,"minLength":1,"title":"Content","type":"string"},"name":{"pattern":"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}\\.(txt|md)$","title":"Name","type":"string"}},"required":["name","content"],"title":"SaveFile","type":"object"}},"oneOf":[{"$ref":"#/$defs/FridayToolPreview"},{"$ref":"#/$defs/FridayToolOutcome"},{"$ref":"#/$defs/FridayStreamEvent"},{"$ref":"#/$defs/FridayActivity"},{"$ref":"#/$defs/FridayTiming"}]};
const schema16 = {"additionalProperties":false,"properties":{"kind":{"enum":["audio","input_text","output_text","interrupted","turn_complete","ending","ready","error","resumed","quota","audio_idle","stopped"],"title":"Kind","type":"string"},"value":{"default":"","title":"Value","type":"string"}},"required":["kind"],"title":"FridayStreamEvent","type":"object"};
const schema17 = {"additionalProperties":false,"properties":{"approval_id":{"format":"uuid","title":"Approval Id","type":"string"},"duration_ms":{"anyOf":[{"minimum":0,"type":"integer"},{"type":"null"}],"default":null,"title":"Duration Ms"},"kind":{"const":"activity","default":"activity","title":"Kind","type":"string"},"label":{"title":"Label","type":"string"},"status":{"enum":["started","completed","failed","skipped"],"title":"Status","type":"string"}},"required":["approval_id","label","status"],"title":"FridayActivity","type":"object"};
const schema18 = {"additionalProperties":false,"properties":{"kind":{"const":"timing","default":"timing","title":"Kind","type":"string"},"metric":{"enum":["speech_to_proposal","speech_to_audio","speech_to_action","approval_to_result","interrupt_signal"],"title":"Metric","type":"string"},"milliseconds":{"minimum":0,"title":"Milliseconds","type":"integer"}},"required":["metric","milliseconds"],"title":"FridayTiming","type":"object"};
const schema12 = {"additionalProperties":false,"properties":{"approval_id":{"format":"uuid","title":"Approval Id","type":"string"},"command":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Command"},"file":{"anyOf":[{"$ref":"#/$defs/SaveFile"},{"type":"null"}],"default":null},"kind":{"const":"proposal","default":"proposal","title":"Kind","type":"string"},"summary":{"title":"Summary","type":"string"},"tool":{"enum":["workspace_command","workspace_tasks","browser_open","desktop_launch","create_record","remember","save_file","project_folder","assisted_work","recall_memory","export_document","computer_plan","guide_followup","background_research"],"title":"Tool","type":"string"},"url":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Url"}},"required":["approval_id","tool","summary"],"title":"FridayToolPreview","type":"object"};
const schema13 = {"additionalProperties":false,"properties":{"content":{"maxLength":8192,"minLength":1,"title":"Content","type":"string"},"name":{"pattern":"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}\\.(txt|md)$","title":"Name","type":"string"}},"required":["name","content"],"title":"SaveFile","type":"object"};
const formats0 = /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const func2 = require("ajv/dist/runtime/ucs2length").default;
const pattern0 = new RegExp("^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}\\.(txt|md)$", "u");

function validate11(data, {instancePath="", parentData, parentDataProperty, rootData=data}={}){
let vErrors = null;
let errors = 0;
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if((((data.approval_id === undefined) && (missing0 = "approval_id")) || ((data.tool === undefined) && (missing0 = "tool"))) || ((data.summary === undefined) && (missing0 = "summary"))){
validate11.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs1 = errors;
for(const key0 in data){
if(!(((((((key0 === "approval_id") || (key0 === "command")) || (key0 === "file")) || (key0 === "kind")) || (key0 === "summary")) || (key0 === "tool")) || (key0 === "url"))){
validate11.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs1 === errors){
if(data.approval_id !== undefined){
let data0 = data.approval_id;
const _errs2 = errors;
if(errors === _errs2){
if(errors === _errs2){
if(typeof data0 === "string"){
if(!(formats0.test(data0))){
validate11.errors = [{instancePath:instancePath+"/approval_id",schemaPath:"#/properties/approval_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate11.errors = [{instancePath:instancePath+"/approval_id",schemaPath:"#/properties/approval_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs2 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.command !== undefined){
let data1 = data.command;
const _errs4 = errors;
const _errs5 = errors;
let valid1 = false;
const _errs6 = errors;
if(typeof data1 !== "string"){
const err0 = {instancePath:instancePath+"/command",schemaPath:"#/properties/command/anyOf/0/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err0];
}
else {
vErrors.push(err0);
}
errors++;
}
var _valid0 = _errs6 === errors;
valid1 = valid1 || _valid0;
if(!valid1){
const _errs8 = errors;
if(data1 !== null){
const err1 = {instancePath:instancePath+"/command",schemaPath:"#/properties/command/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err1];
}
else {
vErrors.push(err1);
}
errors++;
}
var _valid0 = _errs8 === errors;
valid1 = valid1 || _valid0;
}
if(!valid1){
const err2 = {instancePath:instancePath+"/command",schemaPath:"#/properties/command/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err2];
}
else {
vErrors.push(err2);
}
errors++;
validate11.errors = vErrors;
return false;
}
else {
errors = _errs5;
if(vErrors !== null){
if(_errs5){
vErrors.length = _errs5;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs4 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.file !== undefined){
let data2 = data.file;
const _errs10 = errors;
const _errs11 = errors;
let valid2 = false;
const _errs12 = errors;
const _errs13 = errors;
if(errors === _errs13){
if(data2 && typeof data2 == "object" && !Array.isArray(data2)){
let missing1;
if(((data2.name === undefined) && (missing1 = "name")) || ((data2.content === undefined) && (missing1 = "content"))){
const err3 = {instancePath:instancePath+"/file",schemaPath:"#/$defs/SaveFile/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"};
if(vErrors === null){
vErrors = [err3];
}
else {
vErrors.push(err3);
}
errors++;
}
else {
const _errs15 = errors;
for(const key1 in data2){
if(!((key1 === "content") || (key1 === "name"))){
const err4 = {instancePath:instancePath+"/file",schemaPath:"#/$defs/SaveFile/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key1},message:"must NOT have additional properties"};
if(vErrors === null){
vErrors = [err4];
}
else {
vErrors.push(err4);
}
errors++;
break;
}
}
if(_errs15 === errors){
if(data2.content !== undefined){
let data3 = data2.content;
const _errs16 = errors;
if(errors === _errs16){
if(typeof data3 === "string"){
if(func2(data3) > 8192){
const err5 = {instancePath:instancePath+"/file/content",schemaPath:"#/$defs/SaveFile/properties/content/maxLength",keyword:"maxLength",params:{limit: 8192},message:"must NOT have more than 8192 characters"};
if(vErrors === null){
vErrors = [err5];
}
else {
vErrors.push(err5);
}
errors++;
}
else {
if(func2(data3) < 1){
const err6 = {instancePath:instancePath+"/file/content",schemaPath:"#/$defs/SaveFile/properties/content/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"};
if(vErrors === null){
vErrors = [err6];
}
else {
vErrors.push(err6);
}
errors++;
}
}
}
else {
const err7 = {instancePath:instancePath+"/file/content",schemaPath:"#/$defs/SaveFile/properties/content/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err7];
}
else {
vErrors.push(err7);
}
errors++;
}
}
var valid4 = _errs16 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data2.name !== undefined){
let data4 = data2.name;
const _errs18 = errors;
if(errors === _errs18){
if(typeof data4 === "string"){
if(!pattern0.test(data4)){
const err8 = {instancePath:instancePath+"/file/name",schemaPath:"#/$defs/SaveFile/properties/name/pattern",keyword:"pattern",params:{pattern: "^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}\\.(txt|md)$"},message:"must match pattern \""+"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}\\.(txt|md)$"+"\""};
if(vErrors === null){
vErrors = [err8];
}
else {
vErrors.push(err8);
}
errors++;
}
}
else {
const err9 = {instancePath:instancePath+"/file/name",schemaPath:"#/$defs/SaveFile/properties/name/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err9];
}
else {
vErrors.push(err9);
}
errors++;
}
}
var valid4 = _errs18 === errors;
}
else {
var valid4 = true;
}
}
}
}
}
else {
const err10 = {instancePath:instancePath+"/file",schemaPath:"#/$defs/SaveFile/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err10];
}
else {
vErrors.push(err10);
}
errors++;
}
}
var _valid1 = _errs12 === errors;
valid2 = valid2 || _valid1;
if(!valid2){
const _errs20 = errors;
if(data2 !== null){
const err11 = {instancePath:instancePath+"/file",schemaPath:"#/properties/file/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err11];
}
else {
vErrors.push(err11);
}
errors++;
}
var _valid1 = _errs20 === errors;
valid2 = valid2 || _valid1;
}
if(!valid2){
const err12 = {instancePath:instancePath+"/file",schemaPath:"#/properties/file/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err12];
}
else {
vErrors.push(err12);
}
errors++;
validate11.errors = vErrors;
return false;
}
else {
errors = _errs11;
if(vErrors !== null){
if(_errs11){
vErrors.length = _errs11;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs10 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.kind !== undefined){
let data5 = data.kind;
const _errs22 = errors;
if(typeof data5 !== "string"){
validate11.errors = [{instancePath:instancePath+"/kind",schemaPath:"#/properties/kind/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
if("proposal" !== data5){
validate11.errors = [{instancePath:instancePath+"/kind",schemaPath:"#/properties/kind/const",keyword:"const",params:{allowedValue: "proposal"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs22 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.summary !== undefined){
const _errs24 = errors;
if(typeof data.summary !== "string"){
validate11.errors = [{instancePath:instancePath+"/summary",schemaPath:"#/properties/summary/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
var valid0 = _errs24 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.tool !== undefined){
let data7 = data.tool;
const _errs26 = errors;
if(typeof data7 !== "string"){
validate11.errors = [{instancePath:instancePath+"/tool",schemaPath:"#/properties/tool/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
if(!((((((((((((((data7 === "workspace_command") || (data7 === "workspace_tasks")) || (data7 === "browser_open")) || (data7 === "desktop_launch")) || (data7 === "create_record")) || (data7 === "remember")) || (data7 === "save_file")) || (data7 === "project_folder")) || (data7 === "assisted_work")) || (data7 === "recall_memory")) || (data7 === "export_document")) || (data7 === "computer_plan")) || (data7 === "guide_followup")) || (data7 === "background_research"))){
validate11.errors = [{instancePath:instancePath+"/tool",schemaPath:"#/properties/tool/enum",keyword:"enum",params:{allowedValues: schema12.properties.tool.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs26 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.url !== undefined){
let data8 = data.url;
const _errs28 = errors;
const _errs29 = errors;
let valid5 = false;
const _errs30 = errors;
if(typeof data8 !== "string"){
const err13 = {instancePath:instancePath+"/url",schemaPath:"#/properties/url/anyOf/0/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err13];
}
else {
vErrors.push(err13);
}
errors++;
}
var _valid2 = _errs30 === errors;
valid5 = valid5 || _valid2;
if(!valid5){
const _errs32 = errors;
if(data8 !== null){
const err14 = {instancePath:instancePath+"/url",schemaPath:"#/properties/url/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err14];
}
else {
vErrors.push(err14);
}
errors++;
}
var _valid2 = _errs32 === errors;
valid5 = valid5 || _valid2;
}
if(!valid5){
const err15 = {instancePath:instancePath+"/url",schemaPath:"#/properties/url/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err15];
}
else {
vErrors.push(err15);
}
errors++;
validate11.errors = vErrors;
return false;
}
else {
errors = _errs29;
if(vErrors !== null){
if(_errs29){
vErrors.length = _errs29;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs28 === errors;
}
else {
var valid0 = true;
}
}
}
}
}
}
}
}
}
}
else {
validate11.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate11.errors = vErrors;
return errors === 0;
}

const schema14 = {"additionalProperties":false,"properties":{"approval_id":{"format":"uuid","title":"Approval Id","type":"string"},"detail":{"anyOf":[{"type":"string"},{"type":"null"}],"default":null,"title":"Detail"},"download":{"anyOf":[{"$ref":"#/$defs/DownloadArtifact"},{"type":"null"}],"default":null},"kind":{"const":"outcome","default":"outcome","title":"Kind","type":"string"},"record_id":{"anyOf":[{"format":"uuid","type":"string"},{"type":"null"}],"default":null,"title":"Record Id"},"status":{"enum":["completed","declined","expired","failed","review_requested","queued"],"title":"Status","type":"string"}},"required":["approval_id","status"],"title":"FridayToolOutcome","type":"object"};
const schema15 = {"additionalProperties":false,"properties":{"data":{"title":"Data","type":"string"},"name":{"title":"Name","type":"string"}},"required":["name","data"],"title":"DownloadArtifact","type":"object"};

function validate13(data, {instancePath="", parentData, parentDataProperty, rootData=data}={}){
let vErrors = null;
let errors = 0;
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if(((data.approval_id === undefined) && (missing0 = "approval_id")) || ((data.status === undefined) && (missing0 = "status"))){
validate13.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs1 = errors;
for(const key0 in data){
if(!((((((key0 === "approval_id") || (key0 === "detail")) || (key0 === "download")) || (key0 === "kind")) || (key0 === "record_id")) || (key0 === "status"))){
validate13.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs1 === errors){
if(data.approval_id !== undefined){
let data0 = data.approval_id;
const _errs2 = errors;
if(errors === _errs2){
if(errors === _errs2){
if(typeof data0 === "string"){
if(!(formats0.test(data0))){
validate13.errors = [{instancePath:instancePath+"/approval_id",schemaPath:"#/properties/approval_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate13.errors = [{instancePath:instancePath+"/approval_id",schemaPath:"#/properties/approval_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs2 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.detail !== undefined){
let data1 = data.detail;
const _errs4 = errors;
const _errs5 = errors;
let valid1 = false;
const _errs6 = errors;
if(typeof data1 !== "string"){
const err0 = {instancePath:instancePath+"/detail",schemaPath:"#/properties/detail/anyOf/0/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err0];
}
else {
vErrors.push(err0);
}
errors++;
}
var _valid0 = _errs6 === errors;
valid1 = valid1 || _valid0;
if(!valid1){
const _errs8 = errors;
if(data1 !== null){
const err1 = {instancePath:instancePath+"/detail",schemaPath:"#/properties/detail/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err1];
}
else {
vErrors.push(err1);
}
errors++;
}
var _valid0 = _errs8 === errors;
valid1 = valid1 || _valid0;
}
if(!valid1){
const err2 = {instancePath:instancePath+"/detail",schemaPath:"#/properties/detail/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err2];
}
else {
vErrors.push(err2);
}
errors++;
validate13.errors = vErrors;
return false;
}
else {
errors = _errs5;
if(vErrors !== null){
if(_errs5){
vErrors.length = _errs5;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs4 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.download !== undefined){
let data2 = data.download;
const _errs10 = errors;
const _errs11 = errors;
let valid2 = false;
const _errs12 = errors;
const _errs13 = errors;
if(errors === _errs13){
if(data2 && typeof data2 == "object" && !Array.isArray(data2)){
let missing1;
if(((data2.name === undefined) && (missing1 = "name")) || ((data2.data === undefined) && (missing1 = "data"))){
const err3 = {instancePath:instancePath+"/download",schemaPath:"#/$defs/DownloadArtifact/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"};
if(vErrors === null){
vErrors = [err3];
}
else {
vErrors.push(err3);
}
errors++;
}
else {
const _errs15 = errors;
for(const key1 in data2){
if(!((key1 === "data") || (key1 === "name"))){
const err4 = {instancePath:instancePath+"/download",schemaPath:"#/$defs/DownloadArtifact/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key1},message:"must NOT have additional properties"};
if(vErrors === null){
vErrors = [err4];
}
else {
vErrors.push(err4);
}
errors++;
break;
}
}
if(_errs15 === errors){
if(data2.data !== undefined){
const _errs16 = errors;
if(typeof data2.data !== "string"){
const err5 = {instancePath:instancePath+"/download/data",schemaPath:"#/$defs/DownloadArtifact/properties/data/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err5];
}
else {
vErrors.push(err5);
}
errors++;
}
var valid4 = _errs16 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data2.name !== undefined){
const _errs18 = errors;
if(typeof data2.name !== "string"){
const err6 = {instancePath:instancePath+"/download/name",schemaPath:"#/$defs/DownloadArtifact/properties/name/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err6];
}
else {
vErrors.push(err6);
}
errors++;
}
var valid4 = _errs18 === errors;
}
else {
var valid4 = true;
}
}
}
}
}
else {
const err7 = {instancePath:instancePath+"/download",schemaPath:"#/$defs/DownloadArtifact/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err7];
}
else {
vErrors.push(err7);
}
errors++;
}
}
var _valid1 = _errs12 === errors;
valid2 = valid2 || _valid1;
if(!valid2){
const _errs20 = errors;
if(data2 !== null){
const err8 = {instancePath:instancePath+"/download",schemaPath:"#/properties/download/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err8];
}
else {
vErrors.push(err8);
}
errors++;
}
var _valid1 = _errs20 === errors;
valid2 = valid2 || _valid1;
}
if(!valid2){
const err9 = {instancePath:instancePath+"/download",schemaPath:"#/properties/download/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err9];
}
else {
vErrors.push(err9);
}
errors++;
validate13.errors = vErrors;
return false;
}
else {
errors = _errs11;
if(vErrors !== null){
if(_errs11){
vErrors.length = _errs11;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs10 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.kind !== undefined){
let data5 = data.kind;
const _errs22 = errors;
if(typeof data5 !== "string"){
validate13.errors = [{instancePath:instancePath+"/kind",schemaPath:"#/properties/kind/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
if("outcome" !== data5){
validate13.errors = [{instancePath:instancePath+"/kind",schemaPath:"#/properties/kind/const",keyword:"const",params:{allowedValue: "outcome"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs22 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.record_id !== undefined){
let data6 = data.record_id;
const _errs24 = errors;
const _errs25 = errors;
let valid5 = false;
const _errs26 = errors;
if(errors === _errs26){
if(errors === _errs26){
if(typeof data6 === "string"){
if(!(formats0.test(data6))){
const err10 = {instancePath:instancePath+"/record_id",schemaPath:"#/properties/record_id/anyOf/0/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""};
if(vErrors === null){
vErrors = [err10];
}
else {
vErrors.push(err10);
}
errors++;
}
}
else {
const err11 = {instancePath:instancePath+"/record_id",schemaPath:"#/properties/record_id/anyOf/0/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err11];
}
else {
vErrors.push(err11);
}
errors++;
}
}
}
var _valid2 = _errs26 === errors;
valid5 = valid5 || _valid2;
if(!valid5){
const _errs28 = errors;
if(data6 !== null){
const err12 = {instancePath:instancePath+"/record_id",schemaPath:"#/properties/record_id/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err12];
}
else {
vErrors.push(err12);
}
errors++;
}
var _valid2 = _errs28 === errors;
valid5 = valid5 || _valid2;
}
if(!valid5){
const err13 = {instancePath:instancePath+"/record_id",schemaPath:"#/properties/record_id/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err13];
}
else {
vErrors.push(err13);
}
errors++;
validate13.errors = vErrors;
return false;
}
else {
errors = _errs25;
if(vErrors !== null){
if(_errs25){
vErrors.length = _errs25;
}
else {
vErrors = null;
}
}
}
var valid0 = _errs24 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.status !== undefined){
let data7 = data.status;
const _errs30 = errors;
if(typeof data7 !== "string"){
validate13.errors = [{instancePath:instancePath+"/status",schemaPath:"#/properties/status/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
if(!((((((data7 === "completed") || (data7 === "declined")) || (data7 === "expired")) || (data7 === "failed")) || (data7 === "review_requested")) || (data7 === "queued"))){
validate13.errors = [{instancePath:instancePath+"/status",schemaPath:"#/properties/status/enum",keyword:"enum",params:{allowedValues: schema14.properties.status.enum},message:"must be equal to one of the allowed values"}];
return false;
}
var valid0 = _errs30 === errors;
}
else {
var valid0 = true;
}
}
}
}
}
}
}
}
}
else {
validate13.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate13.errors = vErrors;
return errors === 0;
}


function validate10(data, {instancePath="", parentData, parentDataProperty, rootData=data}={}){
let vErrors = null;
let errors = 0;
const _errs0 = errors;
let valid0 = false;
let passing0 = null;
const _errs1 = errors;
if(!(validate11(data, {instancePath,parentData,parentDataProperty,rootData}))){
vErrors = vErrors === null ? validate11.errors : vErrors.concat(validate11.errors);
errors = vErrors.length;
}
var _valid0 = _errs1 === errors;
if(_valid0){
valid0 = true;
passing0 = 0;
}
const _errs2 = errors;
if(!(validate13(data, {instancePath,parentData,parentDataProperty,rootData}))){
vErrors = vErrors === null ? validate13.errors : vErrors.concat(validate13.errors);
errors = vErrors.length;
}
var _valid0 = _errs2 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 1];
}
else {
if(_valid0){
valid0 = true;
passing0 = 1;
}
const _errs3 = errors;
const _errs4 = errors;
if(errors === _errs4){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if((data.kind === undefined) && (missing0 = "kind")){
const err0 = {instancePath,schemaPath:"#/$defs/FridayStreamEvent/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"};
if(vErrors === null){
vErrors = [err0];
}
else {
vErrors.push(err0);
}
errors++;
}
else {
const _errs6 = errors;
for(const key0 in data){
if(!((key0 === "kind") || (key0 === "value"))){
const err1 = {instancePath,schemaPath:"#/$defs/FridayStreamEvent/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"};
if(vErrors === null){
vErrors = [err1];
}
else {
vErrors.push(err1);
}
errors++;
break;
}
}
if(_errs6 === errors){
if(data.kind !== undefined){
let data0 = data.kind;
const _errs7 = errors;
if(typeof data0 !== "string"){
const err2 = {instancePath:instancePath+"/kind",schemaPath:"#/$defs/FridayStreamEvent/properties/kind/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err2];
}
else {
vErrors.push(err2);
}
errors++;
}
if(!((((((((((((data0 === "audio") || (data0 === "input_text")) || (data0 === "output_text")) || (data0 === "interrupted")) || (data0 === "turn_complete")) || (data0 === "ending")) || (data0 === "ready")) || (data0 === "error")) || (data0 === "resumed")) || (data0 === "quota")) || (data0 === "audio_idle")) || (data0 === "stopped"))){
const err3 = {instancePath:instancePath+"/kind",schemaPath:"#/$defs/FridayStreamEvent/properties/kind/enum",keyword:"enum",params:{allowedValues: schema16.properties.kind.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err3];
}
else {
vErrors.push(err3);
}
errors++;
}
var valid2 = _errs7 === errors;
}
else {
var valid2 = true;
}
if(valid2){
if(data.value !== undefined){
const _errs9 = errors;
if(typeof data.value !== "string"){
const err4 = {instancePath:instancePath+"/value",schemaPath:"#/$defs/FridayStreamEvent/properties/value/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err4];
}
else {
vErrors.push(err4);
}
errors++;
}
var valid2 = _errs9 === errors;
}
else {
var valid2 = true;
}
}
}
}
}
else {
const err5 = {instancePath,schemaPath:"#/$defs/FridayStreamEvent/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err5];
}
else {
vErrors.push(err5);
}
errors++;
}
}
var _valid0 = _errs3 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 2];
}
else {
if(_valid0){
valid0 = true;
passing0 = 2;
}
const _errs11 = errors;
const _errs12 = errors;
if(errors === _errs12){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing1;
if((((data.approval_id === undefined) && (missing1 = "approval_id")) || ((data.label === undefined) && (missing1 = "label"))) || ((data.status === undefined) && (missing1 = "status"))){
const err6 = {instancePath,schemaPath:"#/$defs/FridayActivity/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"};
if(vErrors === null){
vErrors = [err6];
}
else {
vErrors.push(err6);
}
errors++;
}
else {
const _errs14 = errors;
for(const key1 in data){
if(!(((((key1 === "approval_id") || (key1 === "duration_ms")) || (key1 === "kind")) || (key1 === "label")) || (key1 === "status"))){
const err7 = {instancePath,schemaPath:"#/$defs/FridayActivity/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key1},message:"must NOT have additional properties"};
if(vErrors === null){
vErrors = [err7];
}
else {
vErrors.push(err7);
}
errors++;
break;
}
}
if(_errs14 === errors){
if(data.approval_id !== undefined){
let data2 = data.approval_id;
const _errs15 = errors;
if(errors === _errs15){
if(errors === _errs15){
if(typeof data2 === "string"){
if(!(formats0.test(data2))){
const err8 = {instancePath:instancePath+"/approval_id",schemaPath:"#/$defs/FridayActivity/properties/approval_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""};
if(vErrors === null){
vErrors = [err8];
}
else {
vErrors.push(err8);
}
errors++;
}
}
else {
const err9 = {instancePath:instancePath+"/approval_id",schemaPath:"#/$defs/FridayActivity/properties/approval_id/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err9];
}
else {
vErrors.push(err9);
}
errors++;
}
}
}
var valid4 = _errs15 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data.duration_ms !== undefined){
let data3 = data.duration_ms;
const _errs17 = errors;
const _errs18 = errors;
let valid5 = false;
const _errs19 = errors;
if(!(((typeof data3 == "number") && (!(data3 % 1) && !isNaN(data3))) && (isFinite(data3)))){
const err10 = {instancePath:instancePath+"/duration_ms",schemaPath:"#/$defs/FridayActivity/properties/duration_ms/anyOf/0/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err10];
}
else {
vErrors.push(err10);
}
errors++;
}
if(errors === _errs19){
if((typeof data3 == "number") && (isFinite(data3))){
if(data3 < 0 || isNaN(data3)){
const err11 = {instancePath:instancePath+"/duration_ms",schemaPath:"#/$defs/FridayActivity/properties/duration_ms/anyOf/0/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err11];
}
else {
vErrors.push(err11);
}
errors++;
}
}
}
var _valid1 = _errs19 === errors;
valid5 = valid5 || _valid1;
if(!valid5){
const _errs21 = errors;
if(data3 !== null){
const err12 = {instancePath:instancePath+"/duration_ms",schemaPath:"#/$defs/FridayActivity/properties/duration_ms/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err12];
}
else {
vErrors.push(err12);
}
errors++;
}
var _valid1 = _errs21 === errors;
valid5 = valid5 || _valid1;
}
if(!valid5){
const err13 = {instancePath:instancePath+"/duration_ms",schemaPath:"#/$defs/FridayActivity/properties/duration_ms/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err13];
}
else {
vErrors.push(err13);
}
errors++;
}
else {
errors = _errs18;
if(vErrors !== null){
if(_errs18){
vErrors.length = _errs18;
}
else {
vErrors = null;
}
}
}
var valid4 = _errs17 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data.kind !== undefined){
let data4 = data.kind;
const _errs23 = errors;
if(typeof data4 !== "string"){
const err14 = {instancePath:instancePath+"/kind",schemaPath:"#/$defs/FridayActivity/properties/kind/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err14];
}
else {
vErrors.push(err14);
}
errors++;
}
if("activity" !== data4){
const err15 = {instancePath:instancePath+"/kind",schemaPath:"#/$defs/FridayActivity/properties/kind/const",keyword:"const",params:{allowedValue: "activity"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err15];
}
else {
vErrors.push(err15);
}
errors++;
}
var valid4 = _errs23 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data.label !== undefined){
const _errs25 = errors;
if(typeof data.label !== "string"){
const err16 = {instancePath:instancePath+"/label",schemaPath:"#/$defs/FridayActivity/properties/label/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err16];
}
else {
vErrors.push(err16);
}
errors++;
}
var valid4 = _errs25 === errors;
}
else {
var valid4 = true;
}
if(valid4){
if(data.status !== undefined){
let data6 = data.status;
const _errs27 = errors;
if(typeof data6 !== "string"){
const err17 = {instancePath:instancePath+"/status",schemaPath:"#/$defs/FridayActivity/properties/status/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err17];
}
else {
vErrors.push(err17);
}
errors++;
}
if(!((((data6 === "started") || (data6 === "completed")) || (data6 === "failed")) || (data6 === "skipped"))){
const err18 = {instancePath:instancePath+"/status",schemaPath:"#/$defs/FridayActivity/properties/status/enum",keyword:"enum",params:{allowedValues: schema17.properties.status.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err18];
}
else {
vErrors.push(err18);
}
errors++;
}
var valid4 = _errs27 === errors;
}
else {
var valid4 = true;
}
}
}
}
}
}
}
}
else {
const err19 = {instancePath,schemaPath:"#/$defs/FridayActivity/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err19];
}
else {
vErrors.push(err19);
}
errors++;
}
}
var _valid0 = _errs11 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 3];
}
else {
if(_valid0){
valid0 = true;
passing0 = 3;
}
const _errs29 = errors;
const _errs30 = errors;
if(errors === _errs30){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing2;
if(((data.metric === undefined) && (missing2 = "metric")) || ((data.milliseconds === undefined) && (missing2 = "milliseconds"))){
const err20 = {instancePath,schemaPath:"#/$defs/FridayTiming/required",keyword:"required",params:{missingProperty: missing2},message:"must have required property '"+missing2+"'"};
if(vErrors === null){
vErrors = [err20];
}
else {
vErrors.push(err20);
}
errors++;
}
else {
const _errs32 = errors;
for(const key2 in data){
if(!(((key2 === "kind") || (key2 === "metric")) || (key2 === "milliseconds"))){
const err21 = {instancePath,schemaPath:"#/$defs/FridayTiming/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key2},message:"must NOT have additional properties"};
if(vErrors === null){
vErrors = [err21];
}
else {
vErrors.push(err21);
}
errors++;
break;
}
}
if(_errs32 === errors){
if(data.kind !== undefined){
let data7 = data.kind;
const _errs33 = errors;
if(typeof data7 !== "string"){
const err22 = {instancePath:instancePath+"/kind",schemaPath:"#/$defs/FridayTiming/properties/kind/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err22];
}
else {
vErrors.push(err22);
}
errors++;
}
if("timing" !== data7){
const err23 = {instancePath:instancePath+"/kind",schemaPath:"#/$defs/FridayTiming/properties/kind/const",keyword:"const",params:{allowedValue: "timing"},message:"must be equal to constant"};
if(vErrors === null){
vErrors = [err23];
}
else {
vErrors.push(err23);
}
errors++;
}
var valid7 = _errs33 === errors;
}
else {
var valid7 = true;
}
if(valid7){
if(data.metric !== undefined){
let data8 = data.metric;
const _errs35 = errors;
if(typeof data8 !== "string"){
const err24 = {instancePath:instancePath+"/metric",schemaPath:"#/$defs/FridayTiming/properties/metric/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err24];
}
else {
vErrors.push(err24);
}
errors++;
}
if(!(((((data8 === "speech_to_proposal") || (data8 === "speech_to_audio")) || (data8 === "speech_to_action")) || (data8 === "approval_to_result")) || (data8 === "interrupt_signal"))){
const err25 = {instancePath:instancePath+"/metric",schemaPath:"#/$defs/FridayTiming/properties/metric/enum",keyword:"enum",params:{allowedValues: schema18.properties.metric.enum},message:"must be equal to one of the allowed values"};
if(vErrors === null){
vErrors = [err25];
}
else {
vErrors.push(err25);
}
errors++;
}
var valid7 = _errs35 === errors;
}
else {
var valid7 = true;
}
if(valid7){
if(data.milliseconds !== undefined){
let data9 = data.milliseconds;
const _errs37 = errors;
if(!(((typeof data9 == "number") && (!(data9 % 1) && !isNaN(data9))) && (isFinite(data9)))){
const err26 = {instancePath:instancePath+"/milliseconds",schemaPath:"#/$defs/FridayTiming/properties/milliseconds/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err26];
}
else {
vErrors.push(err26);
}
errors++;
}
if(errors === _errs37){
if((typeof data9 == "number") && (isFinite(data9))){
if(data9 < 0 || isNaN(data9)){
const err27 = {instancePath:instancePath+"/milliseconds",schemaPath:"#/$defs/FridayTiming/properties/milliseconds/minimum",keyword:"minimum",params:{comparison: ">=", limit: 0},message:"must be >= 0"};
if(vErrors === null){
vErrors = [err27];
}
else {
vErrors.push(err27);
}
errors++;
}
}
}
var valid7 = _errs37 === errors;
}
else {
var valid7 = true;
}
}
}
}
}
}
else {
const err28 = {instancePath,schemaPath:"#/$defs/FridayTiming/type",keyword:"type",params:{type: "object"},message:"must be object"};
if(vErrors === null){
vErrors = [err28];
}
else {
vErrors.push(err28);
}
errors++;
}
}
var _valid0 = _errs29 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 4];
}
else {
if(_valid0){
valid0 = true;
passing0 = 4;
}
}
}
}
}
if(!valid0){
const err29 = {instancePath,schemaPath:"#/oneOf",keyword:"oneOf",params:{passingSchemas: passing0},message:"must match exactly one schema in oneOf"};
if(vErrors === null){
vErrors = [err29];
}
else {
vErrors.push(err29);
}
errors++;
validate10.errors = vErrors;
return false;
}
else {
errors = _errs0;
if(vErrors !== null){
if(_errs0){
vErrors.length = _errs0;
}
else {
vErrors = null;
}
}
}
validate10.errors = vErrors;
return errors === 0;
}
