import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/partner_theme.css";
import { PartnerApp } from "./app";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root container #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <PartnerApp />
  </StrictMode>,
);
