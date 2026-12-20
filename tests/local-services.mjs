import {fileURLToPath} from "node:url";
// TEST ONLY. Loopback services, ephemeral store, fixed fake users; never deploy.
import http from "node:http";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const require = createRequire(import.meta.url);
const { buildSync } = require("../infra/node_modules/esbuild");
const { marshall, unmarshall } = require("../backend/node_modules/@aws-sdk/util-dynamodb");
const db = new Map();
const key = o => JSON.stringify([o.PK,o.SK]);
const data = x => x ? unmarshall(x) : undefined;
const wire = x => marshall(x,{removeUndefinedValues:true});
const resolve = (s,item,values,names) => s.startsWith(":") ? values[s] : item?.[names[s]??s];
function condition(expr,item,values,names) {
  if(!expr) return true;
  return expr.split(" AND ").every(term=>{
    const notExists=term.match(/^attribute_not_exists\(([^)]+)\)$/);
    if(notExists) return resolve(notExists[1],item,values,names)===undefined;
    const m=term.match(/^(\S+) (=|<) (\S+)$/);
    if(!m) throw new Error("Unsupported condition: "+term);
    const a=resolve(m[1],item,values,names),b=resolve(m[3],item,values,names);
    return a!==undefined && b!==undefined && (m[2]==="="?a===b:a<b);
  });
}
function reply(res,status,payload) { res.writeHead(status,{"content-type":"application/x-amz-json-1.0"});res.end(JSON.stringify(payload)); }
const read=async req=>{ let raw="";for await (const x of req)raw+=x;return raw?JSON.parse(raw):{}; };
const dynamo=http.createServer(async(req,res)=>{
  try{
    const input=await read(req), op=req.headers["x-amz-target"]?.split(".").pop();
    if(op==="GetItem"){
      const item=db.get(key(data(input.Key)));return reply(res,200,item?{Item:wire(item)}:{});
    }
    if(op==="Query"){
      const v=data(input.ExpressionAttributeValues);
      const all=[...db.values()].filter(x=>x.PK===v[":pk"]&&(!v[":prefix"]||x.SK.startsWith(v[":prefix"]))).sort((a,b)=>a.SK.localeCompare(b.SK));
      const start=input.ExclusiveStartKey?all.findIndex(x=>key(x)===key(data(input.ExclusiveStartKey)))+1:0;
      const items=all.slice(start,start+3); // deliberately tiny pages exercise pagination
      const last=items.at(-1);
      return reply(res,200,{Items:items.map(wire),Count:items.length,...(start+items.length<all.length?{LastEvaluatedKey:wire({PK:last.PK,SK:last.SK})}:{})});
    }
    if(op==="TransactWriteItems"){
      const next=new Map(db), seen=new Set();
      for(const action of input.TransactItems){
        const [type,a]=Object.entries(action)[0];
        const k=key(data(a.Key??a.Item)),old=db.get(k);
        if(seen.has(k))throw new Error("duplicate target in transaction");
        seen.add(k);
        const vals=data(a.ExpressionAttributeValues)??{},names=a.ExpressionAttributeNames??{};
        if(!condition(a.ConditionExpression,old,vals,names))return reply(res,400,{__type:"com.amazonaws.dynamodb.v20120810#TransactionCanceledException",message:"Simulated conditional cancellation"});
        if(type==="Put")next.set(k,data(a.Item));
        else if(type==="Delete") next.delete(k);
        else if(type==="ConditionCheck"){}
        else if(type==="Update"){
          if(!a.UpdateExpression.startsWith("SET "))throw new Error("unsupported update");
          const item={...old};
          for(const part of a.UpdateExpression.slice(4).split(", ")){
            const [attr,expr]=part.split(" = "),terms=expr.split(" + ");
            item[names[attr]??attr]=terms.length===1?resolve(terms[0],old,vals,names):resolve(terms[0],old,vals,names)+resolve(terms[1],old,vals,names);
          }
          next.set(k,item);
        }else throw new Error("unsupported action "+type);
      }
      db.clear();for(const [k,v] of next)db.set(k,v);
      return reply(res,200,{});
    }
    throw new Error("Unsupported operation: "+op);
  }catch(e){console.error("emulator error",e.message);reply(res,400,{__type:"ValidationException",message:e.message});}
});
await new Promise(r=>dynamo.listen(8794,"127.0.0.1",r));
Object.assign(process.env,{TABLE_NAME:"test-only",AWS_REGION:"us-east-1",AWS_ACCESS_KEY_ID:"LOCALTEST",AWS_SECRET_ACCESS_KEY:"LOCALTEST",AWS_ENDPOINT_URL_DYNAMODB:"http://127.0.0.1:8794",BEDROCK_MODEL_ID:"",AWS_EC2_METADATA_DISABLED:"true"});
const tmp=mkdtempSync(join(tmpdir(),"ss-test-"));
const output=join(tmp,"handler.cjs");
buildSync({entryPoints:[fileURLToPath(new URL("../backend/src/index.ts",import.meta.url))],outfile:output,bundle:true,platform:"node",format:"cjs",target:"node24"});
const {handler}=require(output);
const api=http.createServer(async(req,res)=>{
  res.setHeader("access-control-allow-origin","http://127.0.0.1:5173");
  res.setHeader("access-control-allow-headers","authorization,content-type");
  res.setHeader("access-control-allow-methods","GET,POST,PUT,OPTIONS");
  if(req.method==="OPTIONS"){res.writeHead(204);res.end();return;}
  const url=new URL(req.url,"http://127.0.0.1"), match=url.pathname.match(/^\/groups\/([^/]+)\//);
  const auth=req.headers.authorization?.match(/^Bearer (test|id)-([a-z0-9]+)$/);
  const claims=auth?{sub:auth[2],token_use:auth[1]==="test"?"access":"id"}:undefined;
  let body="";for await(const x of req)body+=x;
  try{
    const r=await handler({rawPath:url.pathname,requestContext:{http:{method:req.method},authorizer:{jwt:{claims}}},pathParameters:match?{groupId:decodeURIComponent(match[1])}:undefined,body});
    res.writeHead(r.statusCode,r.headers);res.end(r.body);
  }catch(e){res.writeHead(500);res.end(JSON.stringify({message:"Harness error"}));console.error(e);}
});
await new Promise(r=>api.listen(8793,"127.0.0.1",r));
console.log("Loopback test API ready http://127.0.0.1:8793");
for(const signal of ["SIGINT","SIGTERM"])process.on(signal,()=>{rmSync(tmp,{recursive:true,force:true});process.exit(0);});
