import type { Card } from "@vcards-io/jscontact";
import { describe, expect, test } from "vitest";
import { besideName, cardOf, expectRoundTrip, said, written } from "../helpers/export.js";

/** The lines of a Card through rfc but its derived FN, and what is said of the Card. */
function rfc(members: Partial<Card>) {
	const { lines, issues } = written(members, "rfc");
	return { lines: lines.filter((line) => !line.startsWith("FN;DERIVED=TRUE:")), issues };
}

const lines = (members: Partial<Card>) => rfc(members).lines;
const issuesOf = (members: Partial<Card>) => said(rfc(members).issues);

const noPlace = (path: string) => ({ severity: "info", code: "not-exported", path });
const refused = (path: string) => ({ severity: "error", code: "not-exported", path });

describe("what most entries share", () => {
	test("contexts are words of TYPE, private being home", () => {
		const contexts = { private: true, work: true } as const;
		expect(lines({ emails: { e1: { address: "a@b.example", contexts } } })).toEqual([
			"EMAIL;TYPE=home,work:a@b.example",
		]);
	});

	test("a context vCard has no word for is said, and the entry written", () => {
		const emails = { e1: { address: "a@b.example", contexts: { "example.com:gym": true } } };
		expect(rfc({ emails } as Partial<Card>)).toMatchObject({ lines: ["EMAIL:a@b.example"] });
		expect(issuesOf({ emails } as Partial<Card>)).toEqual([
			noPlace("/emails/e1/contexts/example.com:gym"),
		]);
	});

	test("pref is PREF, from 1 to 100: any other is said and left out", () => {
		expect(lines({ emails: { e1: { address: "a@b.example", pref: 100 } } })).toEqual([
			"EMAIL;PREF=100:a@b.example",
		]);
		for (const pref of [0, 101, 1.5]) {
			const emails = { e1: { address: "a@b.example", pref } };
			expect(lines({ emails })).toEqual(["EMAIL:a@b.example"]);
			expect(issuesOf({ emails })).toEqual([refused("/emails/e1/pref")]);
		}
	});

	test("vCardParams go back as parameters, after those of the entry, without a word", () => {
		const vCardParams = { "x-a": "b", type: ["x-skype", "MSG"], pref: "500" };
		const phones = { p1: { number: "1", contexts: { work: true }, vCardParams } } as const;
		expect(rfc({ phones: { p1: { ...phones.p1, vCardParams } } })).toEqual({
			lines: ["TEL;TYPE=work,x-skype,MSG;X-A=b;PREF=500:1"],
			issues: [],
		});
	});

	test("a parameter the entry says itself wins over the one it kept, which is said", () => {
		const emails = { e1: { address: "a@b.example", pref: 1, vCardParams: { pref: "500" } } };
		expect(lines({ emails })).toEqual(["EMAIL;PREF=1:a@b.example"]);
		expect(issuesOf({ emails })).toEqual([noPlace("/emails/e1/vCardParams/pref")]);
	});

	test("an entry without the value it is made of is left out whole, and said once", () => {
		const emails = { e1: { address: "", pref: 1, label: "L" } };
		expect(rfc({ emails })).toEqual({
			lines: [],
			issues: [
				{
					...noPlace("/emails/e1"),
					message: "An entry without address is not written",
					card: 0,
				},
			],
		});
	});

	test("a member no property holds is said: a vendor one, and vCardName where it says nothing", () => {
		const emails = { e1: { address: "a@b.example", vCardName: "email", "example.com:x": 1 } };
		expect(issuesOf({ emails })).toEqual([
			noPlace("/emails/e1/vCardName"),
			noPlace("/emails/e1/example.com:x"),
		]);
	});
});

describe("nicknames", () => {
	test("one NICKNAME per Nickname, a comma in a name being no list", () => {
		const nicknames = { n1: { name: "Bob, Bobby" }, n2: { name: "Rob", pref: 1 } };
		expect(lines({ nicknames })).toEqual([
			String.raw`NICKNAME:Bob\, Bobby`,
			"NICKNAME;PREF=1:Rob",
		]);
	});

	test("the kind of an Android nickname is X-KIND, and its label an X-ABLabel", () => {
		const nicknames = {
			n1: {
				name: "Bob",
				"remileduc.github.io:kind": "custom",
				"remileduc.github.io:label": "Pet",
			},
		} as const;
		expect(rfc({ nicknames })).toEqual({
			lines: ["item1.NICKNAME;X-KIND=custom:Bob", "item1.X-ABLABEL:Pet"],
			issues: [],
		});
	});

	test("a kind that is none of the list has no place", () => {
		const nicknames = { n1: { name: "Bob", "remileduc.github.io:kind": "pet" } };
		expect(lines({ nicknames } as unknown as Partial<Card>)).toEqual(["NICKNAME:Bob"]);
		expect(issuesOf({ nicknames } as unknown as Partial<Card>)).toEqual([
			noPlace("/nicknames/n1/remileduc.github.io:kind"),
		]);
	});
});

