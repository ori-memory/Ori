"use strict";
module.exports = validate10;
module.exports.default = validate10;
const schema11 = {"$defs":{"AssistantCitationEvent":{"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"assistant.citation","default":"assistant.citation","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/AssistantCitationPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"AssistantCitationEvent","type":"object"},"AssistantCitationPayload":{"additionalProperties":false,"properties":{"chunk_id":{"anyOf":[{"format":"uuid","type":"string"},{"type":"null"}],"default":null,"title":"Chunk Id"},"document_id":{"anyOf":[{"format":"uuid","type":"string"},{"type":"null"}],"default":null,"title":"Document Id"},"end":{"anyOf":[{"type":"integer"},{"type":"null"}],"default":null,"title":"End"},"source_id":{"format":"uuid","title":"Source Id","type":"string"},"start":{"anyOf":[{"type":"integer"},{"type":"null"}],"default":null,"title":"Start"}},"required":["source_id"],"title":"AssistantCitationPayload","type":"object"},"AssistantDeltaEvent":{"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"assistant.delta","default":"assistant.delta","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/AssistantDeltaPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"AssistantDeltaEvent","type":"object"},"AssistantDeltaPayload":{"additionalProperties":false,"properties":{"text":{"maxLength":4000,"minLength":1,"title":"Text","type":"string"}},"required":["text"],"title":"AssistantDeltaPayload","type":"object"},"TurnCompletedEvent":{"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"turn.completed","default":"turn.completed","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/TurnCompletedPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"TurnCompletedEvent","type":"object"},"TurnCompletedPayload":{"additionalProperties":false,"properties":{"assistant_message_id":{"format":"uuid","title":"Assistant Message Id","type":"string"}},"required":["assistant_message_id"],"title":"TurnCompletedPayload","type":"object"},"TurnFailedEvent":{"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"turn.failed","default":"turn.failed","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/TurnFailedPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"TurnFailedEvent","type":"object"},"TurnFailedPayload":{"additionalProperties":false,"properties":{"code":{"title":"Code","type":"string"},"message":{"title":"Message","type":"string"},"retryable":{"title":"Retryable","type":"boolean"}},"required":["code","message","retryable"],"title":"TurnFailedPayload","type":"object"},"TurnStartedEvent":{"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"turn.started","default":"turn.started","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/TurnStartedPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"TurnStartedEvent","type":"object"},"TurnStartedPayload":{"additionalProperties":false,"properties":{"user_message_id":{"format":"uuid","title":"User Message Id","type":"string"}},"required":["user_message_id"],"title":"TurnStartedPayload","type":"object"}},"oneOf":[{"$ref":"#/$defs/TurnStartedEvent"},{"$ref":"#/$defs/AssistantDeltaEvent"},{"$ref":"#/$defs/AssistantCitationEvent"},{"$ref":"#/$defs/TurnCompletedEvent"},{"$ref":"#/$defs/TurnFailedEvent"}]};
const schema12 = {"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"turn.started","default":"turn.started","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/TurnStartedPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"TurnStartedEvent","type":"object"};
const schema13 = {"additionalProperties":false,"properties":{"user_message_id":{"format":"uuid","title":"User Message Id","type":"string"}},"required":["user_message_id"],"title":"TurnStartedPayload","type":"object"};
const formats0 = /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const formats2 = require("ajv-formats/dist/formats").fullFormats["date-time"];

