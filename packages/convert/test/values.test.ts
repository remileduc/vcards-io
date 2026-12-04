import type { DateAndOrTime, VProperty, VValue } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { ConvertContext } from "../src/context.js";
import { listOf, stringOf, utcDateTime } from "../src/values.js";

function property(value: VValue): VProperty {
	return { group: null, name: "REV", params: new Map(), value, line: 7 };
}

describe("stringOf", () => {
	test("gives the value of a kind that is asked for, and of no other", () => {
		const uri = property({ kind: "uri", value: "tel:1" });
		expect(stringOf(uri, "uri")).toBe("tel:1");
		expect(stringOf(uri, "text", "uri")).toBe("tel:1");
		expect(stringOf(uri, "text")).toBeUndefined();
		expect(stringOf(property({ kind: "language-tag", value: "fr" }), "language-tag")).toBe(
			"fr",
		);
		expect(stringOf(property({ kind: "unknown", raw: "a" }), "text", "uri")).toBeUndefined();
		expect(stringOf(property({ kind: "integer", value: 1 }), "text")).toBeUndefined();
	});

	test("an empty value is no value", () => {
		expect(stringOf(property({ kind: "text", value: "" }), "text")).toBeUndefined();
		expect(stringOf(property({ kind: "text", value: " " }), "text")).toBe(" ");
	});
});

describe("listOf", () => {
	test("gives the values of a list that hold something", () => {
		expect(listOf(property({ kind: "text-list", values: ["a", "", "b"] }))).toEqual(["a", "b"]);
		expect(listOf(property({ kind: "text-list", values: [""] }))).toEqual([]);
		expect(listOf(property({ kind: "text", value: "a" }))).toEqual([]);
	});
});

describe("utcDateTime", () => {
	function read(value: DateAndOrTime) {
		const source = property({ kind: "date-and-or-time", value, raw: "" });
		const ctx = new ConvertContext({ version: "4.0", properties: [source] });
		return { utc: utcDateTime(value, "REV", source, ctx), issues: ctx.issues };
	}
	const date = { year: 1995, month: 10, day: 31 };
	const time = { hour: 22, minute: 27, second: 10 };

	test("a time in UTC is written as it is", () => {
		expect(read({ ...date, ...time, zone: "utc" })).toEqual({
			utc: "1995-10-31T22:27:10Z",
			issues: [],
		});
	});

	test("an offset is converted, across the day, the year and the leap day", () => {
		const east = { sign: 1, hours: 5, minutes: 30 } as const;
		const west = { sign: -1, hours: 8, minutes: 0 } as const;
		expect(read({ ...date, ...time, zone: east }).utc).toBe("1995-10-31T16:57:10Z");
		expect(read({ ...date, ...time, zone: west }).utc).toBe("1995-11-01T06:27:10Z");
		expect(read({ year: 1999, month: 12, day: 31, ...time, zone: west }).utc).toBe(
			"2000-01-01T06:27:10Z",
		);
		expect(read({ year: 2024, month: 3, day: 1, hour: 1, zone: east }).utc).toBe(
			"2024-02-29T19:30:00Z",
		);
		expect(read({ ...date, ...time, zone: east }).issues).toEqual([]);
	});

	test("no zone is read as UTC, with a warning", () => {
		expect(read({ ...date, ...time })).toEqual({
			utc: "1995-10-31T22:27:10Z",
			issues: [
				{
					severity: "warning",
					code: "utc-assumed",
					message: "REV has no time zone: read as UTC",
					line: 7,
					property: "REV",
				},
			],
		});
	});

	test("a date alone is read as midnight UTC, with a warning", () => {
		expect(read(date)).toEqual({
			utc: "1995-10-31T00:00:00Z",
			issues: [
				{
					severity: "warning",
					code: "utc-assumed",
					message: "REV is a date without a time: read as midnight UTC",
					line: 7,
					property: "REV",
				},
			],
		});
	});

	test("an hour alone is that hour sharp", () => {
		expect(read({ ...date, hour: 9, zone: "utc" }).utc).toBe("1995-10-31T09:00:00Z");
	});

	test("a year under 100 is that year, in four digits", () => {
		expect(read({ year: 33, month: 4, day: 3, hour: 15, zone: "utc" }).utc).toBe(
			"0033-04-03T15:00:00Z",
		);
		expect(read({ year: 0, month: 1, day: 1, hour: 0, zone: "utc" }).utc).toBe(
			"0000-01-01T00:00:00Z",
		);
	});

	test("a leap second is the first of the next minute", () => {
		expect(
			read({ year: 2016, month: 12, day: 31, hour: 23, minute: 59, second: 60, zone: "utc" })
				.utc,
		).toBe("2017-01-01T00:00:00Z");
	});

	test("what names no instant in four digits of year is not read, and nothing is said", () => {
		const none = { utc: undefined, issues: [] };
		expect(read({ month: 10, day: 31, ...time, zone: "utc" })).toEqual(none);
		expect(read({ year: 1995, month: 10 })).toEqual(none);
		expect(read({ ...time, zone: "utc" })).toEqual(none);
		const before = {
			year: 0,
			month: 1,
			day: 1,
			hour: 0,
			zone: { sign: 1, hours: 1, minutes: 0 },
		};
		expect(read(before as DateAndOrTime)).toEqual(none);
		const after = {
			year: 9999,
			month: 12,
			day: 31,
			hour: 23,
			zone: { sign: -1, hours: 1, minutes: 0 },
		};
		expect(read(after as DateAndOrTime)).toEqual(none);
	});

	test("a field out of its range is a fault of the caller's model", () => {
		for (const fault of [{ day: 30, month: 2 }, { month: 13 }, { hour: 25 }, { minute: 75 }]) {
			expect(() => read({ ...date, ...time, zone: "utc", ...fault })).toThrow(RangeError);
		}
		const zone = { sign: 1, hours: 99, minutes: 0 } as const;
		expect(() => read({ ...date, ...time, zone })).toThrow(RangeError);
	});
});
