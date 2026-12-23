import { describe, expect, test } from "vitest";
import {
	groupAllocator,
	groupIndex,
	type Issue,
	parseVCards,
	propertyId,
	RELATION_MAPPINGS,
	relationMappingForAndroid,
	relationMappingForLabel,
	upgradeTo40,
	type VCard,
	type VCardVersion,
	type VProperty,
} from "../src/index.js";

const codes = (issues: Issue[]) => issues.map((i) => i.code);
const params = (p: VProperty | undefined) => Object.fromEntries(p?.params ?? []);
const first = (p: VProperty, name: string) => p.params.get(name)?.[0];
const names = (props: VProperty[]) => props.map(propertyId);

function source(version: VCardVersion | null, ...lines: string[]): VCard {
	const head = version === null ? [] : [`VERSION:${version}`];
	const text = ["BEGIN:VCARD", ...head, ...lines, "END:VCARD"].join("\r\n");
	const card = parseVCards(text).cards[0];
	if (card === undefined) throw new Error(`no card parsed from ${text}`);
	return card;
}

/** Upgrades one card; `props` leaves FN out. */
function upgrade(version: VCardVersion | null, ...lines: string[]) {
	const result = upgradeTo40(source(version, "FN:A", ...lines));
	return {
		props: result.card.properties.filter((p) => p.name !== "FN"),
		issues: result.issues,
	};
}

function only(version: VCardVersion | null, ...lines: string[]): VProperty {
	const { props } = upgrade(version, ...lines);
	if (props.length !== 1) throw new Error(`expected one property, got ${names(props)}`);
	return props[0] as VProperty;
}

/** An AOSP row: MIME type then data1..data15, the trailing slots empty. */
function android(mime: string, ...data: string[]): string {
	const slots = [...data, ...Array<string>(15 - data.length).fill("")];
	return `X-ANDROID-CUSTOM:vnd.android.cursor.item/${mime};${slots.join(";")}`;
}

describe("relation table", () => {
	test("covers every Android type number once and maps Apple and Google labels", () => {
		expect(new Set(RELATION_MAPPINGS.map((r) => r.android)).size).toBe(
			RELATION_MAPPINGS.length,
		);
		expect([...RELATION_MAPPINGS.map((r) => r.android)].sort((a, b) => a - b)).toEqual(
			Array.from({ length: 15 }, (_, i) => i),
		);
		expect(relationMappingForAndroid(8)?.type).toBe("x-mother");
		expect(relationMappingForAndroid(12)?.type).toBe("kin");
		expect(relationMappingForAndroid(99)).toBeUndefined();
		expect(relationMappingForLabel("Mother")?.type).toBe("x-mother");
		expect(relationMappingForLabel("REFERRED_BY")?.type).toBe("x-referred-by");
		expect(relationMappingForLabel("domestic-partner")?.android).toBe(4);
		expect(relationMappingForLabel("RELATIVE")?.type).toBe("kin");
		expect(relationMappingForLabel("Other")).toBeUndefined();
	});
});