function validate11(data, {instancePath="", parentData, parentDataProperty, rootData=data}={}){
let vErrors = null;
let errors = 0;
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if((((((data.event_id === undefined) && (missing0 = "event_id")) || ((data.sequence === undefined) && (missing0 = "sequence"))) || ((data.occurred_at === undefined) && (missing0 = "occurred_at"))) || ((data.turn_id === undefined) && (missing0 = "turn_id"))) || ((data.payload === undefined) && (missing0 = "payload"))){
validate11.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs1 = errors;
for(const key0 in data){
if(!(((((((key0 === "event_id") || (key0 === "event_type")) || (key0 === "occurred_at")) || (key0 === "payload")) || (key0 === "schema_version")) || (key0 === "sequence")) || (key0 === "turn_id"))){
validate11.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs1 === errors){
if(data.event_id !== undefined){
let data0 = data.event_id;
const _errs2 = errors;
if(errors === _errs2){
if(errors === _errs2){
if(typeof data0 === "string"){
if(!(formats0.test(data0))){
validate11.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate11.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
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
if(data.event_type !== undefined){
let data1 = data.event_type;
const _errs4 = errors;
if(typeof data1 !== "string"){
validate11.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
if("turn.started" !== data1){
validate11.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/const",keyword:"const",params:{allowedValue: "turn.started"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs4 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.occurred_at !== undefined){
let data2 = data.occurred_at;
const _errs6 = errors;
if(errors === _errs6){
if(errors === _errs6){
if(typeof data2 === "string"){
if(!(formats2.validate(data2))){
validate11.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/format",keyword:"format",params:{format: "date-time"},message:"must match format \""+"date-time"+"\""}];
return false;
}
}
else {
validate11.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs6 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.payload !== undefined){
let data3 = data.payload;
const _errs8 = errors;
const _errs9 = errors;
if(errors === _errs9){
if(data3 && typeof data3 == "object" && !Array.isArray(data3)){
let missing1;
if((data3.user_message_id === undefined) && (missing1 = "user_message_id")){
validate11.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/TurnStartedPayload/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"}];
return false;
}
else {
const _errs11 = errors;
for(const key1 in data3){
if(!(key1 === "user_message_id")){
validate11.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/TurnStartedPayload/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key1},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs11 === errors){
if(data3.user_message_id !== undefined){
let data4 = data3.user_message_id;
const _errs12 = errors;
if(errors === _errs12){
if(errors === _errs12){
if(typeof data4 === "string"){
if(!(formats0.test(data4))){
validate11.errors = [{instancePath:instancePath+"/payload/user_message_id",schemaPath:"#/$defs/TurnStartedPayload/properties/user_message_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate11.errors = [{instancePath:instancePath+"/payload/user_message_id",schemaPath:"#/$defs/TurnStartedPayload/properties/user_message_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
}
}
}
}
else {
validate11.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/TurnStartedPayload/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs8 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.schema_version !== undefined){
let data5 = data.schema_version;
const _errs14 = errors;
if(!(((typeof data5 == "number") && (!(data5 % 1) && !isNaN(data5))) && (isFinite(data5)))){
validate11.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(1 !== data5){
validate11.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/const",keyword:"const",params:{allowedValue: 1},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs14 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sequence !== undefined){
let data6 = data.sequence;
const _errs16 = errors;
if(!(((typeof data6 == "number") && (!(data6 % 1) && !isNaN(data6))) && (isFinite(data6)))){
validate11.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(errors === _errs16){
if((typeof data6 == "number") && (isFinite(data6))){
if(data6 < 1 || isNaN(data6)){
validate11.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/minimum",keyword:"minimum",params:{comparison: ">=", limit: 1},message:"must be >= 1"}];
return false;
}
}
}
var valid0 = _errs16 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.turn_id !== undefined){
let data7 = data.turn_id;
const _errs18 = errors;
if(errors === _errs18){
if(errors === _errs18){
if(typeof data7 === "string"){
if(!(formats0.test(data7))){
validate11.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate11.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs18 === errors;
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

const schema14 = {"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"assistant.delta","default":"assistant.delta","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/AssistantDeltaPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"AssistantDeltaEvent","type":"object"};
const schema15 = {"additionalProperties":false,"properties":{"text":{"maxLength":4000,"minLength":1,"title":"Text","type":"string"}},"required":["text"],"title":"AssistantDeltaPayload","type":"object"};
const func2 = require("ajv/dist/runtime/ucs2length").default;

function validate13(data, {instancePath="", parentData, parentDataProperty, rootData=data}={}){
let vErrors = null;
let errors = 0;
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if((((((data.event_id === undefined) && (missing0 = "event_id")) || ((data.sequence === undefined) && (missing0 = "sequence"))) || ((data.occurred_at === undefined) && (missing0 = "occurred_at"))) || ((data.turn_id === undefined) && (missing0 = "turn_id"))) || ((data.payload === undefined) && (missing0 = "payload"))){
validate13.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs1 = errors;
for(const key0 in data){
if(!(((((((key0 === "event_id") || (key0 === "event_type")) || (key0 === "occurred_at")) || (key0 === "payload")) || (key0 === "schema_version")) || (key0 === "sequence")) || (key0 === "turn_id"))){
validate13.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs1 === errors){
if(data.event_id !== undefined){
let data0 = data.event_id;
const _errs2 = errors;
if(errors === _errs2){
if(errors === _errs2){
if(typeof data0 === "string"){
if(!(formats0.test(data0))){
validate13.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate13.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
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
if(data.event_type !== undefined){
let data1 = data.event_type;
const _errs4 = errors;
if(typeof data1 !== "string"){
validate13.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
if("assistant.delta" !== data1){
validate13.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/const",keyword:"const",params:{allowedValue: "assistant.delta"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs4 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.occurred_at !== undefined){
let data2 = data.occurred_at;
const _errs6 = errors;
if(errors === _errs6){
if(errors === _errs6){
if(typeof data2 === "string"){
if(!(formats2.validate(data2))){
validate13.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/format",keyword:"format",params:{format: "date-time"},message:"must match format \""+"date-time"+"\""}];
return false;
}
}
else {
validate13.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs6 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.payload !== undefined){
let data3 = data.payload;
const _errs8 = errors;
const _errs9 = errors;
if(errors === _errs9){
if(data3 && typeof data3 == "object" && !Array.isArray(data3)){
let missing1;
if((data3.text === undefined) && (missing1 = "text")){
validate13.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/AssistantDeltaPayload/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"}];
return false;
}
else {
const _errs11 = errors;
for(const key1 in data3){
if(!(key1 === "text")){
validate13.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/AssistantDeltaPayload/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key1},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs11 === errors){
if(data3.text !== undefined){
let data4 = data3.text;
const _errs12 = errors;
if(errors === _errs12){
if(typeof data4 === "string"){
if(func2(data4) > 4000){
validate13.errors = [{instancePath:instancePath+"/payload/text",schemaPath:"#/$defs/AssistantDeltaPayload/properties/text/maxLength",keyword:"maxLength",params:{limit: 4000},message:"must NOT have more than 4000 characters"}];
return false;
}
else {
if(func2(data4) < 1){
validate13.errors = [{instancePath:instancePath+"/payload/text",schemaPath:"#/$defs/AssistantDeltaPayload/properties/text/minLength",keyword:"minLength",params:{limit: 1},message:"must NOT have fewer than 1 characters"}];
return false;
}
}
}
else {
validate13.errors = [{instancePath:instancePath+"/payload/text",schemaPath:"#/$defs/AssistantDeltaPayload/properties/text/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
}
}
}
else {
validate13.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/AssistantDeltaPayload/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs8 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.schema_version !== undefined){
let data5 = data.schema_version;
const _errs14 = errors;
if(!(((typeof data5 == "number") && (!(data5 % 1) && !isNaN(data5))) && (isFinite(data5)))){
validate13.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(1 !== data5){
validate13.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/const",keyword:"const",params:{allowedValue: 1},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs14 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sequence !== undefined){
let data6 = data.sequence;
const _errs16 = errors;
if(!(((typeof data6 == "number") && (!(data6 % 1) && !isNaN(data6))) && (isFinite(data6)))){
validate13.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(errors === _errs16){
if((typeof data6 == "number") && (isFinite(data6))){
if(data6 < 1 || isNaN(data6)){
validate13.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/minimum",keyword:"minimum",params:{comparison: ">=", limit: 1},message:"must be >= 1"}];
return false;
}
}
}
var valid0 = _errs16 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.turn_id !== undefined){
let data7 = data.turn_id;
const _errs18 = errors;
if(errors === _errs18){
if(errors === _errs18){
if(typeof data7 === "string"){
if(!(formats0.test(data7))){
validate13.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate13.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs18 === errors;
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
validate13.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate13.errors = vErrors;
return errors === 0;
}

const schema16 = {"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"assistant.citation","default":"assistant.citation","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/AssistantCitationPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"AssistantCitationEvent","type":"object"};
const schema17 = {"additionalProperties":false,"properties":{"chunk_id":{"anyOf":[{"format":"uuid","type":"string"},{"type":"null"}],"default":null,"title":"Chunk Id"},"document_id":{"anyOf":[{"format":"uuid","type":"string"},{"type":"null"}],"default":null,"title":"Document Id"},"end":{"anyOf":[{"type":"integer"},{"type":"null"}],"default":null,"title":"End"},"source_id":{"format":"uuid","title":"Source Id","type":"string"},"start":{"anyOf":[{"type":"integer"},{"type":"null"}],"default":null,"title":"Start"}},"required":["source_id"],"title":"AssistantCitationPayload","type":"object"};

function validate15(data, {instancePath="", parentData, parentDataProperty, rootData=data}={}){
let vErrors = null;
let errors = 0;
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if((((((data.event_id === undefined) && (missing0 = "event_id")) || ((data.sequence === undefined) && (missing0 = "sequence"))) || ((data.occurred_at === undefined) && (missing0 = "occurred_at"))) || ((data.turn_id === undefined) && (missing0 = "turn_id"))) || ((data.payload === undefined) && (missing0 = "payload"))){
validate15.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs1 = errors;
for(const key0 in data){
if(!(((((((key0 === "event_id") || (key0 === "event_type")) || (key0 === "occurred_at")) || (key0 === "payload")) || (key0 === "schema_version")) || (key0 === "sequence")) || (key0 === "turn_id"))){
validate15.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs1 === errors){
if(data.event_id !== undefined){
let data0 = data.event_id;
const _errs2 = errors;
if(errors === _errs2){
if(errors === _errs2){
if(typeof data0 === "string"){
if(!(formats0.test(data0))){
validate15.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate15.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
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
if(data.event_type !== undefined){
let data1 = data.event_type;
const _errs4 = errors;
if(typeof data1 !== "string"){
validate15.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
if("assistant.citation" !== data1){
validate15.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/const",keyword:"const",params:{allowedValue: "assistant.citation"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs4 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.occurred_at !== undefined){
let data2 = data.occurred_at;
const _errs6 = errors;
if(errors === _errs6){
if(errors === _errs6){
if(typeof data2 === "string"){
if(!(formats2.validate(data2))){
validate15.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/format",keyword:"format",params:{format: "date-time"},message:"must match format \""+"date-time"+"\""}];
return false;
}
}
else {
validate15.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs6 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.payload !== undefined){
let data3 = data.payload;
const _errs8 = errors;
const _errs9 = errors;
if(errors === _errs9){
if(data3 && typeof data3 == "object" && !Array.isArray(data3)){
let missing1;
if((data3.source_id === undefined) && (missing1 = "source_id")){
validate15.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/AssistantCitationPayload/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"}];
return false;
}
else {
const _errs11 = errors;
for(const key1 in data3){
if(!(((((key1 === "chunk_id") || (key1 === "document_id")) || (key1 === "end")) || (key1 === "source_id")) || (key1 === "start"))){
validate15.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/AssistantCitationPayload/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key1},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs11 === errors){
if(data3.chunk_id !== undefined){
let data4 = data3.chunk_id;
const _errs12 = errors;
const _errs13 = errors;
let valid3 = false;
const _errs14 = errors;
if(errors === _errs14){
if(errors === _errs14){
if(typeof data4 === "string"){
if(!(formats0.test(data4))){
const err0 = {instancePath:instancePath+"/payload/chunk_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/chunk_id/anyOf/0/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""};
if(vErrors === null){
vErrors = [err0];
}
else {
vErrors.push(err0);
}
errors++;
}
}
else {
const err1 = {instancePath:instancePath+"/payload/chunk_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/chunk_id/anyOf/0/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err1];
}
else {
vErrors.push(err1);
}
errors++;
}
}
}
var _valid0 = _errs14 === errors;
valid3 = valid3 || _valid0;
if(!valid3){
const _errs16 = errors;
if(data4 !== null){
const err2 = {instancePath:instancePath+"/payload/chunk_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/chunk_id/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err2];
}
else {
vErrors.push(err2);
}
errors++;
}
var _valid0 = _errs16 === errors;
valid3 = valid3 || _valid0;
}
if(!valid3){
const err3 = {instancePath:instancePath+"/payload/chunk_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/chunk_id/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err3];
}
else {
vErrors.push(err3);
}
errors++;
validate15.errors = vErrors;
return false;
}
else {
errors = _errs13;
if(vErrors !== null){
if(_errs13){
vErrors.length = _errs13;
}
else {
vErrors = null;
}
}
}
var valid2 = _errs12 === errors;
}
else {
var valid2 = true;
}
if(valid2){
if(data3.document_id !== undefined){
let data5 = data3.document_id;
const _errs18 = errors;
const _errs19 = errors;
let valid4 = false;
const _errs20 = errors;
if(errors === _errs20){
if(errors === _errs20){
if(typeof data5 === "string"){
if(!(formats0.test(data5))){
const err4 = {instancePath:instancePath+"/payload/document_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/document_id/anyOf/0/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""};
if(vErrors === null){
vErrors = [err4];
}
else {
vErrors.push(err4);
}
errors++;
}
}
else {
const err5 = {instancePath:instancePath+"/payload/document_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/document_id/anyOf/0/type",keyword:"type",params:{type: "string"},message:"must be string"};
if(vErrors === null){
vErrors = [err5];
}
else {
vErrors.push(err5);
}
errors++;
}
}
}
var _valid1 = _errs20 === errors;
valid4 = valid4 || _valid1;
if(!valid4){
const _errs22 = errors;
if(data5 !== null){
const err6 = {instancePath:instancePath+"/payload/document_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/document_id/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err6];
}
else {
vErrors.push(err6);
}
errors++;
}
var _valid1 = _errs22 === errors;
valid4 = valid4 || _valid1;
}
if(!valid4){
const err7 = {instancePath:instancePath+"/payload/document_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/document_id/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err7];
}
else {
vErrors.push(err7);
}
errors++;
validate15.errors = vErrors;
return false;
}
else {
errors = _errs19;
if(vErrors !== null){
if(_errs19){
vErrors.length = _errs19;
}
else {
vErrors = null;
}
}
}
var valid2 = _errs18 === errors;
}
else {
var valid2 = true;
}
if(valid2){
if(data3.end !== undefined){
let data6 = data3.end;
const _errs24 = errors;
const _errs25 = errors;
let valid5 = false;
const _errs26 = errors;
if(!(((typeof data6 == "number") && (!(data6 % 1) && !isNaN(data6))) && (isFinite(data6)))){
const err8 = {instancePath:instancePath+"/payload/end",schemaPath:"#/$defs/AssistantCitationPayload/properties/end/anyOf/0/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err8];
}
else {
vErrors.push(err8);
}
errors++;
}
var _valid2 = _errs26 === errors;
valid5 = valid5 || _valid2;
if(!valid5){
const _errs28 = errors;
if(data6 !== null){
const err9 = {instancePath:instancePath+"/payload/end",schemaPath:"#/$defs/AssistantCitationPayload/properties/end/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err9];
}
else {
vErrors.push(err9);
}
errors++;
}
var _valid2 = _errs28 === errors;
valid5 = valid5 || _valid2;
}
if(!valid5){
const err10 = {instancePath:instancePath+"/payload/end",schemaPath:"#/$defs/AssistantCitationPayload/properties/end/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err10];
}
else {
vErrors.push(err10);
}
errors++;
validate15.errors = vErrors;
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
var valid2 = _errs24 === errors;
}
else {
var valid2 = true;
}
if(valid2){
if(data3.source_id !== undefined){
let data7 = data3.source_id;
const _errs30 = errors;
if(errors === _errs30){
if(errors === _errs30){
if(typeof data7 === "string"){
if(!(formats0.test(data7))){
validate15.errors = [{instancePath:instancePath+"/payload/source_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/source_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate15.errors = [{instancePath:instancePath+"/payload/source_id",schemaPath:"#/$defs/AssistantCitationPayload/properties/source_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid2 = _errs30 === errors;
}
else {
var valid2 = true;
}
if(valid2){
if(data3.start !== undefined){
let data8 = data3.start;
const _errs32 = errors;
const _errs33 = errors;
let valid6 = false;
const _errs34 = errors;
if(!(((typeof data8 == "number") && (!(data8 % 1) && !isNaN(data8))) && (isFinite(data8)))){
const err11 = {instancePath:instancePath+"/payload/start",schemaPath:"#/$defs/AssistantCitationPayload/properties/start/anyOf/0/type",keyword:"type",params:{type: "integer"},message:"must be integer"};
if(vErrors === null){
vErrors = [err11];
}
else {
vErrors.push(err11);
}
errors++;
}
var _valid3 = _errs34 === errors;
valid6 = valid6 || _valid3;
if(!valid6){
const _errs36 = errors;
if(data8 !== null){
const err12 = {instancePath:instancePath+"/payload/start",schemaPath:"#/$defs/AssistantCitationPayload/properties/start/anyOf/1/type",keyword:"type",params:{type: "null"},message:"must be null"};
if(vErrors === null){
vErrors = [err12];
}
else {
vErrors.push(err12);
}
errors++;
}
var _valid3 = _errs36 === errors;
valid6 = valid6 || _valid3;
}
if(!valid6){
const err13 = {instancePath:instancePath+"/payload/start",schemaPath:"#/$defs/AssistantCitationPayload/properties/start/anyOf",keyword:"anyOf",params:{},message:"must match a schema in anyOf"};
if(vErrors === null){
vErrors = [err13];
}
else {
vErrors.push(err13);
}
errors++;
validate15.errors = vErrors;
return false;
}
else {
errors = _errs33;
if(vErrors !== null){
if(_errs33){
vErrors.length = _errs33;
}
else {
vErrors = null;
}
}
}
var valid2 = _errs32 === errors;
}
else {
var valid2 = true;
}
}
}
}
}
}
}
}
else {
validate15.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/AssistantCitationPayload/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs8 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.schema_version !== undefined){
let data9 = data.schema_version;
const _errs38 = errors;
if(!(((typeof data9 == "number") && (!(data9 % 1) && !isNaN(data9))) && (isFinite(data9)))){
validate15.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(1 !== data9){
validate15.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/const",keyword:"const",params:{allowedValue: 1},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs38 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sequence !== undefined){
let data10 = data.sequence;
const _errs40 = errors;
if(!(((typeof data10 == "number") && (!(data10 % 1) && !isNaN(data10))) && (isFinite(data10)))){
validate15.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(errors === _errs40){
if((typeof data10 == "number") && (isFinite(data10))){
if(data10 < 1 || isNaN(data10)){
validate15.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/minimum",keyword:"minimum",params:{comparison: ">=", limit: 1},message:"must be >= 1"}];
return false;
}
}
}
var valid0 = _errs40 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.turn_id !== undefined){
let data11 = data.turn_id;
const _errs42 = errors;
if(errors === _errs42){
if(errors === _errs42){
if(typeof data11 === "string"){
if(!(formats0.test(data11))){
validate15.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate15.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs42 === errors;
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
validate15.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate15.errors = vErrors;
return errors === 0;
}

const schema18 = {"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"turn.completed","default":"turn.completed","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/TurnCompletedPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"TurnCompletedEvent","type":"object"};
const schema19 = {"additionalProperties":false,"properties":{"assistant_message_id":{"format":"uuid","title":"Assistant Message Id","type":"string"}},"required":["assistant_message_id"],"title":"TurnCompletedPayload","type":"object"};

function validate17(data, {instancePath="", parentData, parentDataProperty, rootData=data}={}){
let vErrors = null;
let errors = 0;
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if((((((data.event_id === undefined) && (missing0 = "event_id")) || ((data.sequence === undefined) && (missing0 = "sequence"))) || ((data.occurred_at === undefined) && (missing0 = "occurred_at"))) || ((data.turn_id === undefined) && (missing0 = "turn_id"))) || ((data.payload === undefined) && (missing0 = "payload"))){
validate17.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs1 = errors;
for(const key0 in data){
if(!(((((((key0 === "event_id") || (key0 === "event_type")) || (key0 === "occurred_at")) || (key0 === "payload")) || (key0 === "schema_version")) || (key0 === "sequence")) || (key0 === "turn_id"))){
validate17.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs1 === errors){
if(data.event_id !== undefined){
let data0 = data.event_id;
const _errs2 = errors;
if(errors === _errs2){
if(errors === _errs2){
if(typeof data0 === "string"){
if(!(formats0.test(data0))){
validate17.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate17.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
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
if(data.event_type !== undefined){
let data1 = data.event_type;
const _errs4 = errors;
if(typeof data1 !== "string"){
validate17.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
if("turn.completed" !== data1){
validate17.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/const",keyword:"const",params:{allowedValue: "turn.completed"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs4 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.occurred_at !== undefined){
let data2 = data.occurred_at;
const _errs6 = errors;
if(errors === _errs6){
if(errors === _errs6){
if(typeof data2 === "string"){
if(!(formats2.validate(data2))){
validate17.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/format",keyword:"format",params:{format: "date-time"},message:"must match format \""+"date-time"+"\""}];
return false;
}
}
else {
validate17.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs6 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.payload !== undefined){
let data3 = data.payload;
const _errs8 = errors;
const _errs9 = errors;
if(errors === _errs9){
if(data3 && typeof data3 == "object" && !Array.isArray(data3)){
let missing1;
if((data3.assistant_message_id === undefined) && (missing1 = "assistant_message_id")){
validate17.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/TurnCompletedPayload/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"}];
return false;
}
else {
const _errs11 = errors;
for(const key1 in data3){
if(!(key1 === "assistant_message_id")){
validate17.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/TurnCompletedPayload/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key1},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs11 === errors){
if(data3.assistant_message_id !== undefined){
let data4 = data3.assistant_message_id;
const _errs12 = errors;
if(errors === _errs12){
if(errors === _errs12){
if(typeof data4 === "string"){
if(!(formats0.test(data4))){
validate17.errors = [{instancePath:instancePath+"/payload/assistant_message_id",schemaPath:"#/$defs/TurnCompletedPayload/properties/assistant_message_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate17.errors = [{instancePath:instancePath+"/payload/assistant_message_id",schemaPath:"#/$defs/TurnCompletedPayload/properties/assistant_message_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
}
}
}
}
else {
validate17.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/TurnCompletedPayload/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs8 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.schema_version !== undefined){
let data5 = data.schema_version;
const _errs14 = errors;
if(!(((typeof data5 == "number") && (!(data5 % 1) && !isNaN(data5))) && (isFinite(data5)))){
validate17.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(1 !== data5){
validate17.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/const",keyword:"const",params:{allowedValue: 1},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs14 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sequence !== undefined){
let data6 = data.sequence;
const _errs16 = errors;
if(!(((typeof data6 == "number") && (!(data6 % 1) && !isNaN(data6))) && (isFinite(data6)))){
validate17.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(errors === _errs16){
if((typeof data6 == "number") && (isFinite(data6))){
if(data6 < 1 || isNaN(data6)){
validate17.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/minimum",keyword:"minimum",params:{comparison: ">=", limit: 1},message:"must be >= 1"}];
return false;
}
}
}
var valid0 = _errs16 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.turn_id !== undefined){
let data7 = data.turn_id;
const _errs18 = errors;
if(errors === _errs18){
if(errors === _errs18){
if(typeof data7 === "string"){
if(!(formats0.test(data7))){
validate17.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate17.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs18 === errors;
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
validate17.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate17.errors = vErrors;
return errors === 0;
}

const schema20 = {"additionalProperties":false,"properties":{"event_id":{"format":"uuid","title":"Event Id","type":"string"},"event_type":{"const":"turn.failed","default":"turn.failed","title":"Event Type","type":"string"},"occurred_at":{"format":"date-time","title":"Occurred At","type":"string"},"payload":{"$ref":"#/$defs/TurnFailedPayload"},"schema_version":{"const":1,"default":1,"title":"Schema Version","type":"integer"},"sequence":{"minimum":1,"title":"Sequence","type":"integer"},"turn_id":{"format":"uuid","title":"Turn Id","type":"string"}},"required":["event_id","sequence","occurred_at","turn_id","payload"],"title":"TurnFailedEvent","type":"object"};
const schema21 = {"additionalProperties":false,"properties":{"code":{"title":"Code","type":"string"},"message":{"title":"Message","type":"string"},"retryable":{"title":"Retryable","type":"boolean"}},"required":["code","message","retryable"],"title":"TurnFailedPayload","type":"object"};

function validate19(data, {instancePath="", parentData, parentDataProperty, rootData=data}={}){
let vErrors = null;
let errors = 0;
if(errors === 0){
if(data && typeof data == "object" && !Array.isArray(data)){
let missing0;
if((((((data.event_id === undefined) && (missing0 = "event_id")) || ((data.sequence === undefined) && (missing0 = "sequence"))) || ((data.occurred_at === undefined) && (missing0 = "occurred_at"))) || ((data.turn_id === undefined) && (missing0 = "turn_id"))) || ((data.payload === undefined) && (missing0 = "payload"))){
validate19.errors = [{instancePath,schemaPath:"#/required",keyword:"required",params:{missingProperty: missing0},message:"must have required property '"+missing0+"'"}];
return false;
}
else {
const _errs1 = errors;
for(const key0 in data){
if(!(((((((key0 === "event_id") || (key0 === "event_type")) || (key0 === "occurred_at")) || (key0 === "payload")) || (key0 === "schema_version")) || (key0 === "sequence")) || (key0 === "turn_id"))){
validate19.errors = [{instancePath,schemaPath:"#/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key0},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs1 === errors){
if(data.event_id !== undefined){
let data0 = data.event_id;
const _errs2 = errors;
if(errors === _errs2){
if(errors === _errs2){
if(typeof data0 === "string"){
if(!(formats0.test(data0))){
validate19.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate19.errors = [{instancePath:instancePath+"/event_id",schemaPath:"#/properties/event_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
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
if(data.event_type !== undefined){
let data1 = data.event_type;
const _errs4 = errors;
if(typeof data1 !== "string"){
validate19.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
if("turn.failed" !== data1){
validate19.errors = [{instancePath:instancePath+"/event_type",schemaPath:"#/properties/event_type/const",keyword:"const",params:{allowedValue: "turn.failed"},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs4 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.occurred_at !== undefined){
let data2 = data.occurred_at;
const _errs6 = errors;
if(errors === _errs6){
if(errors === _errs6){
if(typeof data2 === "string"){
if(!(formats2.validate(data2))){
validate19.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/format",keyword:"format",params:{format: "date-time"},message:"must match format \""+"date-time"+"\""}];
return false;
}
}
else {
validate19.errors = [{instancePath:instancePath+"/occurred_at",schemaPath:"#/properties/occurred_at/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs6 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.payload !== undefined){
let data3 = data.payload;
const _errs8 = errors;
const _errs9 = errors;
if(errors === _errs9){
if(data3 && typeof data3 == "object" && !Array.isArray(data3)){
let missing1;
if((((data3.code === undefined) && (missing1 = "code")) || ((data3.message === undefined) && (missing1 = "message"))) || ((data3.retryable === undefined) && (missing1 = "retryable"))){
validate19.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/TurnFailedPayload/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"}];
return false;
}
else {
const _errs11 = errors;
for(const key1 in data3){
if(!(((key1 === "code") || (key1 === "message")) || (key1 === "retryable"))){
validate19.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/TurnFailedPayload/additionalProperties",keyword:"additionalProperties",params:{additionalProperty: key1},message:"must NOT have additional properties"}];
return false;
break;
}
}
if(_errs11 === errors){
if(data3.code !== undefined){
const _errs12 = errors;
if(typeof data3.code !== "string"){
validate19.errors = [{instancePath:instancePath+"/payload/code",schemaPath:"#/$defs/TurnFailedPayload/properties/code/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
var valid2 = _errs12 === errors;
}
else {
var valid2 = true;
}
if(valid2){
if(data3.message !== undefined){
const _errs14 = errors;
if(typeof data3.message !== "string"){
validate19.errors = [{instancePath:instancePath+"/payload/message",schemaPath:"#/$defs/TurnFailedPayload/properties/message/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
var valid2 = _errs14 === errors;
}
else {
var valid2 = true;
}
if(valid2){
if(data3.retryable !== undefined){
const _errs16 = errors;
if(typeof data3.retryable !== "boolean"){
validate19.errors = [{instancePath:instancePath+"/payload/retryable",schemaPath:"#/$defs/TurnFailedPayload/properties/retryable/type",keyword:"type",params:{type: "boolean"},message:"must be boolean"}];
return false;
}
var valid2 = _errs16 === errors;
}
else {
var valid2 = true;
}
}
}
}
}
}
else {
validate19.errors = [{instancePath:instancePath+"/payload",schemaPath:"#/$defs/TurnFailedPayload/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
var valid0 = _errs8 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.schema_version !== undefined){
let data7 = data.schema_version;
const _errs18 = errors;
if(!(((typeof data7 == "number") && (!(data7 % 1) && !isNaN(data7))) && (isFinite(data7)))){
validate19.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(1 !== data7){
validate19.errors = [{instancePath:instancePath+"/schema_version",schemaPath:"#/properties/schema_version/const",keyword:"const",params:{allowedValue: 1},message:"must be equal to constant"}];
return false;
}
var valid0 = _errs18 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.sequence !== undefined){
let data8 = data.sequence;
const _errs20 = errors;
if(!(((typeof data8 == "number") && (!(data8 % 1) && !isNaN(data8))) && (isFinite(data8)))){
validate19.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/type",keyword:"type",params:{type: "integer"},message:"must be integer"}];
return false;
}
if(errors === _errs20){
if((typeof data8 == "number") && (isFinite(data8))){
if(data8 < 1 || isNaN(data8)){
validate19.errors = [{instancePath:instancePath+"/sequence",schemaPath:"#/properties/sequence/minimum",keyword:"minimum",params:{comparison: ">=", limit: 1},message:"must be >= 1"}];
return false;
}
}
}
var valid0 = _errs20 === errors;
}
else {
var valid0 = true;
}
if(valid0){
if(data.turn_id !== undefined){
let data9 = data.turn_id;
const _errs22 = errors;
if(errors === _errs22){
if(errors === _errs22){
if(typeof data9 === "string"){
if(!(formats0.test(data9))){
validate19.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/format",keyword:"format",params:{format: "uuid"},message:"must match format \""+"uuid"+"\""}];
return false;
}
}
else {
validate19.errors = [{instancePath:instancePath+"/turn_id",schemaPath:"#/properties/turn_id/type",keyword:"type",params:{type: "string"},message:"must be string"}];
return false;
}
}
}
var valid0 = _errs22 === errors;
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
validate19.errors = [{instancePath,schemaPath:"#/type",keyword:"type",params:{type: "object"},message:"must be object"}];
return false;
}
}
validate19.errors = vErrors;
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
if(!(validate15(data, {instancePath,parentData,parentDataProperty,rootData}))){
vErrors = vErrors === null ? validate15.errors : vErrors.concat(validate15.errors);
errors = vErrors.length;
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
const _errs4 = errors;
if(!(validate17(data, {instancePath,parentData,parentDataProperty,rootData}))){
vErrors = vErrors === null ? validate17.errors : vErrors.concat(validate17.errors);
errors = vErrors.length;
}
var _valid0 = _errs4 === errors;
if(_valid0 && valid0){
valid0 = false;
passing0 = [passing0, 3];
}
else {
if(_valid0){
valid0 = true;
passing0 = 3;
}
const _errs5 = errors;
if(!(validate19(data, {instancePath,parentData,parentDataProperty,rootData}))){
vErrors = vErrors === null ? validate19.errors : vErrors.concat(validate19.errors);
errors = vErrors.length;
}
var _valid0 = _errs5 === errors;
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
const err0 = {instancePath,schemaPath:"#/oneOf",keyword:"oneOf",params:{passingSchemas: passing0},message:"must match exactly one schema in oneOf"};
if(vErrors === null){
vErrors = [err0];
}
else {
vErrors.push(err0);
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
