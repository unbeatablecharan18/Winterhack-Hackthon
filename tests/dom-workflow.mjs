import {fileURLToPath} from "node:url";
// React DOM simulation with real loopback Lambda/API and test-only fake auth.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { Window } from "./dom-deps/node_modules/happy-dom/lib/index.js";
const require=createRequire(import.meta.url);
const {buildSync}=require("../infra/node_modules/esbuild");
const window=new Window({url:"http://127.0.0.1:5173/"});
const document=window.document;
document.body.innerHTML='<div id="root"></div>';
for(const [name,value] of Object.entries({window,document,navigator:window.navigator,location:window.location,sessionStorage:window.sessionStorage,HTMLElement:window.HTMLElement,HTMLInputElement:window.HTMLInputElement,HTMLSelectElement:window.HTMLSelectElement,HTMLTextAreaElement:window.HTMLTextAreaElement,Event:window.Event,MouseEvent:window.MouseEvent,IS_REACT_ACT_ENVIRONMENT:true})) Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});
window.confirm=()=>true;
const tmp=mkdtempSync(join(tmpdir(),"ss-dom-"));
const bundle=join(tmp,"dom.cjs");
const auth=fileURLToPath(new URL("../frontend/test-local/auth.tsx",import.meta.url));
buildSync({entryPoints:[fileURLToPath(new URL("../frontend/test-local/dom-entry.tsx",import.meta.url))],outfile:bundle,bundle:true,platform:"node",format:"cjs",jsx:"automatic",define:{"import.meta.env.VITE_API_URL":JSON.stringify("http://127.0.0.1:8793"),"process.env.NODE_ENV":JSON.stringify("development")},alias:{"aws-amplify/auth":auth,"@aws-amplify/ui-react":auth}});
const {mount,act}=require(bundle);
const prefix=randomBytes(4).toString("hex");
let unmount;
const text=()=>document.body.innerText;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(test,label) { for(let i=0;i<100;i++){if(test())return;await act(async()=>{await pause(40)});}throw new Error(label+"\n"+text().slice(-2000)); }
function form(h){return [...document.querySelectorAll("form")].find(f=>[...f.querySelectorAll("h2,h3")].some(x=>x.textContent===h));}
function field(f,label){if(!f)return undefined;return [...f.querySelectorAll("label")].find(x=>x.textContent.startsWith(label))?.querySelector("input,textarea,select");}
function button(label,scope=document){return [...scope.querySelectorAll("button")].find(x=>x.textContent.trim()===label);}
async function change(el,value){
 assert.ok(el,"missing input");
 const proto=Object.getPrototypeOf(el);
 const setter=Object.getOwnPropertyDescriptor(proto,"value")?.set;
 assert.ok(setter,"no native setter");
 await act(async()=>{setter.call(el,value);el.dispatchEvent(new window.Event(el.tagName==="SELECT"?"change":"input",{bubbles:true}));});
}
async function click(label,scope=document) {
 const b=button(label,scope);assert.ok(b,label);assert.ok(!b.disabled,"disabled "+label);
 await act(async()=>{b.click();await pause(20)});
}
async function submit(f) {await act(async()=>{f.dispatchEvent(new window.Event("submit",{bubbles:true,cancelable:true}));await pause(20)});}
async function login(id,url="http://127.0.0.1:5173/"){
 if(unmount)await act(async()=>unmount());
 window.history.replaceState({}, "", url);window.sessionStorage.setItem("test-user",prefix+id);
 await act(async()=>{unmount=mount();await pause(50);});
 await waitFor(()=>text().includes("My Secret Santa groups"),"dashboard not rendered");
 await waitFor(()=>!text().includes("Loading groups..."),"groups not loaded");
}
async function create(name,display){
 const f=form("Create a group");
 await change(field(f,"Group name"),name);await change(field(f,"Your display name"),display);
 await submit(f);
 await waitFor(()=>document.querySelector(".invite-notice code"),"invite not generated");
 return document.querySelector(".invite-notice code").textContent;
}
const args=url=>new URLSearchParams(new URL(url).hash.slice(1));
async function joinGroup(url,display,secret){
 const f=form("Join a group"),data=args(url);
 await change(field(f,"Group ID"),data.get("groupId"));await change(field(f,"Invitation token"),data.get("invite"));
 await change(field(f,"Your display name"),display);await change(field(f,"Wishlist items"),secret+"\ncricket batting practice");
 await submit(f);
 await waitFor(()=>field(document.querySelector(".group-select-row"),"Choose a group")?.value===data.get("groupId"),"correct group not selected");
 assert.equal(field(form("Join a group"),"Invitation token").value,"");
}
try{
 await login("a");const invite=await create("DOM Exchange","Alice");
 await login("b");await create("Existing group","Bob");await joinGroup(invite,"Bob","dom-secret-b");
 await login("c",invite);await joinGroup(invite,"Charlie","dom-secret-c");
 await login("d");await joinGroup(invite,"Diana","dom-secret-d");
 await login("e");await joinGroup(invite,"Eve","dom-secret-e");
 await login("a");
 await waitFor(()=>text().includes("5 members"),"incorrect count");
 await waitFor(()=>document.querySelector(".participants-panel")?.innerText.includes("Eve"),"roster not loaded");
 assert.ok(!document.querySelector(".participants-panel").innerText.includes("dom-secret"));
 const w=form("Your private wishlist");await waitFor(()=>!field(w,"Gift ideas").disabled,"wishlist not loaded");await change(field(w,"Gift ideas"),"dom-secret-a");await submit(w);await waitFor(()=>text().includes("Wishlist updated."),"wishlist not saved");
 const c=form("Pair restrictions");await waitFor(()=>!field(c,"Participant A").disabled && field(c,"Participant A").options.length===6,"restrictions not loaded");
 await change(field(c,"Participant A"),prefix+"a");await change(field(c,"Participant B"),prefix+"b");await click("Add blocked pair",c);assert.ok(c.querySelector(".pair-list li"),"restriction not added");await submit(c);await waitFor(()=>text().includes("Pair restrictions saved."),"restrictions not saved");
 await click("Generate Secret Santa draw");await waitFor(()=>text().includes("Draw version 1"),"draw not completed");
 const targets={};
 for(const [id,name] of [["a","Alice"],["b","Bob"],["c","Charlie"],["d","Diana"],["e","Eve"]]){
  await login(id); // b initially has another group; select intended one
  const select=field(document.querySelector(".group-select-row"),"Choose a group");
  if(select.value!==args(invite).get("groupId"))await change(select,args(invite).get("groupId"));
  await waitFor(()=>button("Reveal my recipient"),"reveal not available");await click("Reveal my recipient");
  await waitFor(()=>document.querySelector(".recipient-card h2"),"recipient unavailable");
  targets[name]=document.querySelector(".recipient-card h2").textContent;
  assert.notEqual(targets[name],name);assert.ok(document.querySelector(".recipient-card").innerText.includes("dom-secret"));
  assert.ok(button("Wishlist locked").disabled);
  await click("Hide recipient");assert.ok(!document.querySelector(".recipient-card"));
  if(id==="a"){await click("Find matching gifts");await waitFor(()=>text().includes("Content-based matches")&&text().includes("Relevance score:"),"ranked gifts not rendered");}
  if(id!=="a")assert.ok(!text().includes("Wishlist readiness"));
  if(id!=="a")assert.ok(!text().includes("Smart dropout recovery"));
 }
 assert.equal(new Set(Object.values(targets)).size,5);assert.notEqual(targets.Alice,"Bob");assert.notEqual(targets.Bob,"Alice");
 await login("a");await waitFor(()=>document.querySelector("select")&&[...document.querySelectorAll("label")].some(x=>x.textContent.startsWith("Participant leaving")&&x.querySelectorAll("option").length===5),"dropout roster not loaded");
 const dropout=[...document.querySelectorAll("section")].find(s=>s.querySelector("h3")?.textContent==="Smart dropout recovery");
 const select=field(dropout,"Participant leaving");await change(select,prefix+"c");await click("Remove and recover draw",dropout);
 await waitFor(()=>text().includes("4 members")&&text().includes("Draw version 2"),"recovery not completed");
 assert.ok(!document.querySelector(".recipient-card"));
 await click("Reveal my recipient");await waitFor(()=>document.querySelector(".recipient-card h2"),"recovered recipient unavailable");assert.notEqual(document.querySelector(".recipient-card h2").textContent,"Charlie");
 await login("c");await waitFor(()=>text().includes("No groups yet"),"dropped group still visible");
 assert.ok(!document.querySelector(".recipient-card"));
 console.log("PASS: actual React DOM, five fake sessions, two groups, manual/invite joins, roster privacy, wishlist, restrictions, draw, five reveals, recovery, dropped membership");
}finally{ if(unmount)await act(async()=>unmount()); await Promise.race([window.happyDOM.close(),pause(500)]);rmSync(tmp,{recursive:true,force:true});}

process.exit(0);