describe("Android X-ANDROID-CUSTOM", () => {
	test("nickname rows become NICKNAME with the vendor kind in X-KIND", () => {
		expect(only("2.1", android("nickname", "Bob", "1"))).toMatchObject({
			name: "NICKNAME",
			value: { kind: "text-list", values: ["Bob"] },
		});
		expect(params(only("2.1", android("nickname", "Bob", "1")))).toEqual({});
		expect(params(only("2.1", android("nickname", "Bob", "")))).toEqual({});
		expect(params(only("2.1", android("nickname", "Bob", "2")))).toEqual({
			"X-KIND": ["other"],
		});
		expect(params(only("2.1", android("nickname", "Bob", "3")))).toEqual({
			"X-KIND": ["maiden"],
		});
		expect(params(only("2.1", android("nickname", "Bob", "4")))).toEqual({
			"X-KIND": ["short"],
		});
		expect(params(only("2.1", android("nickname", "Bob", "5")))).toEqual({
			"X-KIND": ["initials"],
		});
		expect(codes(upgrade("2.1", android("nickname", "Bob", "1")).issues)).toEqual([
			"android-nickname",
		]);
	});

	test("the label of a custom nickname is the X-ABLabel of its group, as Apple writes one", () => {
		const { props, issues } = upgrade(
			"2.1",
			"item1.TEL:1",
			android("nickname", "Bob", "0", "Gamer tag"),
			android("nickname", "Rob", "0", " "),
		);
		expect(names(props)).toEqual([
			"item1.TEL",
			"item2.NICKNAME",
			"item2.X-ABLABEL",
			"NICKNAME",
		]);
		expect(params(props[1])).toEqual({ "X-KIND": ["custom"] });
		expect(props[2]?.value).toEqual({ kind: "text", value: "Gamer tag" });
		expect(params(props[2])).toEqual({});
		expect(params(props[3])).toEqual({ "X-KIND": ["custom"] });
		expect(issues.map((issue) => issue.message)).toEqual([
			'Android nickname rewritten as NICKNAME;X-KIND="custom"',
			'Android nickname rewritten as NICKNAME;X-KIND="custom"',
		]);
	});

	test("a quoted-printable row decodes and loses CHARSET and ENCODING", () => {
		const nick = only(
			"2.1",
			"X-ANDROID-CUSTOM;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:vnd.android.cursor.item/nickname;=41=6D=62=72=65=2D=C3=A9=6C=69=65;=31;;;;;;;;;;;;;",
		);
		expect(nick.value).toEqual({ kind: "text-list", values: ["Ambre-élie"] });
		expect(params(nick)).toEqual({});
	});

	test("rows with an empty name or an unknown type are kept raw", () => {
		expect(only("2.1", android("nickname", "", "1")).name).toBe("X-ANDROID-CUSTOM");
		const { props, issues } = upgrade("2.1", android("nickname", "Bob", "9"));
		expect(props[0]?.name).toBe("X-ANDROID-CUSTOM");
		expect(issues).toEqual([
			expect.objectContaining({ severity: "warning", code: "android-custom-unknown-type" }),
		]);
	});

	test("event rows: every anniversary and birthday, the other kinds in Apple's shape", () => {
		const { props, issues } = upgrade(
			"2.1",
			android("contact_event", "2015-03-04", "1"),
			android("contact_event", "2016-03-04", "1"),
			android("contact_event", "--03-05", "3"),
			android("contact_event", "2015-03-06", "2"),
			android("contact_event", "2015-03-07", "0", "Date Perso"),
			android("contact_event", "2015-03-08", "0"),
		);
		expect(names(props)).toEqual([
			"ANNIVERSARY",
			"ANNIVERSARY",
			"BDAY",
			"X-ABDATE",
			"item1.X-ABDATE",
			"item1.X-ABLABEL",
			"X-ABDATE",
		]);
		expect(props[0]?.value).toEqual({
			kind: "date-and-or-time",
			value: { year: 2015, month: 3, day: 4 },
			raw: "2015-03-04",
		});
		expect(props[2]?.value).toMatchObject({ value: { month: 3, day: 5 }, raw: "--03-05" });
		expect(props[4]?.value).toMatchObject({ value: { year: 2015, month: 3, day: 7 } });
		expect(props[5]?.value).toEqual({ kind: "text", value: "Date Perso" });
		expect(params(props[5])).toEqual({});
		expect(codes(issues)).toEqual(Array.from({ length: 6 }, () => "android-event"));
	});

	test("a custom event takes a group no property of the card has", () => {
		const { props } = upgrade(
			"2.1",
			"item4.TEL:1",
			android("contact_event", "2015-03-07", "0", "First"),
			android("contact_event", "2015-03-08", "0", "Second"),
		);
		expect(names(props)).toEqual([
			"item4.TEL",
			"item5.X-ABDATE",
			"item5.X-ABLABEL",
			"item6.X-ABDATE",
			"item6.X-ABLABEL",
		]);
	});

	test("a custom event steps over a group whose number is too long to count", () => {
		const { props } = upgrade(
			"2.1",
			"item999999999.TEL:1",
			"item1000000000.EMAIL:a@b.example",
			android("contact_event", "2015-03-07", "0", "First"),
		);
		expect(names(props).slice(2)).toEqual([
			"item1000000001.X-ABDATE",
			"item1000000001.X-ABLABEL",
		]);
	});

	test("the allocator counts the names it could give and keeps no other, however long", () => {
		const long = "g".repeat(20_000);
		const next = groupAllocator(["item2", null, "home", long, "item0003", `item${long}`]);
		expect([next(), next()]).toEqual(["item4", "item5"]);
		// Kept in a Set, 5000 names of one length cost 18 s: V8 hashes a long string by its length.
		const many = Array.from({ length: 5000 }, (_, index) => `${long}${index + 5000}`);
		const start = performance.now();
		expect(groupAllocator(many)()).toBe("item1");
		expect(performance.now() - start).toBeLessThan(5000);
	});

	test("the index finds a group by its name, however long the names and however many", () => {
		const name = (index: number) => `${"g".repeat(20_000)}${index + 5000}`;
		const lines = Array.from({ length: 5000 }, (_, index) => `TEL:${index}`);
		const card = source("3.0", ...lines, "X-ABLabel:Boat", "EMAIL:a@b");
		// Named once read: a file of these names is over the cap of the parser.
		for (const [at, p] of card.properties.entries()) p.group = name(at < 5000 ? at : 7);
		// Keyed by the names, 5000 of one length cost as the Set above: by their tokens.
		const start = performance.now();
		const index = groupIndex(card);
		const sizes = lines.map((_, at) => index.get(name(at))?.members.length);
		expect(performance.now() - start).toBeLessThan(5000);
		expect(sizes).toEqual(lines.map((_, at) => (at === 7 ? 2 : 1)));
		expect(index.get(name(7))?.label?.value).toEqual({ kind: "text", value: "Boat" });
		expect(index.get(name(5000))).toBeUndefined();
	});

	test("a custom event leaves its group for its label, and only a custom one has a label", () => {
		const { props, issues } = upgrade(
			"2.1",
			"item4.TEL:1",
			`item4.${android("contact_event", "2015-03-07", "0", "First")}`,
			android("contact_event", "2015-03-04", "1", "Stale"),
			android("contact_event", "2015-03-05", "2", "Stale"),
			android("contact_event", "2015-03-06", "3", "Stale"),
		);
		// In `item4` the label would be that of the phone too.
		expect(names(props)).toEqual([
			"item4.TEL",
			"item5.X-ABDATE",
			"item5.X-ABLABEL",
			"ANNIVERSARY",
			"X-ABDATE",
			"BDAY",
		]);
		// Android shows no label on those three: the text is said in the issue, and gone.
		expect(issues.map((issue) => issue.message)).toEqual([
			"Android event rewritten as X-ABDATE",
			'Android event rewritten as ANNIVERSARY, its unused label "Stale" dropped',
			'Android event rewritten as X-ABDATE, its unused label "Stale" dropped',
			'Android event rewritten as BDAY, its unused label "Stale" dropped',
		]);
	});

	test("the label of a nickname or relation that is not custom is said, not kept", () => {
		const { props, issues } = upgrade(
			"2.1",
			android("nickname", "Nick", "3", "Stale"),
			android("relation", "Rel", "8", "Stale"),
		);
		expect(names(props)).toEqual(["NICKNAME", "RELATED"]);
		expect(issues.map((issue) => issue.message)).toEqual([
			'Android nickname rewritten as NICKNAME;X-KIND="maiden", its unused label "Stale" dropped',
			'Android relation rewritten as RELATED;TYPE=x-mother, its unused label "Stale" dropped',
		]);
	});

	test("a birthday row beside a BDAY is one more BDAY; a bad date warns", () => {
		const kept = upgrade("2.1", "BDAY:1989-02-02", android("contact_event", "2015-03-04", "3"));
		expect(kept.props.map((p) => p.name)).toEqual(["BDAY", "BDAY"]);
		expect(codes(kept.issues)).toEqual(["android-event"]);
		const bad = upgrade("2.1", android("contact_event", "next spring", "1"));
		expect(bad.props[0]?.name).toBe("X-ANDROID-CUSTOM");
		expect(bad.issues).toEqual([
			expect.objectContaining({ severity: "warning", code: "vendor-date-invalid" }),
		]);
	});

	test("relation rows become RELATED;VALUE=text with the mapped TYPE", () => {
		for (const relation of RELATION_MAPPINGS.filter((r) => r.android !== 0)) {
			const related = only("2.1", android("relation", "Someone", String(relation.android)));
			expect(related, relation.type).toMatchObject({
				group: null,
				name: "RELATED",
				value: { kind: "text", value: "Someone" },
			});
			expect(params(related), relation.type).toEqual({
				TYPE: [relation.type],
				VALUE: ["text"],
			});
		}
	});

	test("a custom relation gets x-custom and its label as a grouped X-ABLabel", () => {
		const { props, issues } = upgrade(
			"2.1",
			"item2.TEL:1",
			android("relation", "Bob", "0", "Roommate"),
			android("relation", "Eve", "0", ""),
		);
		expect(names(props)).toEqual(["item2.TEL", "item3.RELATED", "item3.X-ABLABEL", "RELATED"]);
		expect(params(props[1])).toEqual({ TYPE: ["x-custom"], VALUE: ["text"] });
		expect(props[2]?.value).toEqual({ kind: "text", value: "Roommate" });
		expect(params(props[3])).toEqual({ TYPE: ["x-custom"], VALUE: ["text"] });
		expect(codes(issues)).toEqual(["android-relation", "android-relation"]);
	});

	test("unknown relation types and other MIME types are kept raw", () => {
		const { props, issues } = upgrade(
			"2.1",
			android("relation", "Bob", "42"),
			android("group_membership", "7"),
			"X-ANDROID-CUSTOM:not a mime;x",
		);
		expect(props.map((p) => p.name)).toEqual([
			"X-ANDROID-CUSTOM",
			"X-ANDROID-CUSTOM",
			"X-ANDROID-CUSTOM",
		]);
		expect(codes(issues)).toEqual(["android-custom-unknown-type"]);
	});
});

