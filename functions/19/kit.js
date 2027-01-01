export * from "../../shared/data-kit.js";
import * as ui from "./ui.js";
import { dataKit } from "../../shared/data-kit.js";
export const { startPage, remember } = dataKit(ui, {"title":"Team rooms","description":"One discussion room for each company, with replies and search. Saved messages cannot be changed."});
