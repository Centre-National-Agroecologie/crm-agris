import { describe, expect, test } from "bun:test";
import { parseRoles } from "../src/lib/roles";

describe("parseRoles", () => {
  test("garde les rôles connus, dans l'ordre de référence", () => {
    expect(parseRoles(["farmer", "advisor"])).toEqual(["advisor", "farmer"]);
  });
  test("ignore les valeurs inconnues et les doublons", () => {
    expect(parseRoles(["farmer", "farmer", "admin", ""])).toEqual(["farmer"]);
  });
  test("aucun rôle : toutes les personnes", () => {
    expect(parseRoles([])).toEqual([]);
  });
});