describe("legacy instant messaging", () => {
	test.each([
		["X-AIM", "AIM", "aim"],
		["X-MSN", "MSN", "msnim"],
		["X-YAHOO", "Yahoo", "ymsgr"],
		["X-ICQ", "ICQ", "icq"],
		["X-JABBER", "Jabber", "xmpp"],
		["X-SKYPE", "Skype", "skype"],
		["X-SKYPE-USERNAME", "Skype", "skype"],
		["X-GOOGLE-TALK", "GoogleTalk", "xmpp"],
		["X-GTALK", "GoogleTalk", "xmpp"],
		["X-QQ", "QQ", "qq"],
		["X-NETMEETING", "NetMeeting", "callto"],
	])("%s becomes IMPP;SERVICE-TYPE=%s with a %s: URI", (name, service, scheme) => {
		const impp = only("3.0", `${name};TYPE=home;TYPE=pref:some.one`);
		expect(impp).toMatchObject({
			name: "IMPP",
			value: { kind: "uri", value: `${scheme}:some.one` },
		});
		expect(params(impp)).toEqual({ TYPE: ["home"], PREF: ["1"], "SERVICE-TYPE": [service] });
	});

	test("handles are percent-encoded, an existing scheme is not doubled, empty ones stay", () => {
		expect(only("3.0", "X-SKYPE:some one").value).toEqual({
			kind: "uri",
			value: "skype:some%20one",
		});
		expect(only("3.0", "X-SKYPE:skype:someone").value).toEqual({
			kind: "uri",
			value: "skype:someone",
		});
		expect(only("3.0", "X-JABBER:user@example.org").value).toEqual({
			kind: "uri",
			value: "xmpp:user@example.org",
		});
		expect(only("3.0", "X-AIM:").name).toBe("X-AIM");
	});

	test("URI delimiters in a handle are encoded so the URI decodes back to the handle", () => {
		expect(only("3.0", "X-AIM:bob#1").value).toEqual({ kind: "uri", value: "aim:bob%231" });
		expect(only("3.0", "X-ICQ:50%").value).toEqual({ kind: "uri", value: "icq:50%25" });
		expect(only("3.0", "X-JABBER:a%40b@x?y").value).toEqual({
			kind: "uri",
			value: "xmpp:a%2540b@x%3Fy",
		});
		expect(only("3.0", "X-SKYPE:éà").value).toEqual({
			kind: "uri",
			value: "skype:%C3%A9%C3%A0",
		});
	});

	test("a handle that cannot be a URI is kept with a warning", () => {
		const card = source("3.0", "FN:A", "X-AIM:x");
		const aim = card.properties.find((p) => p.name === "X-AIM");
		if (aim !== undefined) aim.value = { kind: "text", value: "lone \ud800 surrogate" };
		const { issues, card: result } = upgradeTo40(card);
		expect(result.properties.map((p) => p.name)).toEqual(["FN", "X-AIM"]);
		expect(issues).toEqual([
			expect.objectContaining({ severity: "warning", code: "impp-handle-invalid" }),
		]);
	});

	test("X-SIP, X-SKYPE-PSTNNUMBER and X-TWITTER have their own targets", () => {
		const sip = only("2.1", "X-SIP:appel-internet");
		expect(sip).toMatchObject({
			name: "IMPP",
			value: { kind: "uri", value: "sip:appel-internet" },
		});
		expect(params(sip)).toEqual({});
		expect(only("2.1", "X-SIP:sip:a@b").value).toEqual({ kind: "uri", value: "sip:a@b" });
		const tel = only("2.1", "X-SKYPE-PSTNNUMBER:+1 555");
		expect(tel).toMatchObject({ name: "TEL", value: { kind: "text", value: "+1 555" } });
		expect(params(tel)).toEqual({ TYPE: ["x-skype"] });
		const twitter = only("3.0", "X-TWITTER:jack");
		expect(twitter).toMatchObject({
			name: "SOCIALPROFILE",
			value: { kind: "text", value: "jack" },
		});
		expect(params(twitter)).toEqual({ "SERVICE-TYPE": ["Twitter"], VALUE: ["text"] });
		// One code per target, so a string table can say what the property became.
		expect(
			["X-SIP:a", "X-SKYPE-PSTNNUMBER:+1", "X-TWITTER:jack"].map(
				(line) => upgrade("3.0", line).issues[0]?.code,
			),
		).toEqual(["legacy-im-to-impp", "legacy-im-to-tel", "legacy-im-to-socialprofile"]);
	});

	test("Apple's X-SERVICE-TYPE on IMPP becomes SERVICE-TYPE", () => {
		const impp = only("3.0", "item1.IMPP;X-SERVICE-TYPE=Skype;type=pref:skype:user");
		expect(params(impp)).toEqual({ PREF: ["1"], "SERVICE-TYPE": ["Skype"] });
		expect(params(only("3.0", "IMPP;X-SERVICE-TYPE=Skype;SERVICE-TYPE=Other:skype:u"))).toEqual(
			{
				"SERVICE-TYPE": ["Other"],
			},
		);
	});
});

