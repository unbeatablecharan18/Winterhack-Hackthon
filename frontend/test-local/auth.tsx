// Test-only fake auth, used solely by the dedicated loopback Vite config.
import type { ReactNode } from "react";
const userId=()=>sessionStorage.getItem("test-user");
export const Amplify={configure:()=>{}};
export function Authenticator({children}:{children:(p:{user?:{username:string}})=>ReactNode}){
  const id=userId();
  return id?<>{children({user:{username:id}})}</>:<div>Local test signed out</div>;
}
export async function getCurrentUser(){const id=userId();if(!id)throw new Error("signed out");return {userId:id,username:id};}
export async function fetchAuthSession(){return {tokens:userId()?{accessToken:"test-"+userId()}:undefined};}
export async function signOut(){sessionStorage.removeItem("test-user");location.reload();}
