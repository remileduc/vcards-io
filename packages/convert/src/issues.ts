import type { Issue, IssueCode } from "@vcards-io/vcard";
import type { ConvertIssueCode } from "./issue-codes.js";

/** Every code the chain can raise: the stages of @vcards-io/vcard, then the converter. */
export type ConvertCode = IssueCode | ConvertIssueCode;

/** An issue of any stage of the chain, in the shape of @vcards-io/vcard. */
export interface ConvertIssue extends Issue<ConvertCode> {
	/**
	 * JSON Pointer into the Card, on an issue that is about the Card and not about a line: what
	 * the validator refuses of an import, and on export the value an issue is about.
	 */
	path?: string;
}