describe("Apple dates", () => {
	test("the placeholder year 1604 is dropped, flagged or not", () => {
		const flagged = only("3.0", "BDAY;X-APPLE-OMIT-YEAR=1604:1604-04-15");
		expect(flagged.value).toEqual({
			kind: "date-and-or-time",
			value: { month: 4, day: 15 },
			raw: "--0415",
		});
		expect(params(flagged)).toEqual({});
		expect(only("3.0", "BDAY;value=date:1604-02-02").value).toMatchObject({ raw: "--0202" });
		expect(only("3.0", "item1.X-ABDATE:1604-12-25").value).toMatchObject({ raw: "--1225" });
		expect(codes(upgrade("3.0", "BDAY:1604-02-02").issues)).toEqual(["omit-year"]);
	});

	test("a real year, a mismatched flag or a bare year are left alone", () => {
		expect(only("3.0", "BDAY:1985-04-12").value).toMatchObject({ value: { year: 1985 } });
		expect(only("3.0", "BDAY;X-APPLE-OMIT-YEAR=1604:2015-04-12").value).toMatchObject({
			value: { year: 2015 },
		});
		expect(params(only("3.0", "BDAY;X-APPLE-OMIT-YEAR=1604:2015-04-12"))).toEqual({
			"X-APPLE-OMIT-YEAR": ["1604"],
		});
		expect(only("3.0", "BDAY:1604").value).toMatchObject({ value: { year: 1604 } });
	});

	test("every X-ABDATE labelled Anniversary is an ANNIVERSARY; Other is no label", () => {
		const { props, issues } = upgrade(
			"3.0",
			"item1.X-ABDATE;type=pref:2013-03-12",
			"item1.X-ABLabel:_$!<Anniversary>!$_",
			"item2.X-ABDATE:2012-03-12",
			"item2.X-ABLabel:_$!<Other>!$_",
			"item3.X-ABDATE:2006-03-12",
			"item3.X-ABLabel:Customdate",
			"item4.X-ABDATE:2001-01-01",
			"item4.X-ABLabel:_$!<Anniversary>!$_",
		);
		expect(names(props)).toEqual([
			"item1.ANNIVERSARY",
			"item2.X-ABDATE",
			"item3.X-ABDATE",
			"item3.X-ABLABEL",
			"item4.ANNIVERSARY",
		]);
		expect(params(props[0])).toEqual({ PREF: ["1"] });
		expect(codes(issues)).toEqual([
			"pref-to-param",
			"abdate-to-anniversary",
			"ablabel-dropped",
			"abdate-to-anniversary",
		]);
	});
});

describe("Android's Other type", () => {
	test("X-OTHER on any other property is a label like another: Android writes it for none", () => {
		const { props, issues } = upgrade("2.1", "EMAIL;X-other;HOME:a@b.example", "TEL;X-OTHER:1");
		expect(props.map(params)).toEqual([{ TYPE: ["X-other", "home"] }, { TYPE: ["X-OTHER"] }]);
		expect(codes(issues)).not.toContain("android-other-type");
	});

	test("X-OTHER on an ADR is TYPE=other, as Apple's Other label is, in any case", () => {
		const { props, issues } = upgrade(
			"2.1",
			"ADR;X-OTHER;PREF:;;1 Main St;;;;",
			"ADR;x-Other;HOME:;;2 Main St;;;;",
			"ADR;OTHER;X-OTHER:;;3 Main St;;;;",
			"ADR;X-OTHERS:;;4 Main St;;;;",
		);
		expect(props.map(params)).toEqual([
			{ PREF: ["1"], TYPE: ["other"] },
			{ TYPE: ["home", "other"] },
			{ TYPE: ["other"] },
			{ TYPE: ["X-OTHERS"] },
		]);
		expect(codes(issues).filter((code) => code === "android-other-type")).toHaveLength(3);
		const apple = upgrade("3.0", "item1.ADR:;;1 Main St;;;;", "item1.X-ABLabel:_$!<Other>!$_");
		expect(params(apple.props[0])).toMatchObject({ TYPE: ["other"] });
	});
});

