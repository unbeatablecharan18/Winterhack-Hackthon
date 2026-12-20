// Test entry, never referenced by the app's production build.
import { createRoot } from "react-dom/client";
import { act } from "react";
import App from "../src/App";
export { act };
export function mount() {
  const root=createRoot(document.getElementById("root")!);
  root.render(<App/>);
  return ()=>root.unmount();
}
