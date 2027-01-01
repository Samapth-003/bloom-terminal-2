export * from "../../shared/data-kit.js";
import * as ui from "./ui.js";
import { dataKit } from "../../shared/data-kit.js";
export const { startPage, remember } = dataKit(ui, {"title":"Supply chain","description":"Which companies supply which, who depends on a single supplier, and who is affected if one stops."});