describe("Android's company and department", () => {
	const components = (p: VProperty | undefined) =>
		p?.value.kind === "structured" ? p.value.components : undefined;

	test("an escaped semicolon in a 2.1 ORG is the separator AOSP escapes: read as one", () => {
		const { props, issues } = upgrade("2.1", "ORG:Example, Inc.\\;Research");
		expect(props.map(components)).toEqual([[["Example, Inc."], ["Research"]]]);
		expect(codes(issues)).toEqual(["android-org-separator"]);
	});

	test("the first one alone: Android holds a company and one department", () => {
		const { props } = upgrade("2.1", "ORG:A\\;B\\;C");
		expect(props.map(components)).toEqual([[["A"], ["B;C"]]]);
	});

	test("a separator that is one, or a semicolon with nothing on a side, is left as read", () => {
		const { props, issues } = upgrade(
			"2.1",
			"ORG:A;B\\;C",
			"ORG:A\\;B;C",
			"ORG:\\;B",
			"ORG:A\\;",
			"ORG;ENCODING=QUOTED-PRINTABLE:=41=3B=42",
			// AOSP trims the company and the department: beside a space it is one of a name.
			"ORG:Foo\\; Bar Ltd",
			"ORG:Foo \\;Bar",
		);
		expect(props.map(components)).toEqual([
			[["A"], ["B;C"]],
			[["A;B"], ["C"]],
			[[";B"]],
			[["A;"]],
			[["A"], ["B"]],
			[["Foo; Bar Ltd"]],
			[["Foo ;Bar"]],
		]);
		expect(codes(issues)).toEqual([]);
	});

	test("in 3.0 and 4.0 an escaped semicolon is one of the name", () => {
		for (const version of ["3.0", "4.0"] as const) {
			const { props, issues } = upgrade(version, "ORG:A\\;B");
			expect(props.map(components)).toEqual([[["A;B"]]]);
			expect(codes(issues)).toEqual([]);
		}
	});

	test("a card read twice is read the same: the rule is of the 2.1 source", () => {
		const once = upgradeTo40(source("2.1", "FN:A", "ORG:A\\;B\\;C")).card;
		const twice = upgradeTo40(once);
		expect(twice.card).toEqual(once);
		expect(twice.issues).toEqual([]);
	});
});

describe("Apple dates beside something else", () => {
	test("another label of Apple's list is no Anniversary: the date keeps it", () => {
		const { props, issues } = upgrade(
			"3.0",
			"item1.X-ABDATE:2012-03-12",
			"item1.X-ABLabel:_$!<Home>!$_",
		);
		expect(names(props)).toEqual(["item1.X-ABDATE", "item1.X-ABLABEL"]);
		expect(issues).toEqual([]);
	});

	test("Other beside another property of the group is the TYPE of both", () => {
		const { props, issues } = upgrade(
			"3.0",
			"item1.X-ABDATE:2012-03-12",
			"item1.TEL:1",
			"item1.X-ABLabel:_$!<Other>!$_",
		);
		expect(names(props)).toEqual(["item1.X-ABDATE", "item1.TEL"]);
		expect(props.map(params)).toEqual([{ TYPE: ["other"] }, { TYPE: ["other"] }]);
		expect(codes(issues)).toEqual(["ablabel-to-type"]);
	});

	test("Anniversary beside another property stays its label; dates alone share a drop", () => {
		const beside = upgrade(
			"3.0",
			"item1.X-ABDATE:2000-01-02",
			"item1.URL:https://a.example",
			"item1.X-ABLabel:_$!<Anniversary>!$_",
		);
		expect(names(beside.props)).toEqual(["item1.ANNIVERSARY", "item1.URL", "item1.X-ABLABEL"]);
		expect(codes(beside.issues)).toEqual(["abdate-to-anniversary"]);
		for (const word of ["Anniversary", "Other"]) {
			const alone = upgrade(
				"3.0",
				"item1.X-ABDATE:2000-01-02",
				"item1.X-ABDATE:2001-01-02",
				`item1.X-ABLabel:_$!<${word}>!$_`,
			);
			expect(alone.props.map((p) => p.name).includes("X-ABLABEL"), word).toBe(false);
		}
	});
});

describe("Apple related names", () => {
	test("built-in and Google labels map to a TYPE and are consumed", () => {
		const { props } = upgrade(
			"3.0",
			"item1.X-ABRELATEDNAMES;type=pref:Mum",
			"item1.X-ABLabel:_$!<Mother>!$_",
			"item2.X-ABRELATEDNAMES:Cousin",
			"item2.X-ABLabel:RELATIVE",
		);
		expect(names(props)).toEqual(["item1.RELATED", "item2.RELATED"]);
		expect(params(props[0])).toEqual({ PREF: ["1"], TYPE: ["x-mother"], VALUE: ["text"] });
		expect(props[0]?.value).toEqual({ kind: "text", value: "Mum" });
		expect(params(props[1])).toEqual({ TYPE: ["kin"], VALUE: ["text"] });
	});

	test("Other has no TYPE, custom text keeps its label as x-custom, no label no TYPE", () => {
		const { props } = upgrade(
			"3.0",
			"item1.X-ABRELATEDNAMES:Someone",
			"item1.X-ABLabel:_$!<Other>!$_",
			"item2.X-ABRELATEDNAMES:Bob",
			"item2.X-ABLabel:Roommate",
			"X-ABRELATEDNAMES:Eve",
		);
		expect(names(props)).toEqual([
			"item1.RELATED",
			"item2.RELATED",
			"item2.X-ABLABEL",
			"RELATED",
		]);
		expect(params(props[0])).toEqual({ VALUE: ["text"] });
		expect(params(props[1])).toEqual({ TYPE: ["x-custom"], VALUE: ["text"] });
		expect(params(props[3])).toEqual({ VALUE: ["text"] });
	});

	test("an existing TYPE is kept beside the relation type", () => {
		const related = only(
			"3.0",
			"item1.X-ABRELATEDNAMES;TYPE=home:Jane",
			"item1.X-ABLabel:_$!<Mother>!$_",
		);
		expect(params(related)).toEqual({ TYPE: ["home", "x-mother"], VALUE: ["text"] });
		const custom = upgrade(
			"3.0",
			"item1.X-ABRELATEDNAMES;TYPE=home:Jo",
			"item1.X-ABLabel:Roommate",
		).props[0];
		expect(params(custom)).toEqual({ TYPE: ["home", "x-custom"], VALUE: ["text"] });
	});
});

