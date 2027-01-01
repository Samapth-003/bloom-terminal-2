/* Read 1 January 2027.
   Contracts: unit = physical amount in one lot, per = the amount the price is quoted for, in the same measure.
   https://algotest.in and https://www.icicidirect.com contract lists. Exchanges revise these by circular. */
export const CONTRACTS = {
  GOLD: { name: "Gold", group: "Bullion", measure: "g", lot: 1000, per: 10, tick: 1 }, GOLDM: { name: "Gold Mini", group: "Bullion", measure: "g", lot: 100, per: 10, tick: 1 }, GOLDTEN: { name: "Gold Ten", group: "Bullion", measure: "g", lot: 10, per: 10, tick: 1 }, GOLDGUINEA: { name: "Gold Guinea", group: "Bullion", measure: "g", lot: 8, per: 8, tick: 1 }, GOLDPETAL: { name: "Gold Petal", group: "Bullion", measure: "g", lot: 1, per: 1, tick: 1 },
  SILVER: { name: "Silver", group: "Bullion", measure: "kg", lot: 30, per: 1, tick: 1 }, SILVERM: { name: "Silver Mini", group: "Bullion", measure: "kg", lot: 5, per: 1, tick: 1 }, SILVERMIC: { name: "Silver Micro", group: "Bullion", measure: "kg", lot: 1, per: 1, tick: 1 },
  CRUDEOIL: { name: "Crude Oil", group: "Energy", measure: "barrel", lot: 100, per: 1, tick: 1 }, CRUDEOILM: { name: "Crude Oil Mini", group: "Energy", measure: "barrel", lot: 10, per: 1, tick: 1 }, NATURALGAS: { name: "Natural Gas", group: "Energy", measure: "mmBtu", lot: 1250, per: 1, tick: 0.1 }, NATGASMINI: { name: "Natural Gas Mini", group: "Energy", measure: "mmBtu", lot: 250, per: 1, tick: 0.1 },
  COPPER: { name: "Copper", group: "Base metals", measure: "kg", lot: 2500, per: 1, tick: 0.05 }, ZINC: { name: "Zinc", group: "Base metals", measure: "kg", lot: 5000, per: 1, tick: 0.05 }, ZINCMINI: { name: "Zinc Mini", group: "Base metals", measure: "kg", lot: 1000, per: 1, tick: 0.05 }, ALUMINIUM: { name: "Aluminium", group: "Base metals", measure: "kg", lot: 5000, per: 1, tick: 0.05 }, ALUMINI: { name: "Aluminium Mini", group: "Base metals", measure: "kg", lot: 1000, per: 1, tick: 0.05 }, LEAD: { name: "Lead", group: "Base metals", measure: "kg", lot: 5000, per: 1, tick: 0.05 }, LEADMINI: { name: "Lead Mini", group: "Base metals", measure: "kg", lot: 1000, per: 1, tick: 0.05 },
};
/* Percent. Commodity transaction tax on the sell side (most farm goods are exempt), MCX fee, stamp duty on the buy side, SEBI fee, GST.
   MCX fee: https://support.zerodha.com, "What are the MCX transaction charges" */
export const COSTS = { ctt: 0.01, exchange: 0.0021, stamp: 0.002, sebi: 0.0001, gst: 18 };
/* Import duty on gold and silver: 10% basic and 5% agriculture cess since 13 May 2026, Customs notifications 15 and 16 of 2026. */
export const DUTY = [{ from: "2026-05-13", pct: 15 }];
/* GST on jewellery: 3% on the whole bill, making charges included. */
export const JEWELLERY_GST = 3;
/* Hallmarking fee for each piece, before GST, notified 14 September 2026:
   https://www.scconline.com/blog/post/2026/09/18/bis-revises-hallmarking-fees-for-gold-and-silver-articles/ */
export const HALLMARK = { gold: 75, silver: 35, gst: 18 };
export const PURITY = { gold: [[999, "24 carat (999)"], [958, "23 carat (958)"], [916, "22 carat (916)"], [833, "20 carat (833)"], [750, "18 carat (750)"], [585, "14 carat (585)"], [375, "9 carat (375)"]], silver: [[999, "999"], [970, "970"], [925, "Sterling (925)"], [900, "900"], [835, "835"], [800, "800"]] };
/* Trading hours from 2 November 2026: https://zerodha.com/marketintel/bulletin/459705 . The evening close moves to 11:30 pm while the US is on summer time. */
export const HOURS = [["Bullion, energy and base metals", "9:00 am to 11:55 pm", "9:00 am to 11:30 pm in US summer time"], ["Cotton, cotton oil and kapas", "9:00 am to 9:00 pm", ""], ["Other farm goods", "9:00 am to 5:00 pm", ""]];
/* Minimum support prices, rupees a quintal: https://farmer.in/msp */
export const MSP = [
  { season: "Kharif 2026-27", crops: { "Paddy, common": 2441, "Paddy, grade A": 2461, "Jowar, hybrid": 4023, "Jowar, maldandi": 4073, Bajra: 2900, Ragi: 5205, Maize: 2410, "Tur (arhar)": 8450, Moong: 8780, Urad: 8200, Groundnut: 7517, "Sunflower seed": 8343, "Soybean, yellow": 5708, Sesamum: 10346, Nigerseed: 10052, "Cotton, medium staple": 8267, "Cotton, long staple": 8667 } },
  { season: "Rabi 2027-28", crops: { Wheat: 2610, Barley: 2286, "Gram (chana)": 5958, "Lentil (masur)": 7390, "Rapeseed and mustard": 6613, Safflower: 7215 } },
  { season: "2026-27", crops: { "Raw jute, TD-3": 5925, "Copra, milling": 12027 } },
];
