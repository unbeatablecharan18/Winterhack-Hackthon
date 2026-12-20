import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
const cwd=fileURLToPath(new URL("..",import.meta.url));
const server=spawn(process.execPath,["tests/local-services.mjs"],{cwd,stdio:["ignore","pipe","inherit"]});
try{
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error("Test service start timeout")),60000);
    server.stdout.on("data",buf=>{process.stdout.write(buf);if(buf.includes("ready")){clearTimeout(timer);resolve();}});
    server.once("exit",code=>{clearTimeout(timer);reject(new Error("Test service exited: "+code));});
    server.once("error",err=>{clearTimeout(timer);reject(err);});
  });
  for(const script of ["tests/http-workflow.mjs","tests/dom-workflow.mjs"]){
    const child=spawn(process.execPath,[script],{cwd,stdio:"inherit"});
    const [code]=await once(child,"exit");
    if(code!==0)throw new Error(script+" failed: "+code);
  }
}finally{server.kill();}
