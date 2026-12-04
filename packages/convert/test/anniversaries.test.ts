import type { DateAndOrTime, VProperty } from "@vcards-io/vcard";
import { describe, expect, test } from "vitest";
import { vcardToJSContact } from "../src/index.js";
import { cardOf, convert } from "./helpers/fixtures.js";

const CARD = { "@type": "Card", version: "2.0" } as const;

describe("the date of an anniversary", () => {
	test.each([
		["a whole date", "BDAY:19960415", { year: 1996, month: 4, day: 15 }],
		[
			"a whole date, as RFC 2426 writes it",
			"BDAY:1996-04-15",
			{ year: 1996, month: 4, day: 15 },
		],
		["a year", "BDAY:1996", { year: 1996 }],
		["a month of a year", "BDAY:1996-04", { year: 1996, month: 4 }],
		["a day of a month", "BDAY:--0415", { month: 4, day: 15 }],
		["a day of a month, as Android writes it", "BDAY:--04-15", { month: 4, day: 15 }],
		["the first year there is", "BDAY:00000101", { year: 0, month: 1, day: 1 }],
		[
			"a point in time",
			"BDAY:19531015T231000Z",
			{ "@type": "Timestamp", utc: "1953-10-15T23:10:00Z" },
		],
		[
			"a point in time, its offset converted",
			"BDAY:19870927T083000-0600",
			{ "@type": "Timestamp", utc: "1987-09-27T14:30:00Z" },
		],
		[
			"a point in time to the hour",
			"BDAY:19870927T08+01",
			{ "@type": "Timestamp", utc: "1987-09-27T07:00:00Z" },
		],
	])("%s", (_what, line, date) => {
		expect(convert(line)).toEqual({
			card: { ...CARD, anniversaries: { date1: { kind: "birth", date } } },
			issues: [],
		});
	});

	test.each([
		["a time without a zone", "BDAY:19960415T102200", { year: 1996, month: 4, day: 15 }],
		["a time in a year no instant has", "BDAY:00000101T00+01", { year: 0, month: 1, day: 1 }],
		["a time on a day of a month", "BDAY:--0415T102200Z", { month: 4, day: 15 }],
		[
			"a time that is of another day in UTC",
			"BDAY:19900101T000000+0100",
			{ year: 1990, month: 1, day: 1 },
		],
	])("%s is dropped with a warning, the date kept", (_what, line, date) => {
		expect(convert(line)).toEqual({
			card: { ...CARD, anniversaries: { date1: { kind: "birth", date } } },
			issues: [
				{
					severity: "warning",
					code: "time-dropped",
					message:
						"The time of BDAY dropped: it is kept only with a whole date and a time zone, on the same day in UTC",
					line: 3,
					property: "BDAY",
				},
			],
		});
	});

	test.each([
		["a month alone", "BDAY:--04"],
		["a day alone", "BDAY:---15"],
		["a time alone", "BDAY:T102200Z"],
		["a text", "BDAY;VALUE=text:circa 1800"],
		["what is no date", "BDAY:soon"],
		["nothing", "BDAY:"],
	])("%s is no date of an anniversary and is kept as it is", (_what, line) => {
		const { card, issues } = convert(line);
		expect(card.anniversaries).toBeUndefined();
		expect(card.vCardProps).toHaveLength(1);
		expect(issues).toEqual([]);
	});

	test.each<[string, DateAndOrTime]>([
		["a date alone", { year: 1990, month: 13, day: 1 }],
		["a day its month has not", { year: 1990, month: 2, day: 30 }],
		["a point in time", { year: 1990, month: 13, day: 1, hour: 1, zone: "utc" }],
		["a date whose time is not read", { year: 1990, month: 1, day: 1, hour: 25 }],
	])("%s out of range is a fault of the caller's model", (_what, value) => {
		const bday: VProperty = {
			group: null,
			name: "BDAY",
			params: new Map(),
			value: { kind: "date-and-or-time", value, raw: "" },
		};
		expect(() => vcardToJSContact({ version: "4.0", properties: [bday] })).toThrow(RangeError);
	});
});

describe("CALSCALE", () => {
	test("is the calendarScale of a date counted in the Gregorian calendar", () => {
		expect(cardOf("BDAY;CALSCALE=GREGORIAN:19960415").anniversaries).toEqual({
			date1: {
				kind: "birth",
				date: { year: 1996, month: 4, day: 15, calendarScale: "gregorian" },
			},
		});
	});

	test("stays a parameter beside a point in time, which has no calendar", () => {
		expect(cardOf("BDAY;CALSCALE=gregorian:19531015T231000Z").anniversaries).toEqual({
			date1: {
				kind: "birth",
				date: { "@type": "Timestamp", utc: "1953-10-15T23:10:00Z" },
				vCardParams: { calscale: "gregorian" },
			},
		});
	});

	test("of another calendar leaves the date as it is: its numbers are not Gregorian", () => {
		const lines = [
			"BDAY;CALSCALE=chinese:19960415",
			"BDAY;CALSCALE=gregorian,chinese:19960415",
		];
		for (const line of lines) {
			const card = cardOf(line);
			expect(card.anniversaries, line).toBeUndefined();
			expect(card.vCardProps, line).toHaveLength(1);
		}
	});
});

