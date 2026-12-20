import { describe, expect, it } from "vitest";
import { recoverAssignments } from "../src/recovery.js";
import { validateAssignments } from "../src/matching.js";

function bruteForce(ids: string[], previous: Record<string,string>, blocked: Record<string,string[]>) {
  let best = Infinity;
  function search(i: number, used: Set<string>, cost: number) {
    if (cost >= best) return;
    if (i === ids.length) { best = cost; return; }
    const giver = ids[i];
    for (const r of ids) {
      if (r === giver || used.has(r) || blocked[giver]?.includes(r)) continue;
      used.add(r); search(i + 1, used, cost + Number(previous[giver] !== r)); used.delete(r);
    }
  }
  search(0, new Set(), 0);
  return best;
}
describe("exact minimum-cost dropout recovery", () => {
  const original = {a:"b", b:"c", c:"d", d:"e", e:"a"};
  it("bridges the missing participant and preserves every other match", () => {
    expect(recoverAssignments(["a","b","d","e"], original, {}, "seed")).toEqual({
      assignments: {a:"b", b:"d", d:"e", e:"a"}, changedCount: 1,
    });
  });
  it("finds an alternative when the direct bridge is forbidden", () => {
    const ids = ["a","b","d","e"];
    const blocked = {b:["d"], d:["b"]};
    const result = recoverAssignments(ids, original, blocked, "seed")!;
    expect(validateAssignments(ids,result.assignments,blocked)).toBe(true);
    expect(result.changedCount).toBe(bruteForce(ids,original,blocked));
    expect(result.changedCount).toBeGreaterThan(1);
  });
  it("returns null for impossible recovery", () => {
    const old = {a:"b", b:"a", c:"d", d:"c"};
    expect(recoverAssignments(["a","b","c"],old,{a:["c"],b:["c"],c:["a","b"]},"seed")).toBeNull();
  });
  it("rejects duplicate ids and missing previous assignment", () => {
    expect(() => recoverAssignments(["a","a"],original,{},"seed")).toThrow();
    expect(() => recoverAssignments(["a","z"],original,{},"seed")).toThrow();
  });
  it("matches exhaustive optimum across every symmetric restriction graph on four survivors", () => {
    const ids = ["a","b","d","e"];
    const pairs = ids.flatMap((a,i)=>ids.slice(i+1).map(b=>[a,b]));
    for(let mask=0;mask<2**pairs.length;mask++){
      const blocked: Record<string,string[]> = Object.fromEntries(ids.map(id=>[id,[]]));
      pairs.forEach(([a,b],i)=>{if(mask & (1<<i)){blocked[a].push(b);blocked[b].push(a);}});
      const optimal=bruteForce(ids,original,blocked);
      const result=recoverAssignments(ids,original,blocked,String(mask));
      if(optimal===Infinity) expect(result).toBeNull();
      else {
        expect(result?.changedCount).toBe(optimal);
        expect(validateAssignments(ids,result!.assignments,blocked)).toBe(true);
      }
    }
  });
  it("handles maximum-size input and sequential removal", () => {
    const ids=Array.from({length:40},(_,i)=>String(i));
    const old=Object.fromEntries(ids.map((id,i)=>[id,ids[(i+1)%ids.length]]));
    const first=recoverAssignments(ids.slice(1),old,{},"first")!;
    const second=recoverAssignments(ids.slice(2),first.assignments,{},"second")!;
    expect(first.changedCount).toBe(1);
    expect(second.changedCount).toBe(1);
    expect(validateAssignments(ids.slice(2),second.assignments,{})).toBe(true);
  });
});