describe("phones", () => {
	test("features are words of TYPE, after the contexts: RFC 9555 table 3", () => {
		const features = { mobile: true, voice: true, text: true, video: true } as const;
		const more = { "main-number": true, textphone: true, fax: true, pager: true } as const;
		expect(
			lines({
				phones: {
					p1: { number: "1", contexts: { private: true }, features },
					p2: { number: "2", features: more },
				},
			}),
		).toEqual([
			"TEL;TYPE=home,cell,voice,text,video:1",
			"TEL;TYPE=main-number,textphone,fax,pager:2",
		]);
	});

	test("a number is written as held: a URI as a URI, any other as a text", () => {
		const phones = {
			p1: { number: "tel:+1-555-555-5555;ext=5555" },
			p2: { number: "+33 1 23 45 67 89, ask for Jo" },
			p3: { number: "Home: 555 0100" },
		};
		expect(lines({ phones })).toEqual([
			"TEL;VALUE=uri:tel:+1-555-555-5555;ext=5555",
			String.raw`TEL:+33 1 23 45 67 89\, ask for Jo`,
			"TEL:Home: 555 0100",
		]);
	});

	test("a feature of a vendor has no place", () => {
		const phones = { p1: { number: "1", features: { "example.com:satellite": true } } };
		expect(issuesOf({ phones } as Partial<Card>)).toEqual([
			noPlace("/phones/p1/features/example.com:satellite"),
		]);
	});
});

describe("online services", () => {
	test("an IMPP is one by its vCardName, any other a SOCIALPROFILE", () => {
		const onlineServices = {
			o1: { uri: "xmpp:a@b.example", service: "Jabber", vCardName: "impp", pref: 1 },
			o2: { uri: "https://social.example/@jo", service: "Mastodon", user: "@jo" },
			o3: { user: "jo", service: "Twitter" },
		};
		expect(rfc({ onlineServices })).toEqual({
			lines: [
				"IMPP;SERVICE-TYPE=Jabber;PREF=1:xmpp:a@b.example",
				"SOCIALPROFILE;SERVICE-TYPE=Mastodon;USERNAME=@jo:https://social.example/@jo",
				"SOCIALPROFILE;VALUE=text;SERVICE-TYPE=Twitter:jo",
			],
			issues: [],
		});
	});

	test("an IMPP holds a URI: a user alone is a SOCIALPROFILE, and the vCardName is said", () => {
		const onlineServices = { o1: { user: "jo", vCardName: "impp" } };
		expect(lines({ onlineServices })).toEqual(["SOCIALPROFILE;VALUE=text:jo"]);
		expect(issuesOf({ onlineServices })).toEqual([noPlace("/onlineServices/o1/vCardName")]);
	});

	test("one of no uri and no user is left out", () => {
		const onlineServices = { o1: { service: "Jabber" } };
		expect(lines({ onlineServices })).toEqual([]);
		expect(issuesOf({ onlineServices })).toEqual([refused("/onlineServices/o1")]);
	});

	test("the label of a SOCIALPROFILE that says its service is a label like another", () => {
		const onlineServices = { o1: { uri: "https://m.example/@jo", service: "M", label: "m" } };
		expect(rfc({ onlineServices })).toEqual({
			lines: [
				"item1.SOCIALPROFILE;SERVICE-TYPE=M:https://m.example/@jo",
				"item1.X-ABLABEL:m",
			],
			issues: [],
		});
	});

	test("the label of an IMPP that says its service again is dropped by the import: said", () => {
		const service = { uri: "skype:jo", service: "Skype", vCardName: "impp" };
		const onlineServices = {
			o1: { ...service, label: " skype " },
			o2: { ...service, label: "Work" },
			o3: { ...service, label: "SKYPE" },
		};
		expect(lines({ onlineServices })).toEqual([
			"IMPP;SERVICE-TYPE=Skype:skype:jo",
			"item1.IMPP;SERVICE-TYPE=Skype:skype:jo",
			"item1.X-ABLABEL:Work",
			"IMPP;SERVICE-TYPE=Skype:skype:jo",
		]);
		expect(issuesOf({ onlineServices })).toEqual([
			{ severity: "warning", code: "export-altered", path: "/onlineServices/o1/label" },
			{ severity: "warning", code: "export-altered", path: "/onlineServices/o3/label" },
		]);
	});
});

