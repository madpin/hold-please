// Rain-themed landing page.

import { createRoot } from "react-dom/client";
import "./style.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing web app mount point");

createRoot(root).render(
  <main className="landing">
    <div className="rain" aria-hidden="true" />
    <div className="wordmark">
      <h1>hold-please</h1>
      <p>Procedural rain for quieter moments.</p>
    </div>
  </main>,
);
