// Writes migrations/0002_seed.sql: the sample catalogue, settings and hours.
//
//   npm run db:seed:generate
//
// Every product, price, stock count and contact detail here is a SAMPLE until
// Laxmi Hari confirms it (see README, "What to check with Laxmi Hari"). Prices
// are in whole shillings, including VAT, from Kenyan retail listings in late
// 2026. Cost prices are estimates (about 75% of the price) so the profit
// figures have something to show.

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const categories = [
  ["cables", "Cables & conduit", "Single-core, twin and earth, flex and armoured cable by the roll or cut to length, with conduit and glands to run it."],
  ["switches", "Switches & sockets", "13 A sockets, USB outlets, cooker units and switches, plug tops, boxes and extension leads."],
  ["protection", "Breakers & boards", "MCBs, RCCBs, consumer units, distribution boards, isolators and surge protection."],
  ["lighting", "Lighting", "LED bulbs, tubes and panels, vapour-proof battens, and floodlights for the compound."],
  ["fans", "Fans & water heaters", "Ceiling, wall and stand fans for the coast heat, extractor fans, instant showers and water heaters."],
  ["power", "Solar & backup power", "Changeovers, stabilisers, inverters, deep-cycle batteries, solar panels and charge controllers."],
  ["tools", "Tools & hardware", "Testers and hand tools, drills and fixings, tape, padlocks and building basics."],
];