describe("languages", () => {
	test("LANG, with its preference", () => {
		const preferredLanguages = { l1: { language: "fr-CA", pref: 1, contexts: { work: true } } };
		expect(lines({ preferredLanguages } as Partial<Card>)).toEqual([
			"LANG;PREF=1;TYPE=work:fr-CA",
		]);
	});

	test("what is no language tag is left out: the reader would keep the line as it is", () => {
		const preferredLanguages = { l1: { language: "not a tag" } };
		expect(lines({ preferredLanguages })).toEqual([]);
		expect(issuesOf({ preferredLanguages })).toEqual([refused("/preferredLanguages/l1")]);
	});
});

describe("resources", () => {
	test("the kind says the property", () => {
		const uri = "https://a.example/";
		expect(
			lines({
				calendars: { c1: { kind: "calendar", uri }, c2: { kind: "freeBusy", uri } },
				directories: { d1: { kind: "entry", uri }, d2: { kind: "directory", uri } },
				links: { l1: { uri }, l2: { kind: "contact", uri } },
				cryptoKeys: { k1: { uri } },
				schedulingAddresses: { s1: { uri: "mailto:a@b.example" } },
				media: {
					m1: { kind: "photo", uri },
					m2: { kind: "logo", uri },
					m3: { kind: "sound", uri },
				},
			}),
		).toEqual([
			`URL:${uri}`,
			`CONTACT-URI:${uri}`,
			`CALURI:${uri}`,
			`FBURL:${uri}`,
			"CALADRURI:mailto:a@b.example",
			`SOURCE:${uri}`,
			`ORG-DIRECTORY:${uri}`,
			`KEY:${uri}`,
			`LOGO:${uri}`,
			`SOUND:${uri}`,
			`PHOTO:${uri}`,
		]);
	});

	test("a media type, a preference, contexts and a label", () => {
		const links = {
			l1: {
				uri: "https://a.example/",
				mediaType: "text/html",
				pref: 2,
				contexts: { work: true },
				label: "Blog",
			},
		} as const;
		expect(lines({ links })).toEqual([
			"item1.URL;MEDIATYPE=text/html;PREF=2;TYPE=work:https://a.example/",
			"item1.X-ABLABEL:Blog",
		]);
	});

	test("listAs is the INDEX of a directory", () => {
		const directories = {
			d1: { kind: "directory", uri: "https://a.example/", listAs: 2 },
			d2: { kind: "entry", uri: "https://b.example/", listAs: 0 },
		} as const;
		expect(lines({ directories })).toEqual([
			"ORG-DIRECTORY;INDEX=2:https://a.example/",
			"SOURCE:https://b.example/",
		]);
		expect(issuesOf({ directories })).toEqual([refused("/directories/d2/listAs")]);
	});

	test("an INDEX is of nine digits, and of a directory alone", () => {
		const uri = "https://a.example/";
		const directories = { d1: { kind: "entry", uri, listAs: 1_000_000_000 } } as const;
		expect(lines({ directories })).toEqual([`SOURCE:${uri}`]);
		expect(issuesOf({ directories })).toEqual([refused("/directories/d1/listAs")]);
		const longest = { d1: { kind: "entry", uri, listAs: 999_999_999 } } as const;
		expect(rfc({ directories: longest })).toEqual({
			lines: [`SOURCE;INDEX=999999999:${uri}`],
			issues: [],
		});
		const calendars = { c1: { kind: "calendar", uri, listAs: 2 } };
		expect(lines({ calendars } as Partial<Card>)).toEqual([`CALURI:${uri}`]);
		expect(issuesOf({ calendars } as Partial<Card>)).toEqual([noPlace("/calendars/c1/listAs")]);
	});

	test("of a kind vCard has no property for, the entry has no place", () => {
		const media = { m1: { kind: "example.com:video", uri: "https://a.example/" } };
		expect(lines({ media } as Partial<Card>)).toEqual([]);
		expect(issuesOf({ media } as Partial<Card>)).toEqual([noPlace("/media/m1")]);
	});

	test("a link or a key of such a kind is written, and the kind alone has no place", () => {
		const cryptoKeys = { k1: { kind: "example.com:pgp", uri: "https://a.example/" } };
		const links = { l1: { kind: "example.com:blog", uri: "https://b.example/" } };
		expect(lines({ cryptoKeys, links } as Partial<Card>)).toEqual([
			"URL:https://b.example/",
			"KEY:https://a.example/",
		]);
		expect(issuesOf({ cryptoKeys, links } as Partial<Card>)).toEqual([
			noPlace("/links/l1/kind"),
			noPlace("/cryptoKeys/k1/kind"),
		]);
	});
});

