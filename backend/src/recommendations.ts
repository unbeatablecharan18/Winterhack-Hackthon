// Content-based recommender. The corpus is a curated catalogue of generic gift
// concepts, not a retailer feed or user profile database. Prices are rough
// INR planning estimates, not live quotations. No external service is used.
const catalog = [
  ["Paperback novel","Books & reading",350,"books reading fiction novel literature fantasy mystery romance"],
  ["Clip-on reading light","Books & reading",450,"books reading study night light lamp"],
  ["Bookmark set","Books & reading",100,"books reading novel stationery bookmark"],
  ["Manga volume","Books & reading",600,"books reading manga anime comics"],
  ["Cricket tennis ball set","Sports & fitness",300,"cricket sports batting bowling practice tennis ball"],
  ["Cricket training cones","Sports & fitness",450,"cricket sports training practice football agility"],
  ["Badminton shuttlecock pack","Sports & fitness",350,"badminton sports racket shuttlecock"],
  ["Resistance band set","Sports & fitness",500,"fitness gym workout exercise training yoga"],
  ["Reusable sports bottle","Sports & fitness",350,"sports fitness gym running cycling bottle travel"],
  ["Yoga mat","Sports & fitness",850,"yoga fitness exercise workout meditation"],
  ["RGB gaming mouse","Technology",899,"gaming computer pc mouse rgb esports technology wireless accessories"],
  ["Gaming mouse pad","Technology",350,"gaming computer mouse pad desk esports technology"],
  ["Wireless mouse","Technology",799,"wireless mouse computer laptop office technology accessories"],
  ["Over-ear headphones","Technology",1499,"headphones music gaming audio computer technology"],
  ["Braided charging cable","Technology",250,"phone cable charging charger technology accessories"],
  ["Phone stand","Technology",250,"phone smartphone desk technology accessories"],
  ["USB-C hub","Technology",1200,"computer laptop usb technology accessories desk"],
  ["Portable Bluetooth speaker","Technology",1299,"bluetooth speaker music audio wireless technology"],
  ["Cable organizer set","Technology",150,"cable desk computer technology organization accessories"],
  ["Watercolor paint set","Art & creativity",550,"painting paint watercolor art drawing craft creative"],
  ["Sketchbook","Art & creativity",250,"sketch sketching drawing art pencil creative"],
  ["Brush pen set","Art & creativity",400,"drawing art lettering calligraphy brush pen creative"],
  ["DIY craft kit","Art & creativity",450,"craft diy handmade creative art"],
  ["Guitar pick set","Art & creativity",150,"guitar music instrument picks"],
  ["Photo frame","Art & creativity",300,"photo photography memories decor art"],
  ["Coffee sampler","Food & drink",550,"coffee espresso brewing food drink cafe"],
  ["Tea sampler","Food & drink",400,"tea herbal drink beverage cafe"],
  ["Chocolate assortment","Food & drink",350,"chocolate sweets snacks food treat"],
  ["Baking tools set","Food & drink",650,"baking cooking kitchen cake food"],
  ["Reusable mug","Food & drink",250,"coffee tea mug drink desk"],
  ["Small desk plant","Home & lifestyle",300,"plant gardening home decor desk nature"],
  ["Travel organizer pouch","Home & lifestyle",400,"travel trips packing pouch organization"],
  ["Dotted journal","Home & lifestyle",350,"journal notebook writing stationery planning"],
  ["Stationery set","Home & lifestyle",250,"pen pencil stationery study school notebook"],
  ["Scent-free decorative candle","Home & lifestyle",300,"home decor candle cozy"],
  ["Pocket puzzle","Games & puzzles",250,"puzzle games board brain logic sudoku"],
  ["Card game","Games & puzzles",350,"cards game board party friends games"],
  ["Handwritten card and small treat","Thoughtful gifts",100,"card thoughtful gift gratitude treat"]
] as const;
type Entry = {name: string; category: string; inr: number; tags: string};
const entries: Entry[] = catalog.map(([name,category,inr,tags])=>({name,category,inr,tags}));
const aliases: Record<string,string> = {
  books:"book",novels:"novel",games:"game",sports:"sport",accessories:"accessory",
  headphones:"headphone",earphones:"headphone",earbuds:"headphone",gadgets:"technology",tech:"technology",
  notebook:"notebook",notebooks:"notebook",plants:"plant",crafts:"craft",sketching:"sketch",
  drawing:"draw",painting:"paint",wireless:"wireless",fitness:"fitness",exercise:"workout",
  running:"run",chocolates:"chocolate",sweets:"sweet",comics:"comic",pens:"pen",
  travelling:"travel",traveling:"travel",football:"football",soccer:"football",esports:"gaming",
  laptop:"computer",pc:"computer",smartphone:"phone",yoga:"yoga",photos:"photo",
};
const stop = new Set(["a","an","the","and","or","to","for","with","of","i","my","me","like","love","want","need","some","please","gift","gifts","anything","really","good"]);
function tokens(text:string):string[] {
  return (text.toLowerCase().replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi," ").replace(/https?:\/\/\S+/gi," ")
    .match(/[a-z][a-z0-9]*/g)??[]).map(t=>Object.hasOwn(aliases,t)?aliases[t]:t).filter(t=>!stop.has(t));
}
const documents=entries.map(e=>tokens(e.name+" "+e.tags));
const df=new Map<string,number>();
for(const doc of documents) for(const term of new Set(doc)) df.set(term,(df.get(term)??0)+1);
const idf=new Map([...df].map(([term,n])=>[term,Math.log((1+entries.length)/(1+n))+1]));
type Vector=Map<string,number>;
function vector(doc:string[]):Vector {
  const counts=new Map<string,number>();
  for(const t of doc) if(idf.has(t)) counts.set(t,(counts.get(t)??0)+1);
  return new Map([...counts].map(([t,n])=>[t,(1+Math.log(n))*idf.get(t)!]));
}
const norm=(v:Vector)=>Math.hypot(...v.values());
const docs=documents.map(vector);
const norms=docs.map(norm);
function similarity(q:Vector,d:Vector,qn:number,dn:number):number {
  let dot=0;for(const [t,w] of q) dot+=w*(d.get(t)??0);
  return qn&&dn?Math.min(1,dot/(qn*dn)):0;
}
function preferences(value:unknown):string[] {
  return Array.isArray(value)?value.filter((x):x is string=>typeof x==="string").slice(0,20).flatMap(x=>tokens(x.slice(0,200))):[];
}
export type RankedGift={name:string;category:string;estimatedPrice:number;reason:string;matchScore:number|null};
export type RecommendationResult={suggestions:RankedGift[];method:"tfidf"|"catalog-fallback";priceBasis:"inr-estimate"|"budget-allocation";catalogSize:number};
export function recommendGifts(wishlist:unknown,interests:unknown,budget:number,currency="INR"):RecommendationResult {
  const priceBasis=currency==="INR"?"inr-estimate":"budget-allocation";
  const result:RecommendationResult={suggestions:[],method:"catalog-fallback",priceBasis,catalogSize:entries.length};
  if(!Number.isFinite(budget)||budget<1)return result;
  const w=vector(preferences(wishlist)),i=vector(preferences(interests)),wn=norm(w),inorm=norm(i);
  const weightW=wn?(inorm ? 0.7 : 1):0,weightI=inorm?(wn ? 0.3 : 1):0;
  const ranked=entries.map((e,index)=>{
    const score=weightW*similarity(w,docs[index],wn,norms[index])+weightI*similarity(i,docs[index],inorm,norms[index]);
    const price=priceBasis==="inr-estimate"?e.inr:Math.max(1,Math.floor(budget*.5));
    return {e,index,score,price};
  }).filter(x=>x.price<=budget).sort((a,b)=>b.score-a.score||a.price-b.price||a.index-b.index);
  const relevant=ranked.filter(x=>x.score>0);
  const defaults=new Set(["Handwritten card and small treat","Bookmark set","Notebook","Reusable mug","Pocket puzzle","Chocolate assortment","Stationery set"]);
  const options=relevant.length?relevant:ranked.filter(x=>defaults.has(x.e.name));
  result.method=relevant.length?"tfidf":"catalog-fallback";
  result.suggestions=options.slice(0,6).map(({e,index,score,price})=>{
    // Reasons expose only catalogue terms, never the original preference strings.
    const shared=[...new Set([...w.keys(),...i.keys()])].filter(t=>docs[index].has(t)).slice(0,3);
    return {name:e.name,category:e.category,estimatedPrice:price,matchScore:relevant.length?Math.round(score*100):null,
      reason:shared.length?"Matches catalogue keywords: "+shared.join(", ")+".":"General gift idea; no matching catalogue terms within budget."};
  });
  return result;
}