// [category, sku, name, brand, spec, unit, price KSh, was KSh|null, stock|null, bin, featured]
const products = [
  ["cables", "CAB-SC15-100", "1.5 mm² single-core cable", "East African Cables", "Red, black or green and yellow", "100 m roll", 4950, null, 18, "A1-01", 1],
  ["cables", "CAB-SC25-100", "2.5 mm² single-core cable", "East African Cables", "Red, black or green and yellow", "100 m roll", 7650, null, 24, "A1-02", 1],
  ["cables", "CAB-SC40-100", "4.0 mm² single-core cable", "East African Cables", "Red or black", "100 m roll", 11900, null, 4, "A1-03", 0],
  ["cables", "CAB-TE25-90", "2.5 mm² twin and earth cable", "East African Cables", "Flat, PVC sheathed", "90 m roll", 15800, null, 7, "A1-04", 0],
  ["cables", "CAB-FX15-M", "1.5 mm² 3-core flexible cable", "Kenwest Cables", "For appliances and extension leads", "per metre", 140, null, 480, "A1-05", 0],
  ["cables", "CAB-SWA6-M", "6 mm² 4-core armoured cable", "East African Cables", "Three-phase sub-mains, cut to length", "per metre", 1180, null, 160, "A1-06", 0],
  ["cables", "CON-PVC20", "20 mm PVC conduit", "", "Heavy gauge, white", "2.9 m length", 110, null, 300, "A1-07", 0],
  ["cables", "CON-GLD20", "20 mm armoured cable gland", "", "Brass, with shroud", "each", 380, null, 45, "A1-08", 0],

  ["switches", "SKT-13-1G", "13 A switched socket, single", "Tronic", "White, BS 1363", "each", 220, null, 140, "A2-01", 0],
  ["switches", "SKT-13-2G", "13 A switched socket, double", "Tronic", "White, BS 1363", "each", 420, null, 96, "A2-02", 1],
  ["switches", "SKT-USB-2G", "Double socket with USB-A and USB-C", "Tronic", "3.1 A USB output", "each", 1150, null, 22, "A2-03", 0],
  ["switches", "SWI-1G1W", "1-gang 1-way light switch", "Tronic", "White, 10 A", "each", 150, null, 210, "A2-04", 0],
  ["switches", "SWI-2G2W", "2-gang 2-way light switch", "Tronic", "White, 10 A", "each", 260, null, 85, "A2-05", 0],
  ["switches", "CCU-45A", "45 A cooker control unit with socket", "MK Electric", "Double-pole, with neon", "each", 1850, null, 12, "A2-06", 0],
  ["switches", "DPS-20A", "20 A double-pole switch with neon", "MK Electric", "For water heaters and showers", "each", 980, null, 30, "A2-07", 0],
  ["switches", "PLG-13A", "13 A fused plug top", "", "13 A fuse fitted", "each", 120, null, 260, "A2-08", 0],
  ["switches", "EXT-4W-5M", "4-way extension lead, surge protected", "Tronic", "5 m cable, switched", "each", 1450, 1650, 3, "A2-09", 0],
  ["switches", "BOX-1G-25", "1-gang flush box", "", "25 mm deep, metal", "each", 45, null, null, "A2-10", 0],

  ["protection", "MCB-SP20", "20 A single-pole MCB", "Schneider Electric", "Easy9, C curve, 4.5 kA", "each", 520, null, 75, "A3-01", 1],
  ["protection", "MCB-DP32", "32 A double-pole MCB", "Chint", "NXB-63, C curve, 6 kA", "each", 950, null, 40, "A3-02", 0],
  ["protection", "RCD-2P63", "63 A 2-pole RCCB", "Schneider Electric", "30 mA trip", "each", 3400, null, 14, "A3-03", 0],
  ["protection", "CU-12W", "12-way consumer unit", "Legrand", "Single phase, 100 A main switch", "each", 6800, null, 6, "A3-04", 0],
  ["protection", "DB-8W-TPN", "8-way TPN distribution board", "Legrand", "Three phase, IP40", "each", 18900, null, 2, "A3-05", 0],
  ["protection", "SPD-2P-T2", "Type 2 surge protector", "Chint", "2-pole, 40 kA", "each", 2450, null, 16, "A3-06", 0],
  ["protection", "ISO-100-TP", "100 A triple-pole isolator", "Schneider Electric", "Enclosed, lockable", "each", 6900, null, 5, "A3-07", 0],

  ["lighting", "LED-B22-9", "9 W LED bulb, bayonet", "Philips", "B22, warm white", "each", 180, null, 320, "B1-01", 1],
  ["lighting", "LED-E27-12", "12 W LED bulb, screw", "Philips", "E27, cool daylight", "each", 240, null, 280, "B1-02", 0],
  ["lighting", "LED-T8-4FT", "4 ft LED tube with batten", "Philips", "18 W, daylight", "each", 1150, null, 48, "B1-03", 0],
  ["lighting", "LED-PNL-600", "600 × 600 LED panel", "Philips", "40 W, for suspended ceilings", "each", 3600, null, 20, "B1-04", 0],
  ["lighting", "BAT-IP65-5FT", "5 ft vapour-proof LED batten", "Tronic", "IP65, for wet and dusty areas", "each", 2650, null, 18, "B1-05", 0],
  ["lighting", "FLD-50", "50 W LED floodlight", "Tronic", "IP65, cool white", "each", 1650, 1950, 34, "B1-06", 1],
  ["lighting", "FLD-100-PIR", "100 W LED floodlight with sensor", "Tronic", "IP65, motion sensor", "each", 3900, null, 4, "B1-07", 0],
  ["lighting", "SOL-FLD-60", "60 W solar floodlight with remote", "", "Panel and 5 m cable included", "each", 2900, null, 25, "B1-08", 0],

  ["fans", "FAN-CL56", "56 in ceiling fan", "", "3 blades, with regulator", "each", 4500, null, 15, "B2-01", 1],
  ["fans", "FAN-WL16", "16 in wall fan", "", "3 speeds, oscillating", "each", 3200, null, 12, "B2-02", 0],
  ["fans", "FAN-ST16", "16 in stand fan", "", "Adjustable height, 3 speeds", "each", 3500, null, 9, "B2-03", 0],
  ["fans", "FAN-EXH-8", "8 in extractor fan", "", "For bathrooms and kitchens, with shutter", "each", 1850, null, 20, "B2-04", 0],
  ["fans", "EXF-12", "12 in industrial extractor fan", "", "Metal blades, wall mount", "each", 6400, null, 3, "B2-05", 0],
  ["fans", "SHW-INST", "Instant shower heater", "", "5.5 kW, four temperature settings", "each", 3800, null, 26, "B2-06", 1],
  ["fans", "WHT-50L", "50 L electric water heater", "", "2 kW, wall mounted", "each", 14500, null, 4, "B2-07", 0],
  ["fans", "FAN-REG", "Ceiling fan regulator", "", "5-step, fits a standard box", "each", 650, null, 40, "B2-08", 0],

  ["power", "ATS-63-4P", "63 A automatic changeover", "Chint", "4-pole, mains to generator", "each", 9800, null, 0, "B3-01", 0],
  ["power", "COS-63-2P", "63 A manual changeover switch", "Chint", "2-pole, mains, off, generator", "each", 3200, null, 11, "B3-02", 0],
  ["power", "AVR-5KVA", "5 kVA automatic voltage stabiliser", "", "140 to 260 V input", "each", 12500, null, 5, "B3-03", 0],
  ["power", "INV-1K", "1 kVA pure sine wave inverter", "", "12 V, with built-in charger", "each", 18500, null, 6, "B3-04", 1],
  ["power", "BAT-100AH", "100 Ah deep-cycle battery", "", "12 V, maintenance free", "each", 21000, null, 8, "B3-05", 0],
  ["power", "PV-200W", "200 W solar panel", "", "Monocrystalline, 12 V", "each", 11500, null, 10, "B3-06", 0],
  ["power", "CHC-30A", "30 A solar charge controller", "", "PWM, 12 or 24 V", "each", 2800, null, 14, "B3-07", 0],

  ["tools", "TST-DMM", "Digital multimeter", "", "AC and DC volts, continuity", "each", 2400, null, 12, "C1-01", 0],
  ["tools", "TST-PEN", "Non-contact voltage tester", "", "90 to 1000 V AC", "each", 650, null, 30, "C1-02", 0],
  ["tools", "TLS-DRL13", "13 mm impact drill", "", "650 W, with side handle", "each", 6500, null, 7, "C1-03", 0],
  ["tools", "TLS-PLR3", "Insulated pliers set", "", "3 pieces, 1000 V rated", "set", 2200, null, 10, "C1-04", 0],
  ["tools", "TAP-PVC10", "PVC insulation tape", "", "19 mm, assorted colours", "pack of 10", 450, null, 60, "C1-05", 0],
  ["tools", "FIX-PLUG100", "Wall plugs with screws", "", "6 mm", "box of 100", 380, null, null, "C1-06", 0],
  ["tools", "CEM-325-50", "Cement, 32.5R", "Bamburi Cement", "General purpose", "50 kg bag", 790, null, 120, "Yard", 0],
  ["tools", "MAB-G30-3M", "Iron sheet, gauge 30", "Mabati Rolling Mills", "Corrugated, 3 m", "sheet", 1650, null, 70, "Yard", 0],
  ["tools", "PAD-50", "50 mm brass padlock", "", "3 keys", "each", 850, null, 0, "C1-07", 0],
];

