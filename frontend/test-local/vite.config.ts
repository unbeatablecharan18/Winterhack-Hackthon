import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
const auth=fileURLToPath(new URL("./auth.tsx",import.meta.url));
export default defineConfig(({command})=>{
  if(command!=="serve")throw new Error("Test authentication cannot be used for a production build.");
  return {plugins:[react()],server:{host:"127.0.0.1",port:5173,strictPort:true},
    define:{"import.meta.env.VITE_API_URL":JSON.stringify("http://127.0.0.1:8793"),
      "import.meta.env.VITE_USER_POOL_ID":JSON.stringify("local_test"),"import.meta.env.VITE_USER_POOL_CLIENT_ID":JSON.stringify("localtest")},
    resolve:{alias:[{find:/^aws-amplify$/,replacement:auth},{find:/^aws-amplify\/auth$/,replacement:auth},{find:/^@aws-amplify\/ui-react$/,replacement:auth}]}
  };
});
