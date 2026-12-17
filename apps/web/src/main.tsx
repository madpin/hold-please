// Path-based player and visuals demo entry.

import "./state/validation";
import { createRoot } from "react-dom/client";
import "./style.css";
import { App } from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("Missing web app mount point");

const app = createRoot(root);
if (location.pathname === "/visuals") {
  void import("./demo/Demo").then(({ Demo }) => app.render(<Demo />));
} else app.render(<App />);
