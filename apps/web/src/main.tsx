// Path-based player and visuals demo entry.

import "./state/validation";
import { createRoot } from "react-dom/client";
import "./style.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing web app mount point");

const app = createRoot(root);
if (location.pathname === "/visuals") {
  void import("./demo/Demo").then(({ Demo }) => app.render(<Demo />));
} else if (location.pathname === "/visuals/fire") {
  void import("./demo/FireDemo").then(async ({ FireDemo, fireDemoEnabled }) => {
    if (await fireDemoEnabled()) app.render(<FireDemo />);
    else {
      const { App } = await import("./App");
      app.render(<App />);
    }
  });
} else if (location.pathname === "/llm/callback") {
  const query = new URLSearchParams(location.search);
  history.replaceState(null, "", "/llm/callback");
  void import("./ui/LlmCallback").then(({ LlmCallback }) =>
    app.render(<LlmCallback query={query} />),
  );
} else void import("./App").then(({ App }) => app.render(<App />));
