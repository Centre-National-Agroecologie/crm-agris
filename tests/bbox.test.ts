import { describe, expect, test } from "bun:test";
import { bboxSchema, formatBBox, parseBBox } from "../src/lib/bbox";

describe("zone de carte (bbox)", () => {
  test("lit sud,ouest,nord,est depuis l'URL ou un tableau", () => {
    expect(parseBBox("47.1,-2.5,48.2,-1.0")).toEqual({ south: 47.1, west: -2.5, north: 48.2, east: -1 });
    expect(parseBBox([47.1, -2.5, 48.2, -1])).toEqual({ south: 47.1, west: -2.5, north: 48.2, east: -1 });
    expect(parseBBox({ south: 47.1, west: -2.5, north: 48.2, east: -1 })).toEqual({ south: 47.1, west: -2.5, north: 48.2, east: -1 });
  });

  test("refuse les zones mal formées ou inversées", () => {
    expect(parseBBox("")).toBeNull();
    expect(parseBBox("1,2,3")).toBeNull();
    expect(parseBBox("a,2,3,4")).toBeNull();
    expect(parseBBox("1,,3,4")).toBeNull();
    expect(parseBBox("48,0,47,1")).toBeNull();
    expect(parseBBox("47,1,48,0")).toBeNull();
  });

  test("aller-retour URL arrondi à 5 décimales", () => {
    const s = formatBBox({ south: 47.123456789, west: -2.5, north: 48, east: -1.000001 });
    expect(s).toBe("47.12346,-2.5,48,-1");
    expect(parseBBox(s)).toEqual({ south: 47.12346, west: -2.5, north: 48, east: -1 });
  });

  test("schéma zod : erreur sur zone invalide", () => {
    expect(bboxSchema.safeParse("47,-2,48,-1").success).toBe(true);
    expect(bboxSchema.safeParse("n'importe quoi").success).toBe(false);
  });
});
