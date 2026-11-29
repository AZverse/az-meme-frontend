import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import H5App from "./H5App";
import "./h5.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <H5App />
  </StrictMode>,
);
