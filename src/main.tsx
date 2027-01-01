import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
// Schriften liegen in der App, damit beim Laden nichts an Google geht
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./styles.css";
import { registerServiceWorker } from "./pwa";
import { watchTheme } from "./theme";

watchTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerServiceWorker();
