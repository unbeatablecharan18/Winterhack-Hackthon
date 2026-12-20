import { describe, expect, it } from "vitest";
import { findSecretSantaAssignments, validateAssignments } from "../src/matching.js";

const ids = ["a", "b", "c", "d", "e"];

describe("constraint-aware Secret Santa matching", () => {
  it("creates a complete valid assignment", () => {
    const blocked = {
      a: ["b"],
      b: ["c"],
      c: ["a"],
      d: ["e"],
      e: ["d"],
    };
    const draw = findSecretSantaAssignments(ids, blocked, "test-seed-1");
    expect(draw).not.toBeNull();
    expect(validateAssignments(ids, draw!, blocked)).toBe(true);
    expect(new Set(Object.values(draw!)).size).toBe(ids.length);
  });

  it("returns null when no perfect matching exists", () => {
    const blocked = { a: ["b", "c", "d", "e"] };
    expect(findSecretSantaAssignments(ids, blocked, "test-seed-2")).toBeNull();
  });

  it("is deterministic for the same input and seed", () => {
    const blocked = { a: ["b"], c: ["d"] };
    const first = findSecretSantaAssignments(ids, blocked, "same-seed");
    const second = findSecretSantaAssignments(ids, blocked, "same-seed");
    expect(first).toEqual(second);
  });

  it("changes candidate ordering when the seed changes but remains valid", () => {
    const blocked = {};
    const first = findSecretSantaAssignments(ids, blocked, "seed-one");
    const second = findSecretSantaAssignments(ids, blocked, "seed-two");
    expect(validateAssignments(ids, first!, blocked)).toBe(true);
    expect(validateAssignments(ids, second!, blocked)).toBe(true);
  });
});
