import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { desktop } from "./store";
import { MiniTracker } from "./views/MiniTracker";

const mini = desktop && getCurrentWindow().label === "mini";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {mini ? <MiniTracker /> : <App />}
  </React.StrictMode>,
);