const settings = {
  shop_name: "Laxmi Hari",
  legal_name: "Laxmi Hari Limited",
  tagline: "Electrical and hardware supplies in Mombasa",
  phone: "+254 700 000 000",
  whatsapp: "+254 700 000 000",
  email: "",
  address_line: "",
  city: "Mombasa",
  map_query: "Laxmi Hari Limited, Mombasa",
  kra_pin: "",
  mpesa_note: "",
  announcement: "",
  preview_mode: "1",
  seo_description:
    "Order electrical and hardware supplies from Laxmi Hari Limited in Mombasa: cable, sockets, breakers, lighting, fans, solar and tools. Collect at the counter and pay by M-Pesa, cash or card.",
  timezone: "Africa/Nairobi",
  online_enabled: "1",
  orders_paused: "0",
  pause_message: "We aren't taking online orders right now. Call or WhatsApp us, or visit the shop.",
  prep_minutes: "30",
  slot_minutes: "30",
  schedule_days: "3",
  last_order_minutes: "30",
  checkout_note: "If something runs out before we pick your order, we'll call you before you travel.",
  vat_rate_bps: "1600",
  receipt_header: "Electrical and hardware supplies",
  receipt_footer: "Unused goods in their packaging can be returned within 14 days with this receipt. Thank you for shopping with us.",
  perm_manager: "sales,products,stock,refunds,discounts,cashiers",
  perm_cashier: "",
  owner_name: "Owner",
};

