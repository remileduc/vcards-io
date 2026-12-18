import { describe, expect, test } from "vitest";
import { exportVCards } from "../../src/index.js";
import { cardOf } from "../helpers/export.js";

const JANE = cardOf({
	uid: "urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1",
	updated: "2026-12-16T08:09:10Z",
	name: { full: "Jane Doe" },
	keywords: { friends: true, "book club": true },
	vCardProps: [["x-custom", { type: "a" }, "unknown", "kept"]],
});
const NOBODY = cardOf({ uid: "second" });

describe("exportVCards", () => {
	test("writes one vCard per Card, in their order, in the 4.0 of rfc", () => {
		const { text, issues } = exportVCards([JANE, NOBODY], { profile: "rfc" });
		expect(text).toBe(
			[
				"BEGIN:VCARD",
				"VERSION:4.0",
				"FN:Jane Doe",
				"CATEGORIES:friends,book club",
				"UID:urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1",
				"REV:20261216T080910Z",
				"X-CUSTOM;TYPE=a:kept",
				"END:VCARD",
				"BEGIN:VCARD",
				"VERSION:4.0",
				"FN;DERIVED=TRUE:",
				"UID;VALUE=text:second",
				"END:VCARD",
				"",
			].join("\r\n"),
		);
		expect(issues).toEqual([]);
	});

	test("writes the 3.0 of a phone", () => {
		for (const profile of ["android", "apple"] as const) {
			// The N of a phone is written by android so far: apple follows with its emitters.
			const name = profile === "android" ? ["N:;;;;"] : [];
			const { text, issues } = exportVCards([JANE, NOBODY], { profile });
			expect(text).toBe(
				[
					"BEGIN:VCARD",
					"VERSION:3.0",
					"FN:Jane Doe",
					...name,
					"CATEGORIES:friends,book club",
					"UID:urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1",
					"REV:2026-12-16T08:09:10Z",
					"X-CUSTOM;TYPE=A:kept",
					"END:VCARD",
					"BEGIN:VCARD",
					"VERSION:3.0",
					"FN:",
					...name,
					"UID:second",
					"END:VCARD",
					"",
				].join("\r\n"),
			);
			expect(issues).toEqual([]);
		}
	});

	test("writes no vCard for a Card the profile leaves out, and names the Card of what follows", () => {
		const group = cardOf({ kind: "group", name: { full: "The Does" } });
		const odd = cardOf({ vCardProps: [["begin", {}, "unknown", "VCALENDAR"]] });
		const { text, issues } = exportVCards([group, JANE, group, odd], { profile: "android" });
		expect(text.match(/^FN:.*\r$/gm)).toEqual(["FN:Jane Doe\r", "FN:\r"]);
		expect(
			issues.map(({ severity, code, card, path }) => ({ severity, code, card, path })),
		).toEqual([
			{ severity: "warning", code: "not-exported", card: 0, path: "" },
			{ severity: "warning", code: "not-exported", card: 2, path: "" },
			// The writer counts the vCards it is given: the issue names the Card of the caller.
			{ severity: "error", code: "property-not-written", card: 3, path: "/vCardProps/0" },
		]);
	});

	test("no Card is an empty file", () => {
		expect(exportVCards([], { profile: "android" })).toEqual({ text: "", issues: [] });
	});

	test("folds a long line as the writer does", () => {
		const keywords = Object.fromEntries(
			Array.from({ length: 30 }, (_, index) => [`keyword${index}`, true as const]),
		);
		const { text } = exportVCards([cardOf({ keywords })], { profile: "rfc" });
		const lines = text.split("\r\n");
		expect(lines.every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
		expect(lines.filter((line) => line.startsWith(" ")).length).toBeGreaterThan(2);
	});

	test("names the card of every issue: those of each Card in turn, then the writer's", () => {
		const odd = cardOf({
			created: "never",
			vCardProps: [
				["x-ok", {}, "unknown", "1"],
				["x-pid", { pid: "1.1", label: "x" }, "unknown", "2"],
				["begin", {}, "unknown", "VCALENDAR"],
			],
		});
		const { text, issues } = exportVCards([JANE, odd, cardOf({ language: "?" }), odd], {
			profile: "android",
		});
		expect(text.match(/^X-PID:2\r$/gm)).toHaveLength(2);
		expect(issues).toEqual([
			{
				severity: "info",
				code: "not-exported",
				message: '"created" is not written: the android profile has no place for it',
				path: "/created",
				card: 1,
			},
			{
				severity: "info",
				code: "not-exported",
				message: '"language" is not written: the android profile has no place for it',
				path: "/language",
				card: 2,
			},
			{
				severity: "info",
				code: "not-exported",
				message: '"created" is not written: the android profile has no place for it',
				path: "/created",
				card: 3,
			},
			// The writer's own: its code and its severity, the property as it names it, and the
			// pointer of what the property was made from in the place of its index in a model.
			{
				severity: "warning",
				code: "param-not-in-30",
				message: "PID, LABEL dropped: vCard 3.0 has no such parameter",
				property: "X-PID",
				path: "/vCardProps/1",
				card: 1,
			},
			{
				severity: "error",
				code: "property-not-written",
				message: "Not written: BEGIN is not a property",
				property: "BEGIN",
				path: "/vCardProps/2",
				card: 1,
			},
			{
				severity: "warning",
				code: "param-not-in-30",
				message: "PID, LABEL dropped: vCard 3.0 has no such parameter",
				property: "X-PID",
				path: "/vCardProps/1",
				card: 3,
			},
			{
				severity: "error",
				code: "property-not-written",
				message: "Not written: BEGIN is not a property",
				property: "BEGIN",
				path: "/vCardProps/2",
				card: 3,
			},
		]);
	});

	test("caps the issues of a code over the whole file, the converter's and the writer's", () => {
		const lost = cardOf({ created: "1994-09-30T14:00:00Z" });
		const refused = cardOf({ vCardProps: [["end", {}, "unknown", "x"]] });
		const cards = [...Array<typeof lost>(1200).fill(lost), ...Array(1200).fill(refused)];
		const { issues } = exportVCards(cards, { profile: "apple" });
		const count = (code: string) => issues.filter((issue) => issue.code === code).length;
		expect(count("not-exported")).toBe(1000);
		expect(count("property-not-written")).toBe(1000);
		expect(issues.filter((issue) => issue.code === "issues-truncated")).toMatchObject([
			{ card: 1000 },
			{ card: 2200 },
		]);
		expect(issues).toHaveLength(2002);
	});

	test("the same Cards give the same file", () => {
		const cards = [JANE, NOBODY, JANE];
		expect(exportVCards(cards, { profile: "rfc" })).toEqual(
			exportVCards(structuredClone(cards), { profile: "rfc" }),
		);
	});
});