describe("Apple social profiles, countries, groups and company flag", () => {
	test("X-SOCIALPROFILE becomes SOCIALPROFILE with SERVICE-TYPE and USERNAME", () => {
		const twitter = only(
			"3.0",
			"X-SOCIALPROFILE;type=twitter;x-user=jack:http://twitter.com/jack",
		);
		expect(twitter).toMatchObject({
			name: "SOCIALPROFILE",
			value: { kind: "uri", value: "http://twitter.com/jack" },
		});
		expect(params(twitter)).toEqual({ "SERVICE-TYPE": ["Twitter"], USERNAME: ["jack"] });
		expect(
			params(only("3.0", "X-SOCIALPROFILE;type=linkedin;x-user=u:http://l/u")),
		).toMatchObject({
			"SERVICE-TYPE": ["LinkedIn"],
		});
		const bare = only("3.0", "X-SOCIALPROFILE;TYPE=facebook;x-userid=1:someone");
		expect(bare.value).toEqual({ kind: "text", value: "someone" });
		expect(params(bare)).toEqual({
			"X-USERID": ["1"],
			"SERVICE-TYPE": ["Facebook"],
			VALUE: ["text"],
		});
	});

	test("a service Apple has no word for reads as it was typed, or as a name from one case", () => {
		const serviceOf = (type: string) =>
			params(only("3.0", `X-SOCIALPROFILE;type=${type}:x-apple:u`))["SERVICE-TYPE"];
		expect(serviceOf("GitHub")).toEqual(["GitHub"]);
		expect(serviceOf("Customsocial")).toEqual(["Customsocial"]);
		// What a writer put in one case is a word, not a name someone typed.
		expect(serviceOf("mastodon")).toEqual(["Mastodon"]);
		expect(serviceOf("MASTODON")).toEqual(["Mastodon"]);
		expect(serviceOf("TWITTER")).toEqual(["Twitter"]);
		expect(serviceOf("SinaWeibo")).toEqual(["Sina Weibo"]);
	});

	test("X-ABADR becomes CC on the grouped ADR", () => {
		const { props, issues } = upgrade(
			"3.0",
			"item1.ADR;type=HOME:;;1;;;;",
			"item1.X-ABADR:fr",
			"item2.X-ABADR:de",
			"item3.ADR:;;2;;;;",
			"item3.X-ABADR:usa",
		);
		expect(names(props)).toEqual(["item1.ADR", "item2.X-ABADR", "item3.ADR", "item3.X-ABADR"]);
		expect(params(props[0])).toEqual({ TYPE: ["home"], CC: ["FR"] });
		expect(codes(issues)).toEqual(["abadr-to-cc", "abadr-invalid"]);
	});

	test("X-ABShowAs:COMPANY is KIND:org unless a KIND says otherwise", () => {
		expect(only("3.0", "X-ABShowAs:COMPANY")).toMatchObject({
			name: "KIND",
			value: { kind: "text", value: "org" },
		});
		expect(upgrade("3.0", "KIND:org", "X-ABShowAs:COMPANY").props.map((p) => p.name)).toEqual([
			"KIND",
		]);
		expect(
			upgrade("3.0", "KIND:individual", "X-ABShowAs:COMPANY").props.map((p) => p.name),
		).toEqual(["KIND", "X-ABSHOWAS"]);
		expect(only("3.0", "X-ABShowAs:PERSON").name).toBe("X-ABSHOWAS");
	});

	test("X-ADDRESSBOOKSERVER-KIND and -MEMBER become KIND and MEMBER", () => {
		const { props, issues } = upgrade(
			"3.0",
			"X-ADDRESSBOOKSERVER-KIND:Group",
			"X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:1",
			"X-ADDRESSBOOKSERVER-MEMBER:urn:uuid:2",
		);
		expect(props.map((p) => p.name)).toEqual(["KIND", "MEMBER", "MEMBER"]);
		expect(props[0]?.value).toEqual({ kind: "text", value: "group" });
		expect(props[1]?.value).toEqual({ kind: "uri", value: "urn:uuid:1" });
		expect(codes(issues)).toEqual(Array<string>(3).fill("x-addressbookserver"));
		expect(
			upgrade("4.0", "KIND:org", "X-ADDRESSBOOKSERVER-KIND:group").props.map((p) => p.name),
		).toEqual(["KIND", "X-ADDRESSBOOKSERVER-KIND"]);
	});
});

