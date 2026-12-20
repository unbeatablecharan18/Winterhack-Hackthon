import React from "react";
import ReactDOM from "react-dom/client";
import "@aws-amplify/ui-react/styles.css";
import { configError } from "./amplify-config";
import App from "./App";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{configError ? <main className="page-wrap"><section className="panel"><h1>Setup required</h1><p>{configError}</p><p>See the project README for AWS setup instructions.</p></section></main> : <App />}</React.StrictMode>,
);
