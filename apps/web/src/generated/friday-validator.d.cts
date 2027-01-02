import type { components } from "./friday";
declare function validate(value: unknown): value is components["schemas"]["FridayOutput"];
export = validate;