describe("notes", () => {
	test("NOTE, with when it was written and by whom", () => {
		const notes = {
			n1: {
				note: "Met at the fair,\nlikes boats",
				created: "2022-07-05T09:34:12Z",
				author: { name: "John, Jr.", uri: "mailto:john@a.example" },
			},
		};
		expect(rfc({ notes })).toEqual({
			lines: [
				String.raw`NOTE;CREATED=20220705T093412Z;AUTHOR-NAME="John, Jr.";AUTHOR="mailto:john@a.example":Met at the fair\,\nlikes boats`,
			],
			issues: [],
		});
	});

	test("a date that is none is said, and the note written without it", () => {
		const notes = { n1: { note: "a", created: "yesterday" } };
		expect(lines({ notes })).toEqual(["NOTE:a"]);
		expect(issuesOf({ notes })).toEqual([refused("/notes/n1/created")]);
	});

	test("what an author holds besides has no place", () => {
		const author = { name: "Jo", vCardParams: { "x-a": "b" }, "example.com:x": 1 };
		expect(issuesOf({ notes: { n1: { note: "a", author } } })).toEqual([
			noPlace("/notes/n1/author/vCardParams"),
			noPlace("/notes/n1/author/example.com:x"),
		]);
	});
});

describe("personal information", () => {
	test("the kind says the property; a level of an expertise has the words of RFC 6715", () => {
		const personalInfo = {
			i1: { kind: "expertise", value: "chemistry", level: "high", listAs: 1 },
			i2: { kind: "hobby", value: "reading", level: "high" },
			i3: { kind: "interest", value: "rock 'n' roll", level: "low", label: "Music" },
		} as const;
		expect(rfc({ personalInfo })).toEqual({
			lines: [
				"EXPERTISE;LEVEL=expert;INDEX=1:chemistry",
				"HOBBY;LEVEL=high:reading",
				"item1.INTEREST;LEVEL=low:rock 'n' roll",
				"item1.X-ABLABEL:Music",
			],
			issues: [],
		});
	});

	test("a kind or a level of a vendor has no place: the entry for the first, the level for the second", () => {
		const personalInfo = {
			i1: { kind: "example.com:pet", value: "cat" },
			i2: { kind: "hobby", value: "chess", level: "example.com:grandmaster" },
		};
		expect(lines({ personalInfo } as Partial<Card>)).toEqual(["HOBBY:chess"]);
		expect(issuesOf({ personalInfo } as Partial<Card>)).toEqual([
			noPlace("/personalInfo/i1"),
			noPlace("/personalInfo/i2/level"),
		]);
	});
});

