import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_RESEARCH, listFromLines, nextSearches } from "./research";

describe("nextSearches", () => {
  it("takes the pairs never searched first, then the longest ago", () => {
    const settings = {
      ...DEFAULT_RESEARCH,
      niches: ["dentist", "florist"],
      areas: ["Pasadena, CA"],
      searchesPerNight: 1,
      searched: { "dentist|Pasadena, CA": "2026-11-20T00:00:00Z" },
    };
    const now = new Date("2027-06-01T00:00:00Z");
    assert.deepEqual(nextSearches(settings, now), [{ niche: "florist", area: "Pasadena, CA" }]);
    const both = { ...settings, searched: { ...settings.searched, "florist|Pasadena, CA": "2026-11-21T00:00:00Z" } };
    assert.deepEqual(nextSearches(both, now), [{ niche: "dentist", area: "Pasadena, CA" }]);
  });
});

describe("the rest between searches", () => {
  const settings = { ...DEFAULT_RESEARCH, niches: ["dentist"], areas: ["Pasadena, CA"], searched: { "dentist|Pasadena, CA": "2026-12-01T00:00:00.000Z" } };

  it("leaves out a pair searched less than 90 days ago", () => assert.deepEqual(nextSearches(settings, new Date("2027-02-28T00:00:00Z")), []));

  it("searches it again after 90 days", () => assert.equal(nextSearches(settings, new Date("2027-03-02T00:00:00Z")).length, 1));
});

describe("listFromLines", () => {
  it("drops blanks and repeats", () => assert.deepEqual(listFromLines(" a \n\nb\na\n"), ["a", "b"]));
});