describe("the anniversaries of a card", () => {
	test("are a birth, a death and a wedding, by the name of the property", () => {
		const lines = ["ANNIVERSARY:19860201", "DEATHDATE:19960415", "BDAY:19531015"];
		expect(cardOf(...lines).anniversaries).toEqual({
			date1: { kind: "wedding", date: { year: 1986, month: 2, day: 1 } },
			date2: { kind: "death", date: { year: 1996, month: 4, day: 15 } },
			date3: { kind: "birth", date: { year: 1953, month: 10, day: 15 } },
		});
	});

	test("are every date of the card, in the order of the file", () => {
		const lines = ["BDAY:19531015", "ANNIVERSARY:19860201", "BDAY:--0415", "ANNIVERSARY:2001"];
		expect(Object.values(cardOf(...lines).anniversaries ?? {})).toEqual([
			{ kind: "birth", date: { year: 1953, month: 10, day: 15 } },
			{ kind: "wedding", date: { year: 1986, month: 2, day: 1 } },
			{ kind: "birth", date: { month: 4, day: 15 } },
			{ kind: "wedding", date: { year: 2001 } },
		]);
	});

	test("keep what the line says besides, and its group while it ties something", () => {
		const lines = ["item1.BDAY;PREF=1;X-A=b;ALTID=1:19531015", "item1.X-FOO:1"];
		expect(cardOf(...lines).anniversaries).toEqual({
			date1: {
				kind: "birth",
				date: { year: 1953, month: 10, day: 15 },
				vCardParams: { pref: "1", "x-a": "b", altid: "1", group: "item1" },
			},
		});
	});
});

describe("BIRTHPLACE and DEATHPLACE", () => {
	const BORN = { kind: "birth", date: { year: 1953, month: 10, day: 15 } };

	test("are the place of the birth and of the death, wherever they stand in the card", () => {
		const lines = [
			"DEATHPLACE:Aboard the Titanic\\, near Newfoundland",
			"BIRTHPLACE;VALUE=uri:geo:46.769307,-71.283079",
			"BDAY:19531015",
			"DEATHDATE:19960415",
		];
		expect(convert(...lines)).toEqual({
			card: {
				...CARD,
				anniversaries: {
					date1: { ...BORN, place: { coordinates: "geo:46.769307,-71.283079" } },
					date2: {
						kind: "death",
						date: { year: 1996, month: 4, day: 15 },
						place: { full: "Aboard the Titanic, near Newfoundland" },
					},
				},
			},
			issues: [],
		});
	});

	test("keep their parameters and their group on the Address they make", () => {
		const lines = [
			"BDAY:19531015",
			"item1.BIRTHPLACE;LANGUAGE=en;X-A=1:Quebec",
			"item1.X-FOO:1",
		];
		expect(cardOf(...lines).anniversaries).toEqual({
			date1: {
				...BORN,
				place: {
					full: "Quebec",
					vCardParams: { language: "en", "x-a": "1", group: "item1" },
				},
			},
		});
	});

	test("go with the first date that reads, and the first place that reads goes", () => {
		const lines = [
			"BDAY;VALUE=text:circa 1953",
			"BIRTHPLACE;VALUE=uri:https://a.example/hospital.vcf",
			"BDAY:19531015",
			"BDAY:--1015",
			"BIRTHPLACE:Quebec",
			"BIRTHPLACE:Montreal",
		];
		expect(cardOf(...lines)).toEqual({
			...CARD,
			anniversaries: {
				date1: { ...BORN, place: { full: "Quebec" } },
				date2: { kind: "birth", date: { month: 10, day: 15 } },
			},
			vCardProps: [
				["bday", {}, "text", "circa 1953"],
				["birthplace", {}, "uri", "https://a.example/hospital.vcf"],
				["birthplace", {}, "text", "Montreal"],
			],
		});
	});

	test("are kept as they are without the date they are the place of", () => {
		const lines = ["BIRTHPLACE:Quebec", "DEATHDATE:19960415", "ANNIVERSARY:19860201"];
		const card = cardOf(...lines);
		expect(Object.values(card.anniversaries ?? {}).map((entry) => entry.place)).toEqual([
			undefined,
			undefined,
		]);
		expect(card.vCardProps).toEqual([["birthplace", {}, "text", "Quebec"]]);
	});
});
