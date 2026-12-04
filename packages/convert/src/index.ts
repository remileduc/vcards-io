/**
 * @vcards-io/convert: RFC 9555 conversion from vCard to JSContact. The way
 * back, with the android / apple / rfc export profiles, is milestone 5.
 * See docs/plan.md, "Package 3".
 */
export const VERSION = "0.1.0";

export { type ImportResult, importVCards } from "./import.js";
export { CONVERT_ISSUE_CODES, type ConvertIssueCode } from "./issue-codes.js";
export type { ConvertIssue } from "./issues.js";
export { type ConvertResult, vcardToJSContact } from "./to-jscontact.js";
