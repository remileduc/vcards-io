import type { Anniversary, Card } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { said, written } from "../helpers/export.js";

function datesOf(anniversaries: Record<string, unknown>) {
	const { lines, issues } = written({ anniversaries } as Partial<Card>, "rfc");
	return { lines: lines.slice(1), issues: said(issues) };
}

const OTHER = "remileduc.github.io:other";
const info = (code: string, path: string) => ({ severity: "info", code, path });
const refused = (path: string) => ({ severity: "error", code: "not-exported", path });
const second = (path: string) => ({ severity: "warning", code: "export-altered", path });

describe("anniversaries", () => {
	test("the kind says the property, a date of no kind of RFC 9553 being an X-ABDATE", () => {
		const date = { year: 1990, month: 4, day: 15 };
		expect(
			datesOf({
				d1: { kind: "birth", date },
				d2: { kind: "death", date: { year: 2070 } },
				d3: { kind: "wedding", date: { year: 2015, month: 6 } },
				d4: { kind: OTHER, date: { month: 12, day: 24 } },
			}),
		).toEqual({
			lines: ["BDAY:19900415", "DEATHDATE:2070", "ANNIVERSARY:2015-06", "X-ABDATE:--1224"],
			issues: [],
		});
	});

	test("a Timestamp is written whole", () => {
		const date = { "@type": "Timestamp", utc: "1996-04-15T23:10:00Z" };
		expect(datesOf({ d1: { kind: "birth", date } })).toEqual({
			lines: ["BDAY:19960415T231000Z"],
			issues: [],
		});
	});

	test("a fraction of a second has no place: written to the second, and said", () => {
		const date = { "@type": "Timestamp", utc: "1996-04-15T23:10:00.5Z" };
		expect(datesOf({ d1: { kind: "birth", date } })).toEqual({
			lines: ["BDAY:19960415T231000Z"],
			issues: [second("/anniversaries/d1/date/utc")],
		});
	});

	test("a date no calendar has is left out, with an error", () => {
		expect(
			datesOf({
				d1: { kind: "birth", date: { year: 2023, month: 2, day: 30 } },
				d2: { kind: "birth", date: { month: 13, day: 1 } },
				d3: { kind: "birth", date: { month: 5 } },
				d4: { kind: "birth", date: { year: 2000, day: 5 } },
				d5: { kind: "birth", date: { "@type": "Timestamp", utc: "2000-01-01" } },
			}),
		).toEqual({
			lines: [],
			issues: [
				refused("/anniversaries/d1"),
				refused("/anniversaries/d2"),
				refused("/anniversaries/d3"),
				refused("/anniversaries/d4"),
				refused("/anniversaries/d5/date/utc"),
				refused("/anniversaries/d5"),
			],
		});
	});

	test("a day alone is no date either, though a vCard could say one", () => {
		expect(datesOf({ d1: { kind: "birth", date: { day: 5 } } })).toEqual({
			lines: [],
			issues: [refused("/anniversaries/d1")],
		});
	});

	test("the Gregorian calendar is said; any other the date was entered in has no place", () => {
		const date = { year: 2024, month: 2, day: 29 };
		expect(
			datesOf({
				d1: { kind: "wedding", date: { ...date, calendarScale: "gregorian" } },
				d2: { kind: OTHER, date: { ...date, calendarScale: "hebrew" } },
			}),
		).toEqual({
			lines: ["ANNIVERSARY;CALSCALE=gregorian:20240229", "X-ABDATE:20240229"],
			issues: [info("not-exported", "/anniversaries/d2/date/calendarScale")],
		});
	});

	test("every birth is a BDAY: each after the first is said, RFC 6350 having one", () => {
		const birth = (year: number): Anniversary => ({ kind: "birth", date: { year } });
		expect(datesOf({ d1: birth(1990), d2: birth(1991), d3: birth(1992) })).toEqual({
			lines: ["BDAY:1990", "BDAY:1991", "BDAY:1992"],
			issues: [second("/anniversaries/d2"), second("/anniversaries/d3")],
		});
	});

	test("any number of dates of no kind is written without a word", () => {
		const other = (year: number) => ({ kind: OTHER, date: { year } });
		expect(datesOf({ d1: other(1990), d2: other(1991) }).issues).toEqual([]);
	});

	test("the label of a date is the X-ABLabel of its group", () => {
		const date = { year: 2015, month: 3, day: 6 };
		expect(
			datesOf({ d1: { kind: OTHER, date, "remileduc.github.io:label": "Graduation" } }),
		).toEqual({
			lines: ["item1.X-ABDATE:20150306", "item1.X-ABLABEL:Graduation"],
			issues: [],
		});
	});

	test("the year 1604 with a month reads back as no year: said", () => {
		const date = { year: 1604, month: 3, day: 6 };
		expect(
			datesOf({ d1: { kind: "birth", date }, d2: { kind: OTHER, date: { year: 1604 } } }),
		).toEqual({
			lines: ["BDAY:16040306", "X-ABDATE:1604"],
			issues: [second("/anniversaries/d1")],
		});
	});

	test("nor does 1604 where the date kept another placeholder, which is then the one", () => {
		const vCardParams = { "x-apple-omit-year": "1700" };
		const dates = {
			d1: { kind: "birth", date: { year: 1604, month: 3, day: 6 }, vCardParams },
			d2: { kind: OTHER, date: { year: 1700, month: 3, day: 6 }, vCardParams },
			d3: { kind: OTHER, date: { year: 1604, month: 3 } },
		};
		expect(datesOf(dates).issues).toEqual([
			second("/anniversaries/d2"),
			second("/anniversaries/d3"),
		]);
	});

	test("a date of a kind of a vendor has no place", () => {
		expect(datesOf({ d1: { kind: "example.com:baptism", date: { year: 1990 } } })).toEqual({
			lines: [],
			issues: [info("not-exported", "/anniversaries/d1")],
		});
	});

	describe("places", () => {
		const date = { year: 1990 };

		test("of a birth and of a death: the address in full, else its coordinates", () => {
			expect(
				datesOf({
					d1: {
						kind: "birth",
						date,
						place: { full: "Babs Jensen's birthplace, Mayfield" },
					},
					d2: { kind: "death", date, place: { coordinates: "geo:46.769307,-71.283079" } },
				}),
			).toEqual({
				lines: [
					"BDAY:1990",
					String.raw`BIRTHPLACE:Babs Jensen's birthplace\, Mayfield`,
					"DEATHDATE:1990",
					"DEATHPLACE;VALUE=uri:geo:46.769307,-71.283079",
				],
				issues: [],
			});
		});

		test("what a place holds besides has no place, and its parameters are those of its line", () => {
			const place = {
				full: "Town",
				coordinates: "geo:1,2",
				countryCode: "FR",
				vCardParams: { language: "en" },
			};
			expect(datesOf({ d1: { kind: "birth", date, place } })).toEqual({
				lines: ["BDAY:1990", "BIRTHPLACE;LANGUAGE=en:Town"],
				issues: [
					info("not-exported", "/anniversaries/d1/place/coordinates"),
					info("not-exported", "/anniversaries/d1/place/countryCode"),
				],
			});
		});

		test("a place that is neither has none, nor has the place of a wedding", () => {
			const components = [{ kind: "locality", value: "Town" }];
			expect(
				datesOf({
					d1: { kind: "birth", date, place: { components } },
					d2: { kind: "wedding", date, place: { full: "Town" } },
				}).issues,
			).toEqual([
				info("not-exported", "/anniversaries/d1/place"),
				info("not-exported", "/anniversaries/d2/place"),
			]);
		});

		test("coordinates that are no geo: URI are no place either", () => {
			const place = { coordinates: "46.2,6.1" };
			expect(datesOf({ d1: { kind: "birth", date, place } })).toEqual({
				lines: ["BDAY:1990"],
				issues: [info("not-exported", "/anniversaries/d1/place")],
			});
		});

		test("a date whose kind has no place property is not moved first for the place it holds", () => {
			const wedding = { kind: "wedding", date: { year: 2015 }, place: { full: "Town" } };
			expect(datesOf({ d1: { kind: "birth", date }, d2: wedding })).toEqual({
				lines: ["BDAY:1990", "ANNIVERSARY:2015"],
				issues: [info("not-exported", "/anniversaries/d2/place")],
			});
		});

		test("the import gives a place to the first date of its kind: the one that has it goes first", () => {
			expect(
				datesOf({
					d1: { kind: "birth", date: { year: 1990 } },
					d2: { kind: "birth", date: { year: 1991 }, place: { full: "Town" } },
					d3: { kind: "birth", date: { year: 1992 }, place: { full: "City" } },
				}),
			).toEqual({
				lines: ["BDAY:1991", "BIRTHPLACE:Town", "BDAY:1990", "BDAY:1992"],
				issues: [
					second("/anniversaries/d1"),
					second("/anniversaries/d3"),
					info("not-exported", "/anniversaries/d3/place"),
				],
			});
		});
	});
});
