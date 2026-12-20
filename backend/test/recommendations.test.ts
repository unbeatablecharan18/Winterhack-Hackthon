import { describe,it,expect } from "vitest";
import { recommendGifts } from "../src/recommendations.js";
describe("TF-IDF content-based ranking",()=>{
  it("ranks specific cricket gifts ahead of generic ones",()=>{
    const r=recommendGifts(["cricket batting practice"],["sports"],1000);
    expect(r.method).toBe("tfidf");
    expect(r.suggestions[0].name).toContain("Cricket");
    expect(r.suggestions.every(x=>x.matchScore!==null&&x.matchScore>=0&&x.matchScore<=100)).toBe(true);
    expect(r.suggestions.map(x=>x.matchScore)).toEqual(r.suggestions.map(x=>x.matchScore).sort((a,b)=>b!-a!));
  });
  it("distinguishes interests inside the same broad technology category",()=>{
    const a=recommendGifts(["gaming mouse"],[],1500);
    const b=recommendGifts(["wireless headphones"],[],1500);
    expect(a.suggestions[0].name).toContain("Gaming");
    expect(b.suggestions[0].name).toContain("headphones");
    expect(a.suggestions[0].name).not.toBe(b.suggestions[0].name);
  });
  it("weights explicit wishlist more than unrelated interests",()=>{
    expect(recommendGifts(["manga"],["football"],1500).suggestions[0].name).toBe("Manga volume");
  });
  it("hard filters by budget and never invents prices to fit a gift",()=>{
    const low=recommendGifts(["gaming mouse"],[],200);
    expect(low.suggestions.every(x=>x.estimatedPrice<=200)).toBe(true);
    expect(low.suggestions.every(x=>!x.name.includes("mouse"))).toBe(true);
    const high=recommendGifts(["gaming mouse"],[],1500);
    expect(high.suggestions.find(x=>x.name==="RGB gaming mouse")?.estimatedPrice).toBe(899);
  });
  it("falls back without invented relevance for empty and out-of-vocabulary preferences",()=>{
    for(const [w,i] of [[[],[]],[["xyzzy"],["abcxyz"]],[null,5]]){
      const r=recommendGifts(w,i,500);
      expect(r.method).toBe("catalog-fallback");expect(r.suggestions.length).toBeGreaterThan(0);
      expect(r.suggestions.every(x=>x.matchScore===null)).toBe(true);
    }
  });
  it("does not echo raw personal text or URLs",()=>{
    const r=recommendGifts(["gaming mouse contact private@example.test https://example.test/private"],["private name Jean"],1500);
    const json=JSON.stringify(r);
    expect(json).not.toContain("private");expect(json).not.toContain("Jean");expect(json).not.toContain("example.test");
    expect(r.method).toBe("tfidf");
  });
  it("non-INR currencies return allocations, not fabricated exchange rates",()=>{
    const r=recommendGifts(["gaming"],[],100,"USD");
    expect(r.priceBasis).toBe("budget-allocation");
    expect(r.suggestions.every(x=>Number.isInteger(x.estimatedPrice)&&x.estimatedPrice<=100)).toBe(true);
  });
  it("is deterministic and handles invalid budgets gracefully",()=>{
    const a=recommendGifts(["books"],["reading"],500);
    expect(a).toEqual(recommendGifts(["books"],["reading"],500));
    for(const b of [NaN,Infinity,0,-1])expect(recommendGifts(["books"],[],b).suggestions).toEqual([]);
  });
  it("does not tokenize prototype properties into invalid vectors",()=>{
    expect(recommendGifts(["constructor __proto__ toString"],[],500).method).toBe("catalog-fallback");
  });
});
