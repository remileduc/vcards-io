import { describe, expect, test } from "vitest";
import { IssueCollector } from "../src/issues.js";
import { groupCards } from "../src/parse/cards.js";
import { readLogicalLines } from "../src/parse/lines.js";

const utf8 = (s: string) => new TextEncoder().encode(s);

describe("IssueCollector", () => {
	test("keeps the first N issues per code and one truncation marker", () => {
		const sink = new IssueCollector(2);
		for (let i = 0; i < 5; i++) {
			sink.push({ severity: "warning", code: "invalid-line", message: `a${i}` });
			sink.push({ severity: "info", code: "comment-skipped", message: `b${i}` });
		}
		expect(sink.issues.map((i) => `${i.code}:${i.message.slice(0, 2)}`)).toEqual([
			"invalid-line:a0",
			"comment-skipped:b0",
			"invalid-line:a1",
			"comment-skipped:b1",
			"issues-truncated:Mo",
			"issues-truncated:Mo",
		]);
		expect(sink.issues[4]?.message).toContain('warning "invalid-line"');
	});

	test("counts each severity of a code apart: its infos never hide its errors", () => {
		const sink = new IssueCollector(2);
		for (let i = 0; i < 3; i++) {
			sink.push({ severity: "info", code: "invalid-line", message: `a${i}` });
		}
		sink.push({ severity: "error", code: "invalid-line", message: "b" });
		expect(sink.issues.map((i) => `${i.severity}:${i.message.slice(0, 2)}`)).toEqual([
			"info:a0",
			"info:a1",
			"warning:Mo",
			"error:b",
		]);
	});

	test("bounds memory on a file that warns on every line", () => {
		const sink = new IssueCollector();
		const input = utf8(`BEGIN:VCARD\n${"x\n".repeat(300000)}`);
		for (const _card of groupCards(readLogicalLines(input, sink), sink));
		const codes = new Map<string, number>();
		for (const i of sink.issues) codes.set(i.code, (codes.get(i.code) ?? 0) + 1);
		expect(Object.fromEntries(codes)).toEqual({
			"invalid-line": 1000,
			"issues-truncated": 1,
			"missing-end": 1,
			"version-missing": 1,
		});
	});

	test("rejects a nonsensical cap", () => {
		expect(() => new IssueCollector(0)).toThrow(RangeError);
	});
});
