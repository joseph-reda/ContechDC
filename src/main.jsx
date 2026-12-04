import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import InstanceConfigProvider from "./components/InstanceConfigProvider";
import "./main.css";
import { installSessionGuards } from "./utils/session";
import { BASE } from "./utils/basePath";

installSessionGuards();

const container = document.getElementById("root");
const root = createRoot(container);

root.render(
  <React.StrictMode>
    <BrowserRouter basename={BASE || undefined}>
      <InstanceConfigProvider>
        <App />
      </InstanceConfigProvider>
    </BrowserRouter>
  </React.StrictMode>
);
