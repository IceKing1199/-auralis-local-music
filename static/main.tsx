import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AuralisApp from "../app/components/AuralisApp";
import "../app/globals.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuralisApp />
  </StrictMode>,
);
