import {describe,it,expect} from "vitest";
import {giftThemes,localGiftIdeas,validatedIdeas} from "../src/gifts.js";
describe("privacy-preserving gift ideas",()=>{
  it("only emits fixed categories, never raw contact text",()=>{
    expect(giftThemes(["Cricket kit", "private@example.com"],["I love books"])).toEqual(["Books & reading","Sports & fitness"]);
    expect(giftThemes(null,3)).toEqual([]);
  });
  it("fallback suggestions have positive bounded integer allocations",()=>{
    for(const budget of [100,999,100000]) for(const themes of [[],["Technology"],["Books & reading","Sports & fitness"]]){
      const ideas=localGiftIdeas(themes,budget);
      expect(ideas.length).toBeGreaterThan(0);expect(ideas.every(x=>Number.isInteger(x.estimatedPrice)&&x.estimatedPrice>0&&x.estimatedPrice<=budget)).toBe(true);
    }
  });
  it("rejects null, numeric strings, invalid prices, duplicates and over-budget ideas",()=>{
    expect(validatedIdeas([{name:"a",estimatedPrice:100},{name:"A ",estimatedPrice:20},{name:"b",estimatedPrice:null},{name:"c",estimatedPrice:"100"},{name:"d",estimatedPrice:0},{name:"e",estimatedPrice:1001},{name:"f",estimatedPrice:10.5}],1000)).toEqual([{name:"a",estimatedPrice:100,category:"General",reason:""}]);
  });
});
