import { describe, expect, test } from "bun:test";
import { projectPeriod } from "../src/lib/period";

describe("période d'un projet", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  test("selon les dates de début et de fin", () => {
    expect(projectPeriod({ startDate: null, endDate: null }, now)).toBe("undated");
    expect(projectPeriod({ startDate: "2027-01-01", endDate: null }, now)).toBe("upcoming");
    expect(projectPeriod({ startDate: "2022-01-01", endDate: "2026-06-30" }, now)).toBe("past");
    expect(projectPeriod({ startDate: "2022-01-01", endDate: "2027-06-30" }, now)).toBe("current");
    expect(projectPeriod({ startDate: "2022-01-01", endDate: null }, now)).toBe("current");
    expect(projectPeriod({ startDate: null, endDate: "2025-01-01" }, now)).toBe("past");
    expect(projectPeriod({ startDate: new Date("2026-01-01"), endDate: new Date("2026-12-31") }, now)).toBe("current");
  });
});
