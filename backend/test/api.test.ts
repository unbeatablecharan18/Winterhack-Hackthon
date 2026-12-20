import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { validateAssignments } from "../src/matching.js";

const mocks = vi.hoisted(() => ({ send: vi.fn(), bedrock: vi.fn() }));
vi.mock("@aws-sdk/lib-dynamodb", async original => {
  const actual = await original<typeof import("@aws-sdk/lib-dynamodb")>();
  return { ...actual, DynamoDBDocumentClient: { from: () => ({ send: mocks.send }) } };
});
vi.mock("@aws-sdk/client-bedrock-runtime", async original => {
  const actual = await original<typeof import("@aws-sdk/client-bedrock-runtime")>();
  return { ...actual, BedrockRuntimeClient: class { send = mocks.bedrock; } };
});
const groupId = "test-group-123";
const pk = `GROUP#${groupId}`;
type Item = Record<string, any>;
let items: Map<string, Item>;
let transaction: any[];
let rejectTransaction = false;
let onRead: ((key: string) => void) | undefined;
const key = (p: string, s: string) => `${p}|${s}`;
const put = (item: Item) => items.set(key(item.PK,item.SK),structuredClone(item));
const get = (p: string,s: string) => items.get(key(p,s));
let handler: typeof import("../src/index.js").handler;
const ids = ["a","b","c","d","e"];
const initial = {a:"b",b:"c",c:"d",d:"e",e:"a"};
function fixture(blocked: Record<string,string[]> = {}, activeIds=ids, old: Record<string,string>=initial) {
  items = new Map();
  put({PK:pk,SK:"META",groupId,groupName:"Winter",organizerId:"a",status:"DRAWN",memberCount:activeIds.length,drawVersion:1,constraintsVersion:1,budgetAmount:1000,currency:"INR",exchangeDate:"2026-12-25"});
  for (const id of activeIds) {
    put({PK:pk,SK:`MEMBER#${id}`,status:"ACTIVE",userId:id,displayName:`Person ${id}`,role:id==="a"?"ORGANIZER":"PARTICIPANT"});
    put({PK:pk,SK:`WISHLIST#${id}`,userId:id,wishlistItems:[`private-${id}`],interests:[`interest-${id}`]});
    put({PK:pk,SK:`CONSTRAINT#${id}`,userId:id,blockedRecipientIds:blocked[id]??[]});
    put({PK:pk,SK:`ASSIGNMENT#${id}`,giverId:id,recipientId:old[id],drawVersion:1});
    put({PK:`USER#${id}`,SK:pk,groupId,status:"ACTIVE",role:id==="a"?"ORGANIZER":"PARTICIPANT"});
  }
  put({PK:pk,SK:"DRAW#0001",drawVersion:1,assignments:old});
}
beforeAll(async () => {
  vi.stubEnv("TABLE_NAME","test");
  vi.stubEnv("BEDROCK_MODEL_ID","mock-model");
  handler=(await import("../src/index.js")).handler;
});
beforeEach(() => {
  fixture();
  transaction=[]; rejectTransaction=false; onRead=undefined;
  mocks.send.mockReset();
  mocks.bedrock.mockReset();
  mocks.bedrock.mockResolvedValue({output:{message:{content:[{text:JSON.stringify({wishlistThemes:["reading"],suggestions:[{name:"Book",category:"Books",estimatedPrice:500,reason:"Interest"}]})}]}}});
  mocks.send.mockImplementation(async (command) => {
    const input=command.input;
    if (command.constructor.name === "GetCommand") {
      onRead?.(input.Key.SK);
      return {Item:structuredClone(get(input.Key.PK,input.Key.SK))};
    }
    if (command.constructor.name === "QueryCommand") {
      const values=input.ExpressionAttributeValues;
      return {Items:structuredClone([...items.values()].filter(x=>x.PK===values[":pk"] && (!values[":prefix"]||x.SK.startsWith(values[":prefix"]))))};
    }
    if (command.constructor.name === "TransactWriteCommand") {
      transaction=input.TransactItems;
      if (rejectTransaction) throw Object.assign(new Error("simulated cancellation"),{name:"TransactionCanceledException"});
      // Simulated atomic apply for this fixture, not a DynamoDB expression interpreter.
      const next=new Map(items);
      for(const action of transaction) {
        if(action.Put) { const x=action.Put.Item; if(action.Put.ConditionExpression==="attribute_not_exists(PK)" && next.has(key(x.PK,x.SK))) throw Object.assign(new Error("exists"),{name:"TransactionCanceledException"}); next.set(key(x.PK,x.SK),structuredClone(x)); }
        if(action.Delete) { const x=action.Delete.Key; next.delete(key(x.PK,x.SK)); }
        if(action.Update) {
          const {Key,ExpressionAttributeValues:v}=action.Update;
          const k=key(Key.PK,Key.SK); const current=next.get(k)!;
          if(Key.PK==="AI_QUOTA"){const count=current?.attemptCount??0;if(count>=v[":limit"])throw Object.assign(new Error("quota"),{name:"TransactionCanceledException"});next.set(k,{...Key,attemptCount:count+1});}
          else if(Key.SK==="META" && action.Update.UpdateExpression.startsWith("SET inviteVersion")) next.set(k,{...current,inviteVersion:v[":next"]});
          else if(Key.SK==="META") next.set(k,{...current,drawVersion:v[":next"],memberCount:v[":remaining"]});
          else next.set(k,{...current,status:v[":dropped"]});
        }
      }
      items=next;
      return {};
    }
    throw new Error("Unexpected command");
  });
});
async function call(method:string, route:string, user:string, body?:unknown, tokenUse="access") {
  const rawPath=route==="groups"?"/groups":route==="ai"?"/ai/suggest":`/groups/${groupId}/${route}`;
  const event={rawPath, requestContext:{http:{method},authorizer:{jwt:{claims:{sub:user,token_use:tokenUse}}}},pathParameters:{groupId},
    queryStringParameters:{userId:"e"}, body:body===undefined?undefined:JSON.stringify(body)} as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
  const res=await handler(event);
  return {status:res.statusCode,body:JSON.parse(res.body!),headers:res.headers};
}
const recover=(user="a",participantId="c",expectedDrawVersion=1)=>call("POST","dropout",user,{participantId,expectedDrawVersion});
describe("API privacy and recovery",()=>{
  it("roster returns only public membership fields even for organizer",async()=>{
    for(const user of ["a","b"]){
      const r=await call("GET","participants",user);
      expect(r.status).toBe(200);
      expect(r.body.participants).toHaveLength(5);
      expect(JSON.stringify(r.body)).not.toMatch(/private-|interest-|recipientId|ASSIGNMENT#/);
      expect(Object.keys(r.body.participants[0]).sort()).toEqual(["displayName","role","status","userId"]);
      expect(r.headers?.["cache-control"]).toBe("no-store");
    }
  });
  it("own wishlist is derived only from JWT, not body or query parameters",async()=>{
    const r=await call("GET","wishlist","b",{userId:"e"});
    expect(r.status).toBe(200);
    expect(r.body).toEqual({wishlistItems:["private-b"],interests:["interest-b"]});
  });
  it("only assigned recipient is revealed, including for organizer",async()=>{
    for(const user of ["a","d"]){
      const r=await call("GET","reveal",user,{userId:"e"});
      expect(r.status).toBe(200);
      expect(r.body.recipient.wishlistItems).toEqual([`private-${initial[user as keyof typeof initial]}`]);
      expect(r.body.drawVersion).toBe(1);
      expect(r.body).not.toHaveProperty("assignments");
    }
  });
  it("before draw, even organizers cannot reveal another wishlist",async()=>{
    get(pk,"META")!.status="OPEN";
    expect((await call("GET","reveal","a")).status).toBe(409);
    expect((await call("POST","ai","a",{groupId})).status).toBe(409);
    const r=await call("GET","wishlist","a",{userId:"b"});
    expect(r.body.wishlistItems).toEqual(["private-a"]);
    expect(mocks.bedrock).not.toHaveBeenCalled();
  });
  it("wishlist writes use caller identity instead of supplied userId",async()=>{
    get(pk,"META")!.status="OPEN";
    const r=await call("PUT","wishlist","b",{userId:"e",wishlistItems:["my new item"],interests:[]});
    expect(r.status).toBe(200);
    expect(get(pk,"WISHLIST#b")?.wishlistItems).toEqual(["my new item"]);
    expect(get(pk,"WISHLIST#e")?.wishlistItems).toEqual(["private-e"]);
    expect(transaction.length).toBe(2);
    expect(transaction[0].ConditionCheck.ConditionExpression).toContain("#status = :open");
  });
  it("outsiders and ID tokens cannot read protected data",async()=>{
    for(const route of ["participants","wishlist","reveal"]){
      expect((await call("GET",route,"outsider")).status).toBe(403);
      expect((await call("GET",route,"a",undefined,"id")).status).toBe(401);
    }
    expect((await call("POST","ai","outsider",{groupId})).status).toBe(403);
    expect(mocks.bedrock).not.toHaveBeenCalled();
  });
  it("non-organizer, organizer self exit, and stale version cannot mutate draw",async()=>{
    expect((await recover("b")).status).toBe(403);
    expect((await recover("a","a")).status).toBe(400);
    expect((await recover("a","c",2)).status).toBe(409);
    expect(transaction).toHaveLength(0);
  });
  it("recovery publishes only aggregate result, revokes access and preserves unchanged assignments",async()=>{
    const r=await recover();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({drawVersion:2,participantCount:4,changedCount:1});
    expect(Object.keys(r.body).sort()).toEqual(["changedCount","drawVersion","message","participantCount"]);
    expect(get(pk,"META")).toMatchObject({drawVersion:2,memberCount:4});
    expect(get(pk,"ASSIGNMENT#c")).toBeUndefined();
    expect(get(pk,"MEMBER#c")?.status).toBe("DROPPED");
    expect(get("USER#c",pk)?.status).toBe("DROPPED");
    const remaining=["a","b","d","e"];
    const mapping=Object.fromEntries(remaining.map(id=>[id,get(pk,`ASSIGNMENT#${id}`)!.recipientId]));
    expect(validateAssignments(remaining,mapping,{})).toBe(true);
    expect(mapping).toEqual({a:"b",b:"d",d:"e",e:"a"});
    expect(get(pk,"DRAW#0001")?.assignments).toEqual(initial);
    expect(get(pk,"DRAW#0002")?.assignments).toEqual(mapping);
    expect(transaction).toHaveLength(9);
    expect(transaction.find(x=>x.Update?.Key.SK==="META").Update.ConditionExpression).toContain("drawVersion = :old");
    expect(transaction.filter(x=>x.Put?.Item.SK.startsWith("ASSIGNMENT#")).every(x=>x.Put.ConditionExpression==="drawVersion = :old")).toBe(true);
    for(const route of ["participants","wishlist","reveal"]) expect((await call("GET",route,"c")).status).toBe(403);
    expect((await call("GET","groups","c")).body.groups).toEqual([]);
    expect((await call("POST","ai","c",{groupId})).status).toBe(403);
    expect((await call("GET","reveal","b")).body.recipient.wishlistItems).toEqual(["private-d"]);
    expect((await recover()).status).toBe(409);
    expect((await recover("a","c",2)).status).toBe(409);
  });
  it("can recover a second dropout without matching removed participants",async()=>{
    const six=["a","b","c","d","e","f"];
    fixture({a:["c"],c:["a"]},six,{a:"b",b:"c",c:"d",d:"e",e:"f",f:"a"});
    expect((await recover("a","c",1)).status).toBe(200);
    const next=await recover("a","e",2);
    expect(next.status).toBe(200);
    expect(next.body).toMatchObject({drawVersion:3,participantCount:4,changedCount:1});
    const survivors=["a","b","d","f"];
    const mapping=Object.fromEntries(survivors.map(id=>[id,get(pk,`ASSIGNMENT#${id}`)!.recipientId]));
    expect(validateAssignments(survivors,mapping,{})).toBe(true);
    expect(get(pk,"MEMBER#c")?.status).toBe("DROPPED");
    expect(get(pk,"MEMBER#e")?.status).toBe("DROPPED");
  });
  it("cancelled transaction keeps the original snapshot unchanged",async()=>{
    rejectTransaction=true;
    const before=structuredClone(items);
    const r=await recover();
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("RECOVERY_CONFLICT");
    expect(items).toEqual(before);
  });
  it("rejects infeasible recovery without writes",async()=>{
    // c and d trade exclusively; removing d isolates c.
    fixture({c:["a","b","e"],a:["c"],b:["c"],e:["c"]},ids,{a:"b",b:"e",e:"a",c:"d",d:"c"});
    const r=await recover("a","d");
    expect(r.status).toBe(409); expect(r.body.error).toBe("NO_VALID_RECOVERY");
    expect(transaction).toHaveLength(0);
  });
  it("requires three remaining active members",async()=>{
    fixture({},["a","b","c"],{a:"b",b:"c",c:"a"});
    expect((await recover()).body.error).toBe("INVALID_GROUP_SIZE");
    expect(transaction).toHaveLength(0);
  });
  it("discard a reveal if draw version changes during reads",async()=>{
    onRead=sk=>{ if(sk==="WISHLIST#b") get(pk,"META")!.drawVersion=2; };
    const r=await call("GET","reveal","a");
    expect(r.status).toBe(409);
    expect(JSON.stringify(r.body)).not.toContain("private-b");
  });
  it("Bedrock receives only derived categories, no raw private preferences, and caches per giver",async()=>{
    get(pk,"WISHLIST#b")!.interests=["cricket", "private-email@example.test"];
    const r=await call("POST","ai","a",{groupId,userId:"e",useAI:true});
    expect(r.status).toBe(200);
    const prompt=JSON.stringify(mocks.bedrock.mock.calls[0][0].input);
    expect(prompt).toContain("Sports & fitness");
    for(const id of ids) expect(prompt).not.toContain(`private-${id}`);
    expect(prompt).not.toContain("private-email");
    expect(r.body.drawVersion).toBe(1);expect(r.body.source).toBe("bedrock");
    const again=await call("POST","ai","a",{groupId,useAI:true});
    expect(again.body).toEqual(r.body);expect(mocks.bedrock).toHaveBeenCalledTimes(1);
    expect((await call("POST","ai","b",{groupId,useAI:true})).status).toBe(200);
    expect(mocks.bedrock).toHaveBeenCalledTimes(2);
  });
  it("discard gift suggestions if recovery occurs while model is running",async()=>{
    mocks.bedrock.mockImplementationOnce(async()=>{
      get(pk,"META")!.drawVersion=2;
      return {output:{message:{content:[{text:JSON.stringify({suggestions:[{name:"Secret",estimatedPrice:100}]})}]}}};
    });
    const r=await call("POST","ai","a",{groupId,useAI:true});
    expect(r.status).toBe(409); expect(r.body).not.toHaveProperty("suggestions");
  });
  it("private catalogue recommendations do not invoke Bedrock",async()=>{
    const r=await call("POST","ai","a",{groupId});
    expect(r.body.source).toBe("local");expect(r.body.suggestions.length).toBeGreaterThan(0);
    expect(mocks.bedrock).not.toHaveBeenCalled();
  });
  it("ranked gifts use only the caller's assigned recipient, never supplied userId or wishlist",async()=>{
    get(pk,"WISHLIST#b")!.wishlistItems=["cricket batting practice","private@example.test"];
    get(pk,"WISHLIST#b")!.interests=["sports"];
    get(pk,"WISHLIST#e")!.wishlistItems=["manga"];
    const r=await call("POST","ai","a",{groupId,userId:"e",wishlistItems:["manga"],useAI:false});
    expect(r.status).toBe(200);expect(r.body.method).toBe("tfidf");
    expect(r.body.suggestions[0].name).toContain("Cricket");
    expect(JSON.stringify(r.body)).not.toContain("private@example.test");
    expect(mocks.bedrock).not.toHaveBeenCalled();
  });
  it("recommendations reject an outsider and stale draw",async()=>{
    expect((await call("POST","ai","outsider",{groupId})).status).toBe(403);
    onRead=sk=>{if(sk==="WISHLIST#b")get(pk,"META")!.drawVersion=2;};
    const r=await call("POST","ai","a",{groupId});expect(r.status).toBe(409);expect(r.body).not.toHaveProperty("suggestions");
  });
  it("uses fallback after failed inference and does not repeatedly invoke",async()=>{
    mocks.bedrock.mockRejectedValueOnce(new Error("unavailable"));
    const r=await call("POST","ai","a",{groupId,useAI:true});
    expect(r.body.source).toBe("local");
    expect((await call("POST","ai","a",{groupId,useAI:true})).body).toEqual(r.body);
    expect(mocks.bedrock).toHaveBeenCalledTimes(1);
  });
  it("AI concurrency claims prevent duplicate invocations",async()=>{
    const results=await Promise.all([call("POST","ai","a",{groupId,useAI:true}),call("POST","ai","a",{groupId,useAI:true})]);
    expect(results.every(r=>r.status===200)).toBe(true);
    expect(mocks.bedrock).toHaveBeenCalledTimes(1);
  });
  it("organizer sees only aggregate wishlist counts",async()=>{
    get(pk,"WISHLIST#b")!.wishlistItems=[];get(pk,"WISHLIST#b")!.interests=[];
    const result=await call("GET","progress","a");
    expect(result.body).toEqual({memberCount:5,wishlistCount:4});
    expect((await call("GET","progress","b")).status).toBe(403);
  });
  it("only organizer can renew open group invite and raw token is never stored",async()=>{
    get(pk,"META")!.status="OPEN";
    expect((await call("POST","invite","b")).status).toBe(403);
    const r=await call("POST","invite","a");expect(r.status).toBe(200);
    expect(get(pk,"META")!.inviteVersion).toBe(1);
    expect(JSON.stringify([...items.values()])).not.toContain(r.body.inviteToken);
    get(pk,"META")!.status="DRAWN";
    expect((await call("POST","invite","a")).status).toBe(409);
  });
  it("global UTC quota blocks model calls and falls back",async()=>{
    put({PK:"AI_QUOTA",SK:new Date().toISOString().slice(0,10),attemptCount:100});
    const r=await call("POST","ai","a",{groupId,useAI:true});
    expect(r.body.source).toBe("local");expect(mocks.bedrock).not.toHaveBeenCalled();
    expect(get(pk,"GIFT#a#1")).toBeUndefined();
  });
});