describe("relations", () => {
	test("RELATED, a URI when the key has a scheme and a text when it has not", () => {
		const relatedTo = {
			"urn:uuid:f81d4fae-7dec-11d0-a765-00a0c91e6bf6": { relation: { friend: true } },
			"Jane Doe": { relation: { spouse: true, emergency: true } },
			"Mum: the best": {},
		} as const;
		expect(rfc({ relatedTo })).toEqual({
			lines: [
				"RELATED;TYPE=friend:urn:uuid:f81d4fae-7dec-11d0-a765-00a0c91e6bf6",
				"RELATED;VALUE=text;TYPE=spouse,emergency:Jane Doe",
				"RELATED;VALUE=text:Mum: the best",
			],
			issues: [],
		});
	});

	test("a kind of the phones is an x- word, its label an X-ABLabel", () => {
		const relatedTo = {
			Ann: { relation: { "remileduc.github.io:mother": true } },
			Bob: { "remileduc.github.io:label": "Godfather" },
		} as const;
		expect(rfc({ relatedTo })).toEqual({
			lines: [
				"RELATED;VALUE=text;TYPE=x-mother:Ann",
				"item1.RELATED;VALUE=text:Bob",
				"item1.X-ABLABEL:Godfather",
			],
			issues: [],
		});
	});

	test("a kind no list has is said, and the relation written", () => {
		const relatedTo = { Ann: { relation: { "example.com:mentor": true } } };
		expect(lines({ relatedTo } as Partial<Card>)).toEqual(["RELATED;VALUE=text:Ann"]);
		expect(issuesOf({ relatedTo } as Partial<Card>)).toEqual([
			noPlace("/relatedTo/Ann/relation/example.com:mentor"),
		]);
	});

	test("the pointer of a key escapes what a pointer reads: a slash, a tilde", () => {
		const relatedTo = { "a/b~c": { relation: { "example.com:mentor": true } } };
		expect(issuesOf({ relatedTo } as Partial<Card>)).toEqual([
			noPlace("/relatedTo/a~1b~0c/relation/example.com:mentor"),
		]);
	});

	test("a key the import would not read as one is left out", () => {
		const long = "n".repeat(256);
		expect(issuesOf({ relatedTo: { "": {}, [long]: {} } })).toEqual([
			noPlace("/relatedTo/"),
			refused(`/relatedTo/${long}`),
		]);
	});
});

describe("how to speak to the contact", () => {
	test("GRAMGENDER and PRONOUNS, after the nicknames", () => {
		const speakToAs = {
			grammaticalGender: "neuter",
			pronouns: { p1: { pronouns: "they/them", pref: 1, contexts: { work: true } } },
			vCardParams: { "x-a": "b" },
		} as const;
		expect(
			rfc({ speakToAs, nicknames: { n1: { name: "Jo" } }, emails: { e1: { address: "a" } } }),
		).toEqual({
			lines: [
				"NICKNAME:Jo",
				"GRAMGENDER;X-A=b:neuter",
				"PRONOUNS;PREF=1;TYPE=work:they/them",
				"EMAIL:a",
			],
			issues: [],
		});
	});

	test("without a gender of the list, the parameters of the object have no line", () => {
		const speakToAs = { grammaticalGender: "example.com:x", vCardParams: { "x-a": "b" } };
		expect(lines({ speakToAs } as Partial<Card>)).toEqual([]);
		expect(issuesOf({ speakToAs } as Partial<Card>)).toEqual([
			noPlace("/speakToAs/grammaticalGender"),
			noPlace("/speakToAs/vCardParams"),
		]);
	});
});

