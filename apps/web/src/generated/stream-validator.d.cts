import type { components } from "./api";
declare function validate(value: unknown): value is components["schemas"]["StreamEventEnvelope"];
export = validate;
