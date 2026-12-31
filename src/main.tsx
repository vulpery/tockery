import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { Titlebar } from "./components/Titlebar";
import { desktop, ownTitlebar } from "./store";
import { MiniTracker } from "./views/MiniTracker";

const mini = desktop && getCurrentWindow().label === "mini";
const titlebar = ownTitlebar && !mini;
document.documentElement.classList.toggle("own-titlebar", titlebar);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {titlebar && <Titlebar />}
    {mini ? <MiniTracker /> : <App />}
  </React.StrictMode>,
);
