import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/partner_theme.css";
import { PartnerApp } from "./app";
import { register_service_worker } from "./pwa";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root container #root not found");
}

register_service_worker((reg) => {
  window.dispatchEvent(new CustomEvent("partner-sw-update", { detail: reg }));
});

createRoot(rootEl).render(
  <StrictMode>
    <PartnerApp />
  </StrictMode>,
);