describe("legacy gender", () => {
	test("X-WAB-GENDER numbers and X-GENDER words become GENDER", () => {
		expect(only("2.1", "X-WAB-GENDER:1")).toMatchObject({
			name: "GENDER",
			value: { kind: "structured", components: [["F"]] },
		});
		expect(only("2.1", "X-WAB-GENDER:2").value).toEqual({
			kind: "structured",
			components: [["M"]],
		});
		expect(only("3.0", "X-GENDER:Male").value).toEqual({
			kind: "structured",
			components: [["M"]],
		});
		expect(only("3.0", "X-GENDER:unknown").value).toEqual({
			kind: "structured",
			components: [["U"]],
		});
	});

	test("unspecified stays silently, nonsense warns, an existing GENDER wins", () => {
		expect(upgrade("2.1", "X-WAB-GENDER:0").issues).toEqual([]);
		expect(only("2.1", "X-WAB-GENDER:0").name).toBe("X-WAB-GENDER");
		const bad = upgrade("2.1", "X-WAB-GENDER:7");
		expect(bad.props[0]?.name).toBe("X-WAB-GENDER");
		expect(bad.issues).toEqual([
			expect.objectContaining({ severity: "warning", code: "x-gender-invalid" }),
		]);
		expect(upgrade("4.0", "GENDER:F", "X-GENDER:Male").props.map((p) => p.name)).toEqual([
			"GENDER",
			"X-GENDER",
		]);
	});
});

describe("Apple labels", () => {
	test("built-ins with a TYPE meaning move onto the grouped property", () => {
		const { props, issues } = upgrade(
			"3.0",
			"item1.EMAIL;type=INTERNET;type=HOME:a@b",
			"item1.X-ABLabel:_$!<Home>!$_",
			"item2.TEL:1",
			"item2.X-ABLabel:_$!<Mobile>!$_",
			"item3.TEL:2",
			"item3.X-ABLabel:_$!<Main>!$_",
			"item4.URL:http://w",
			"item4.X-ABLabel:_$!<Work>!$_",
		);
		expect(names(props)).toEqual(["item1.EMAIL", "item2.TEL", "item3.TEL", "item4.URL"]);
		expect(params(props[0])).toEqual({ TYPE: ["home"] });
		expect(params(props[1])).toEqual({ TYPE: ["cell"] });
		expect(params(props[2])).toEqual({ TYPE: ["main"] });
		expect(params(props[3])).toEqual({ TYPE: ["work"] });
		expect(codes(issues)).toEqual([
			"type-dropped",
			...Array<string>(4).fill("ablabel-to-type"),
		]);
	});

	test("HomePage, empty and redundant IMPP labels are dropped, Other is the TYPE Apple writes on TEL", () => {
		const { props, issues } = upgrade(
			"3.0",
			"item1.URL;type=pref:http://h",
			"item1.X-ABLabel:_$!<HomePage>!$_",
			"item2.EMAIL:a@b",
			"item2.X-ABLabel:_$!<Other>!$_",
			"item3.TEL:1",
			"item3.X-ABLabel:",
			"item4.IMPP;X-SERVICE-TYPE=Skype:skype:u",
			"item4.X-ABLabel:skype",
			"item5.X-MSN:u",
			"item5.X-ABLabel:MSN",
		);
		expect(names(props)).toEqual([
			"item1.URL",
			"item2.EMAIL",
			"item3.TEL",
			"item4.IMPP",
			"item5.IMPP",
		]);
		expect(params(props[0])).toEqual({ PREF: ["1"] });
		expect(params(props[1])).toEqual({ TYPE: ["other"] });
		expect(codes(issues).filter((c) => c === "ablabel-dropped")).toHaveLength(4);
		expect(params(upgrade("3.0", "TEL;type=OTHER;type=VOICE:1").props[0])).toEqual({
			TYPE: ["other", "voice"],
		});
	});

	test("several labels in a group are all left as written, an empty one aside", () => {
		const { props } = upgrade(
			"3.0",
			"item1.TEL:1",
			"item1.X-ABLabel:_$!<Home>!$_",
			"item1.X-ABLabel:_$!<Work>!$_",
			"item2.TEL:2",
			"item2.X-ABLabel:",
			"item2.X-ABLabel:_$!<Home>!$_",
		);
		expect(names(props)).toEqual([
			"item1.TEL",
			"item1.X-ABLABEL",
			"item1.X-ABLABEL",
			"item2.TEL",
		]);
		expect(params(props[0])).toEqual({});
		expect(params(props[3])).toEqual({ TYPE: ["home"] });
	});

	test("a legacy IM line repeating an IMPP of the card goes, with the label it alone carried", () => {
		const { props, issues } = upgrade(
			"3.0",
			"item1.X-AIM;type=HOME:bob",
			"item1.X-ABLabel:AIM",
			"item2.X-ICQ:42",
			"item2.TEL:1",
			"item2.X-ABLabel:Mine",
			"X-JABBER:a@b.c",
			"X-YAHOO:bob",
			"item3.IMPP;X-SERVICE-TYPE=AIM;type=HOME:aim:Bob",
			"item4.IMPP;X-SERVICE-TYPE=ICQ:aim:42",
			"IMPP:xmpp:a%40b.c",
		);
		expect(names(props)).toEqual([
			"item2.TEL",
			"item2.X-ABLABEL",
			"IMPP",
			"item3.IMPP",
			"item4.IMPP",
			"IMPP",
		]);
		// Apple writes ICQ with the aim: scheme: the service tells the two apart, not the URI.
		expect(props[2]?.value).toEqual({ kind: "uri", value: "ymsgr:bob" });
		expect(codes(issues).filter((c) => c === "legacy-im-duplicate")).toHaveLength(3);
		expect(issues.find((i) => i.property === "item1.X-AIM")?.message).toContain(
			'X-ABLabel "AIM"',
		);
		expect(names(upgrade("3.0", "X-AIM:42", "IMPP;X-SERVICE-TYPE=ICQ:aim:42").props)).toEqual([
			"IMPP",
			"IMPP",
		]);
	});

	test("a dropped legacy IM line leaves its TYPE and PREF on the IMPP that stays", () => {
		const { props } = upgrade(
			"3.0",
			"X-JABBER;TYPE=WORK;TYPE=PREF:bob@x.com",
			"X-AIM;TYPE=HOME:al",
			"IMPP:xmpp:bob@x.com",
			"IMPP;X-SERVICE-TYPE=AIM;TYPE=WORK;TYPE=PREF:aim:al",
		);
		expect(props.map(params)).toEqual([
			{ TYPE: ["work"], PREF: ["1"] },
			{ "SERVICE-TYPE": ["AIM"], TYPE: ["work", "home"], PREF: ["1"] },
		]);
	});

	test("custom text, orphans, unknown built-ins and labels on raw X- properties are kept", () => {
		const { props, issues } = upgrade(
			"3.0",
			"item1.TEL:1",
			"item1.X-ABLabel:Customphone",
			"item2.X-ABLabel:_$!<Home>!$_",
			"item3.TEL:2",
			"item3.X-ABLabel:_$!<School>!$_",
			"item4.X-FOO:bar",
			"item4.X-ABLabel:_$!<Home>!$_",
			"item5.X-ABLabel:Boss",
		);
		expect(names(props)).toEqual([
			"item1.TEL",
			"item1.X-ABLABEL",
			"item2.X-ABLABEL",
			"item3.TEL",
			"item3.X-ABLABEL",
			"item4.X-FOO",
			"item4.X-ABLABEL",
			"item5.X-ABLABEL",
		]);
		expect(params(props[3])).toEqual({});
		expect(params(props[5])).toEqual({});
		expect(issues).toEqual([
			expect.objectContaining({
				severity: "warning",
				code: "ablabel-orphan",
				property: "item2.X-ABLABEL",
			}),
			expect.objectContaining({
				severity: "warning",
				code: "ablabel-orphan",
				property: "item5.X-ABLABEL",
			}),
		]);
	});
});

