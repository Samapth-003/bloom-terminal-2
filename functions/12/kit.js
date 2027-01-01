export * from "../../shared/analysis-kit.js";
import * as ui from "./ui.js";
import { analysisKit } from "../../shared/analysis-kit.js";
export const { app, store } = analysisKit(ui);
