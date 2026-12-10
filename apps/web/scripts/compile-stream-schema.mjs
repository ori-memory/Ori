import { readFileSync, writeFileSync } from "node:fs";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import standalone from "ajv/dist/standalone/index.js";

const [input, output] = process.argv.slice(2);
const schema = JSON.parse(readFileSync(input, "utf8"));
// The oneOf branches already carry the event-type constants. The OpenAPI
// discriminator is documentation for this JSON Schema validator.
delete schema.discriminator;
const ajv = new Ajv({ code: { source: true, lines: true } });
addFormats(ajv);
writeFileSync(output, standalone.default(ajv, ajv.compile(schema)));
