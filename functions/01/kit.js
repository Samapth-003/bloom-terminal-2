export * from "../../shared/data-kit.js";
import * as ui from "./ui.js";
import { dataKit } from "../../shared/data-kit.js";
export const { startPage, remember } = dataKit(ui, {"title":"Market data","description":"Every NSE company, grouped by Bank Nifty, Nifty 50 and Sensex, with prices and charts from files you load."});