describe("organizations and titles", () => {
	test("ORG holds the name and the units, a component each, with their sort keys", () => {
		const organizations: Card["organizations"] = {
			o1: {
				name: "ABC, Inc.",
				units: [{ name: "North American Division" }, { name: "Marketing", sortAs: "MKT" }],
				sortAs: "ABC",
				contexts: { work: true },
			},
			o2: { units: [{ name: "Boats" }] },
		};
		expect(rfc({ organizations })).toEqual({
			lines: [
				String.raw`ORG;SORT-AS="ABC,,MKT";TYPE=work:ABC\, Inc.;North American Division;Marketing`,
				"ORG:;Boats",
			],
			issues: [],
		});
	});

	test("a sort key SORT-AS cannot give back is said and left out", () => {
		const organizations = { o1: { name: "A", sortAs: "a,b" }, o2: { name: "B", sortAs: " b" } };
		expect(lines({ organizations })).toEqual(["ORG:A", "ORG:B"]);
		expect(issuesOf({ organizations })).toEqual([
			refused("/organizations/o1/sortAs"),
			refused("/organizations/o2/sortAs"),
		]);
	});

	test("an empty sort key, and the key of an organization of no name, are said", () => {
		const organizations = {
			o1: { name: "A", sortAs: "" },
			o2: { sortAs: "K", units: [{ name: "U" }] },
		};
		expect(lines({ organizations })).toEqual(["ORG:A", "ORG:;U"]);
		expect(issuesOf({ organizations })).toEqual([
			refused("/organizations/o1/sortAs"),
			refused("/organizations/o2/sortAs"),
		]);
	});

	test("a sort key the import could not read is left out when it would now be read", () => {
		// `ORG;SORT-AS=a,b: ;; `: the second key was that of a unit of no name.
		const organizations = {
			o1: { name: "A", units: [{ name: "U" }], vCardParams: { "sort-as": ["a", "b"] } },
			o2: { name: "B", vCardParams: { "sort-as": ["a", "b"] } },
		};
		expect(lines({ organizations })).toEqual(["ORG:A;U", "ORG;SORT-AS=a,b:B"]);
		expect(issuesOf({ organizations })).toEqual([
			noPlace("/organizations/o1/vCardParams/sort-as"),
		]);
	});

	test("a unit of no name is not written, and one that names nothing is left out", () => {
		const organizations = {
			o1: { name: "A", units: [{ name: "" }, { name: "U" }] },
			o2: { name: "", units: [] },
		};
		expect(lines({ organizations })).toEqual(["ORG:A;U"]);
		expect(issuesOf({ organizations })).toEqual([
			noPlace("/organizations/o1/units"),
			noPlace("/organizations/o2/name"),
			refused("/organizations/o2"),
		]);
	});

	test("a title follows the organization it names, in one group with it", () => {
		const card: Partial<Card> = {
			titles: {
				t1: { name: "Captain", kind: "title", organizationId: "o2" },
				t2: { name: "Sailor", kind: "role", organizationId: "o2" },
				t3: { name: "Poet", kind: "title" },
			},
			organizations: { o1: { name: "ACME" }, o2: { name: "Boats" } },
		};
		expect(rfc(card)).toEqual({
			lines: [
				"ORG:ACME",
				"item1.ORG:Boats",
				"item1.TITLE:Captain",
				"item1.ROLE:Sailor",
				"TITLE:Poet",
			],
			issues: [],
		});
	});

	test("each organization is followed by its own titles, before the next one", () => {
		const card: Partial<Card> = {
			titles: {
				t1: { name: "Mate", kind: "title", organizationId: "o2" },
				t2: { name: "Captain", kind: "title", organizationId: "o1" },
			},
			organizations: { o1: { name: "ACME" }, o2: { name: "Boats" } },
		};
		expect(lines(card)).toEqual([
			"item1.ORG:ACME",
			"item1.TITLE:Captain",
			"item2.ORG:Boats",
			"item2.TITLE:Mate",
		]);
	});

	test("a phone gets no SORT-AS: the keys an organization kept are left to the writer", () => {
		const vCardParams = { "sort-as": ["a", "b"] };
		const organizations = { o1: { name: "A", units: [{ name: "U" }], vCardParams } };
		for (const profile of ["android", "apple"] as const) {
			const { lines, issues } = written({ name: { full: "A" }, organizations }, profile);
			expect(besideName(lines)).toEqual(["ORG:A;U"]);
			expect(said(issues)).toEqual([
				{ severity: "warning", code: "param-not-in-30", path: "/organizations/o1" },
			]);
		}
	});

	test("a title that names no organization of the Card is written as one of none", () => {
		const titles = { t1: { name: "Captain", kind: "title", organizationId: "o9" } } as const;
		expect(lines({ titles })).toEqual(["TITLE:Captain"]);
		expect(issuesOf({ titles })).toEqual([refused("/titles/t1/organizationId")]);
	});

	test("titles that name none, each of its kind, are read as those of the one organization", () => {
		const organizations = { o1: { name: "ACME" } };
		const titles = {
			t1: { name: "Captain", kind: "title" },
			t2: { name: "Sailor", kind: "role" },
		};
		const altered = (path: string) => ({ severity: "info", code: "export-altered", path });
		expect(issuesOf({ organizations, titles } as Partial<Card>)).toEqual([
			altered("/titles/t1"),
			altered("/titles/t2"),
		]);
		// Two of a kind are of two rows of a phone: the import links none.
		const twice = { ...titles, t3: { name: "Mate", kind: "title" } };
		expect(issuesOf({ organizations, titles: twice } as Partial<Card>)).toEqual([]);
	});

	test("a title that leaves its kind to the default is a TITLE, and nothing is said of it", () => {
		const titles = { t1: { name: "Captain" } };
		expect(rfc({ titles })).toEqual({ lines: ["TITLE:Captain"], issues: [] });
		expectRoundTrip([cardOf({ titles })]);
	});

	test("a title of a kind vCard has not has no place", () => {
		const titles = { t1: { name: "Captain", kind: "example.com:rank" } };
		expect(lines({ titles } as Partial<Card>)).toEqual([]);
		expect(issuesOf({ titles } as Partial<Card>)).toEqual([noPlace("/titles/t1")]);
	});
});

