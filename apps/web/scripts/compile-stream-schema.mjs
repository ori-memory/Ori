import { readFileSync, writeFileSync } from "node:fs";
import Ajv from "ajv";
import standalone from "ajv/dist/standalone/index.js";

const [input, output] = process.argv.slice(2);
const schema = JSON.parse(readFileSync(input, "utf8"));
// The oneOf branches already carry the event-type constants. The OpenAPI
// discriminator is documentation for this JSON Schema validator.
delete schema.discriminator;
const ajv = new Ajv({ code: { source: true, lines: true } });
// Inline formats so the generated validator is browser-compatible.
// ajv-formats would emit require("ajv-formats/dist/formats"), which does not
// resolve in Next.js client/browser bundles.
ajv.addFormat(
  "date-time",
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/,
);
ajv.addFormat(
  "uuid",
  /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,
);
writeFileSync(output, standalone.default(ajv, ajv.compile(schema)));
