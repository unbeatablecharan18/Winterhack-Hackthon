// Fixed categories are the only recipient-derived information sent to Bedrock.
// Raw wishlists, names, contact details and assignment IDs never enter the prompt.
const catalog = [
  {theme:"Books & reading", pattern:/\b(book|books|reading|novel|novels|manga|library)\b/i, ideas:["Paperback book","Reading light","Bookmark set"]},
  {theme:"Sports & fitness", pattern:/\b(cricket|sport|sports|fitness|gym|football|badminton|running|yoga)\b/i, ideas:["Sports accessory","Training towel","Reusable water bottle"]},
  {theme:"Technology", pattern:/\b(tech|technology|gaming|game|games|headphones|computer|phone|electronics|gadgets)\b/i, ideas:["Phone stand","Cable organizer","Desk accessory"]},
  {theme:"Art & creativity", pattern:/\b(art|paint|painting|drawing|craft|crafts|music|guitar|sketch|photography)\b/i, ideas:["Sketchbook","Creative supplies","Craft kit"]},
  {theme:"Food & drink", pattern:/\b(coffee|tea|chocolate|cooking|baking|food|snack|mug)\b/i, ideas:["Tea sampler","Snack assortment","Reusable mug"]},
  {theme:"Home & lifestyle", pattern:/\b(home|plant|plants|garden|decor|stationery|journal|notebook|travel)\b/i, ideas:["Notebook","Small desk plant","Travel pouch"]},
] as const;
export function giftThemes(wishlist: unknown, interests: unknown): string[] {
  const text = [wishlist, interests].flatMap(value => Array.isArray(value) ? value.filter(x => typeof x === "string") : []).join(" ");
  return catalog.filter(category => category.pattern.test(text)).map(category => category.theme);
}
export type GiftIdea = {name:string;category:string;estimatedPrice:number;reason:string};
export function localGiftIdeas(themes: string[], budget: number): GiftIdea[] {
  const matches = catalog.filter(category => themes.includes(category.theme));
  const source = matches.length ? matches.flatMap(x => x.ideas.map(name => ({name, category:x.theme}))) :
    [{name:"Handwritten card and a small treat", category:"Thoughtful gifts"},{name:"Reusable mug",category:"Everyday essentials"},{name:"Notebook",category:"Stationery"},{name:"Small puzzle",category:"Entertainment"}];
  return source.slice(0,6).map((idea,i) => ({...idea,estimatedPrice:Math.max(1,Math.round(budget * [0.35,0.55,0.8,0.65,0.45,0.9][i])),reason:"Suggested spending allocation; compare actual prices before choosing."}));
}
export function validatedIdeas(raw: unknown,budget:number): GiftIdea[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((entry): entry is Record<string,unknown> => !!entry && typeof entry === "object")
    .map(entry => ({name:typeof entry.name==="string"?entry.name.trim().slice(0,100):"",category:typeof entry.category==="string"?entry.category.trim().slice(0,50):"General",estimatedPrice:typeof entry.estimatedPrice==="number"?entry.estimatedPrice:NaN,reason:typeof entry.reason==="string"?entry.reason.slice(0,300):""}))
    .filter(entry=>entry.name && Number.isInteger(entry.estimatedPrice) && entry.estimatedPrice>0 && entry.estimatedPrice<=budget)
    .filter((entry,i,all)=>all.findIndex(other=>other.name.toLowerCase()===entry.name.toLowerCase())===i).slice(0,6);
}