describe("the lines of a Card", () => {
	test("come in the canonical order whatever that of the Card, their groups numbered as they come", () => {
		const uri = "https://a.example/";
		const label = "remileduc.github.io:label";
		const card = {
			vCardProps: [
				["key", {}, "text", "kept"],
				["x-a", {}, "unknown", "b"],
			],
			media: {
				m1: { kind: "sound", uri },
				m2: { kind: "photo", uri, label: "Face" },
				m3: { kind: "logo", uri },
			},
			cryptoKeys: { k1: { uri, label: "PGP" } },
			prodId: "p",
			updated: "2024-01-02T03:04:05Z",
			created: "2020-01-02T03:04:05Z",
			uid: "urn:uuid:1",
			directories: { d1: { kind: "entry", uri, label: "Dir" } },
			language: "fr",
			members: { "urn:uuid:2": true },
			kind: "group",
			keywords: { boats: true },
			notes: { n1: { note: "n" } },
			personalInfo: { i1: { kind: "hobby", value: "chess", label: "Game" } },
			relatedTo: { Ann: { [label]: "Godmother" } },
			anniversaries: {
				a1: {
					kind: "remileduc.github.io:other",
					date: { year: 2001, month: 2, day: 3 },
					[label]: "Day",
				},
			},
			schedulingAddresses: { s1: { uri: "mailto:a@b.example", label: "Sched" } },
			calendars: { c1: { kind: "calendar", uri, label: "Cal" } },
			preferredLanguages: { l1: { language: "fr" } },
			onlineServices: { o1: { uri: "xmpp:a@b.example", label: "Chat" } },
			links: { l1: { uri, label: "Blog" } },
			addresses: {
				a1: { components: [{ kind: "locality", value: "Paris" }], [label]: "Home" },
			},
			emails: { e1: { address: "a@b.example", label: "Club" } },
			phones: { p1: { number: "1", label: "Boat" } },
			titles: { t1: { name: "Captain", kind: "title", organizationId: "o1" } },
			organizations: { o1: { name: "ACME" } },
			speakToAs: { grammaticalGender: "neuter" },
			nicknames: { n1: { name: "Jo", [label]: "Pet" } },
			name: { components: [{ kind: "given", value: "A" }] },
		};
		expect(rfc(card as unknown as Partial<Card>)).toEqual({
			lines: [
				"N:;A;;;",
				...["item1.NICKNAME:Jo", "item1.X-ABLABEL:Pet"],
				"GRAMGENDER:neuter",
				...["item2.ORG:ACME", "item2.TITLE:Captain"],
				...["item3.TEL:1", "item3.X-ABLABEL:Boat"],
				...["item4.EMAIL:a@b.example", "item4.X-ABLABEL:Club"],
				...["item5.ADR:;;;Paris;;;", "item5.X-ABLABEL:Home"],
				...[`item6.URL:${uri}`, "item6.X-ABLABEL:Blog"],
				...["item7.SOCIALPROFILE:xmpp:a@b.example", "item7.X-ABLABEL:Chat"],
				"LANG:fr",
				...[`item8.CALURI:${uri}`, "item8.X-ABLABEL:Cal"],
				...["item9.CALADRURI:mailto:a@b.example", "item9.X-ABLABEL:Sched"],
				...["item10.X-ABDATE:20010203", "item10.X-ABLABEL:Day"],
				...["item11.RELATED;VALUE=text:Ann", "item11.X-ABLABEL:Godmother"],
				...["item12.HOBBY:chess", "item12.X-ABLABEL:Game"],
				"NOTE:n",
				"CATEGORIES:boats",
				"KIND:group",
				"MEMBER:urn:uuid:2",
				"LANGUAGE:fr",
				...[`item13.SOURCE:${uri}`, "item13.X-ABLABEL:Dir"],
				"UID:urn:uuid:1",
				"CREATED:20200102T030405Z",
				"REV:20240102T030405Z",
				"PRODID:p",
				"X-A:b",
				...[`item14.KEY:${uri}`, "item14.X-ABLABEL:PGP"],
				"KEY;VALUE=text:kept",
				`LOGO:${uri}`,
				`SOUND:${uri}`,
				...[`item15.PHOTO:${uri}`, "item15.X-ABLABEL:Face"],
			],
			issues: [],
		});
	});
});