// day: 0 = Sunday. Sample hours until Laxmi Hari confirms theirs.
const hours = [
  [0, "08:00", "13:00", 1],
  [1, "07:30", "18:00", 0],
  [2, "07:30", "18:00", 0],
  [3, "07:30", "18:00", 0],
  [4, "07:30", "18:00", 0],
  [5, "07:30", "18:00", 0],
  [6, "07:30", "16:00", 0],
];

const holidays = [
  ["2026-12-12", "Jamhuri Day"],
  ["2026-12-25", "Christmas Day"],
  ["2026-12-26", "Boxing Day"],
  ["2027-01-01", "New Year's Day"],
];

/* ───────────── SQL ───────────── */

const q = (v) => (v == null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const lines = [
  "-- Sample content for Laxmi Hari: generated by scripts/seed.mjs. Edit that file and run",
  "-- `npm run db:seed:generate` rather than editing this one. Every price, stock count and",
  "-- contact detail is a sample until Laxmi Hari confirms it.",
  "",
];

for (const [key, value] of Object.entries(settings)) lines.push(`INSERT INTO settings (key, value) VALUES (${q(key)}, ${q(value)});`);
lines.push("");
for (const [day, opens, closes, closed] of hours) {
  lines.push(`INSERT INTO opening_hours (day, opens, closes, is_closed) VALUES (${day}, ${q(opens)}, ${q(closes)}, ${closed});`);
}
for (const [date, note] of holidays) lines.push(`INSERT INTO special_hours (date, is_closed, note) VALUES (${q(date)}, 1, ${q(note)});`);
lines.push("");
categories.forEach(([slug, name, description], i) => {
  lines.push(
    `INSERT INTO categories (slug, name, description, image_url, sort_order) VALUES (${q(slug)}, ${q(name)}, ${q(description)}, ${q(`/images/aisles/${slug}.webp`)}, ${(i + 1) * 10});`,
  );
});
lines.push("");

const skus = new Set();
products.forEach(([cat, sku, name, brand, spec, unit, price, was, stock, bin, featured], i) => {
  if (skus.has(sku)) throw new Error(`Duplicate SKU ${sku}`);
  skus.add(sku);
  const cost = Math.round(price * 0.75) * 100;
  lines.push(
    `INSERT INTO products (category_id, sku, name, brand, spec, unit_label, price_cents, was_price_cents, cost_cents, stock, low_stock_at, bin_location, is_featured, sort_order) VALUES ` +
      `((SELECT id FROM categories WHERE slug = ${q(cat)}), ${q(sku)}, ${q(name)}, ${q(brand)}, ${q(spec)}, ${q(unit)}, ${price * 100}, ${was == null ? "NULL" : was * 100}, ${cost}, ${stock == null ? "NULL" : stock}, ${unit === "per metre" ? 50 : 5}, ${q(bin)}, ${featured}, ${(i + 1) * 10});`,
  );
});
lines.push("");
lines.push("-- Opening stock, so every counted product's history starts somewhere.");
lines.push(
  "INSERT INTO stock_movements (product_id, change, stock_after, reason, note, actor) SELECT id, stock, stock, 'opening', 'Sample opening stock', 'setup' FROM products WHERE stock IS NOT NULL;",
);

// The demo sales script reuses the catalogue; only write the file when run directly.
export { categories, holidays, products };
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = fileURLToPath(new URL("../migrations/0002_seed.sql", import.meta.url));
  writeFileSync(out, lines.join("\n") + "\n");
  console.log(`Wrote ${out}: ${categories.length} categories, ${products.length} products.`);
}
