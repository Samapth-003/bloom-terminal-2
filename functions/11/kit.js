export * from "../../shared/data-kit.js";
import * as ui from "./ui.js";
import { dataKit } from "../../shared/data-kit.js";
export const { startPage, remember } = dataKit(ui, {"title":"Research notes","description":"A searchable library of research notes you wrote or may keep, by company, author and topic."});
