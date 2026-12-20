import React from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./person-avatar.css";
import { App } from "./App";
import "./mare-foundation.css";
import "./account/theme.css";
import { prepareInitialChat } from "./features/collaboration/WorkspaceIntent";

prepareInitialChat(location.pathname);
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
