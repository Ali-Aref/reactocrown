import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "./styles/index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/App";
import { applyAppearanceFromCache } from "@/lib/appearance";
import { applyThemeFromCache } from "@/lib/theme";

applyThemeFromCache();
applyAppearanceFromCache();

const container = document.getElementById("root");
if (!container) {
  throw new Error("ReactoCrown root container was not found.");
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
