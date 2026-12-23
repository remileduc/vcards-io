import type { CommonIssueCode, IssueCode } from "./issue-codes.js";
import type { Issue, IssueSeverity } from "./types.js";

export const DEFAULT_MAX_ISSUES_PER_CODE = 1000;

// Headers and names are ASCII; a lossless single-byte decoding keeps odd bytes visible in diagnostics.
export const latin1 = new TextDecoder("windows-1252");

/** Anything with a `push`: a plain array in tests, the capped collector in the pipeline. */
export interface IssueSink {
	push(issue: Issue): void;
}

/** For lexing runs whose diagnostics are repeated or irrelevant elsewhere. */
export const discardIssues: IssueSink = { push() {} };

/** `line` and `property` are only set when given, so issues compare equal by content. */
export function issue<Code extends IssueCode>(
	severity: IssueSeverity,
	code: Code,
	message: string,
	line?: number,
	property?: string,
): Issue<Code> {
	const out: Issue<Code> = { severity, code, message };
	if (line !== undefined) out.line = line;
	if (property !== undefined) out.property = property;
	return out;
}

/** The start of a value for a message, quoted; bytes are shown as windows-1252. */
export function excerpt(value: string | Uint8Array): string {
	const text = typeof value === "string" ? value : latin1.decode(value.subarray(0, 40));
	return JSON.stringify(value.length > 40 ? `${text.slice(0, 40)}…` : text);
}

/**
 * Caps issues per code and severity: a hostile file can raise one per line and exhaust memory
 * with messages. The first one past the cap becomes an `issues-truncated` warning, at the same
 * place. The severity counts, so the infos of a code never hide its errors.
 */
export class IssueCollector<Code extends string = IssueCode> {
	readonly issues: Issue<Code | CommonIssueCode>[] = [];
	private readonly counts = new Map<string, number>();

	constructor(private readonly maxPerCode = DEFAULT_MAX_ISSUES_PER_CODE) {
		if (!Number.isInteger(maxPerCode) || maxPerCode < 1) {
			throw new RangeError(`maxPerCode must be a positive integer, got ${maxPerCode}`);
		}
	}

	push(pushed: Issue<Code | CommonIssueCode>): void {
		const key = `${pushed.severity} ${pushed.code}`;
		const count = (this.counts.get(key) ?? 0) + 1;
		this.counts.set(key, count);
		if (count <= this.maxPerCode) {
			this.issues.push(pushed);
		} else if (count === this.maxPerCode + 1) {
			const message = `More than ${this.maxPerCode} ${pushed.severity} "${pushed.code}" issues, further ones not recorded`;
			const notice = issue("warning", "issues-truncated", message, pushed.line);
			if (pushed.card !== undefined) notice.card = pushed.card;
			this.issues.push(notice);
		}
	}
}