describe("review regressions", () => {
	test("event rows of every type must carry a date, even those kept raw", () => {
		const { props, issues } = upgrade(
			"2.1",
			android("contact_event", "soon", "2", "x"),
			android("contact_event", "2015-01-01", "9"),
		);
		expect(props.map((p) => p.name)).toEqual(["X-ANDROID-CUSTOM", "X-ANDROID-CUSTOM"]);
		expect(codes(issues)).toEqual(["vendor-date-invalid", "android-custom-unknown-type"]);
	});

	test("a custom nickname without a label is X-KIND=custom", () => {
		expect(params(only("2.1", android("nickname", "Bob", "0")))).toEqual({
			"X-KIND": ["custom"],
		});
	});

	test("the social profile service is the TYPE that is not a place", () => {
		const p = only("3.0", "X-SOCIALPROFILE;type=home;type=twitter;x-user=u:http://t/u");
		expect(params(p)).toEqual({ TYPE: ["home"], "SERVICE-TYPE": ["Twitter"], USERNAME: ["u"] });
	});

	test("two related names sharing one label both get its TYPE", () => {
		const { props } = upgrade(
			"3.0",
			"item1.X-ABRELATEDNAMES:A",
			"item1.X-ABRELATEDNAMES:B",
			"item1.X-ABLabel:_$!<Mother>!$_",
		);
		expect(props.map((p) => [p.name, first(p, "TYPE")])).toEqual([
			["RELATED", "x-mother"],
			["RELATED", "x-mother"],
		]);
	});

	test("the 1604 placeholder is only looked for on date properties", () => {
		expect(only("3.0", "REV:1604-01-01").value).toMatchObject({ value: { year: 1604 } });
	});

	test("a date with no form without its year is kept with a warning", () => {
		const card = source("3.0", "FN:A", "BDAY:1604-04-15");
		const bday = card.properties.find((p) => p.name === "BDAY");
		if (bday !== undefined) {
			bday.value = {
				kind: "date-and-or-time",
				value: { year: 1604, month: 4, hour: 10 },
				raw: "x",
			};
		}
		const { issues, card: result } = upgradeTo40(card);
		expect(result.properties.find((p) => p.name === "BDAY")?.value).toMatchObject({
			value: { year: 1604 },
		});
		expect(codes(issues)).toEqual(["omit-year-invalid"]);
	});
});

// A file can declare any VALUE on any property, so the parser hands the rules values with no text.
describe("values the rules cannot read as text", () => {
	test.each([
		"X-AIM",
		"X-TWITTER",
		"X-SKYPE-PSTNNUMBER",
		"X-ABRELATEDNAMES",
		"X-SOCIALPROFILE",
		"X-ABSHOWAS",
		"X-ADDRESSBOOKSERVER-KIND",
		"X-ADDRESSBOOKSERVER-MEMBER",
		"X-GENDER",
		"X-ABLABEL",
	])("%s declared as an integer is kept as written", (name) => {
		const card = source("3.0", "FN:A", `${name};VALUE=integer:5`);
		const result = upgradeTo40(card);
		expect(result.card.properties).toEqual(card.properties);
		expect(result.issues).toEqual([]);
	});

	test.each(["X-ABRELATEDNAMES", "X-ADDRESSBOOKSERVER-MEMBER"])(
		"%s that failed to parse is kept as written, its raw text is not a name",
		(name) => {
			const kept = only("3.0", `${name};VALUE=integer:abc`);
			expect(kept.name).toBe(name);
			expect(kept.value).toEqual({ kind: "unknown", raw: "abc" });
		},
	);

	test("X-ABADR declared as an integer is no country code", () => {
		const { props, issues } = upgrade(
			"3.0",
			"item1.ADR:;;s;;;;",
			"item1.X-ABADR;VALUE=integer:5",
		);
		expect(names(props)).toEqual(["item1.ADR", "item1.X-ABADR"]);
		expect(codes(issues)).toEqual(["abadr-invalid"]);
	});
});
