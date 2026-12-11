// Shapes shared by the server (loaders, actions) and the browser (components).

/** Shop details shown on the website and on receipts: Dashboard → Settings. */
export const SHOP_KEYS = [
  "shop_name",
  "legal_name",
  "tagline",
  "phone",
  "whatsapp",
  "email",
  "address_line",
  "city",
  "map_query",
  "kra_pin",
  "mpesa_note",
  "announcement",
  "preview_mode",
  "seo_description",
] as const;

/** Online ordering, receipts and tax. */
export const ORDERING_KEYS = [
  "timezone",
  "online_enabled",
  "orders_paused",
  "pause_message",
  "prep_minutes",
  "slot_minutes",
  "schedule_days",
  "last_order_minutes",
  "checkout_note",
  "vat_rate_bps",
  "receipt_header",
  "receipt_footer",
] as const;

/** What managers and cashiers may do, set by the owner under Team. */
export const PERMISSION_KEYS = ["perm_manager", "perm_cashier", "owner_name"] as const;

export const SETTING_KEYS = [...SHOP_KEYS, ...ORDERING_KEYS, ...PERMISSION_KEYS] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export type Settings = Record<SettingKey, string>;
/** Settings the website may see: everything but who can do what. */
export type PublicSettings = Omit<Settings, (typeof PERMISSION_KEYS)[number]>;

export function publicSettings(s: Settings): PublicSettings {
  const { perm_manager: _m, perm_cashier: _c, owner_name: _o, ...rest } = s;
  return rest;
}

export type OpeningHours = {
  day: number; // 0 = Sunday
  opens: string; // "HH:MM"
  closes: string; // "HH:MM"
  isClosed: boolean;
};

export type SpecialHours = {
  date: string; // YYYY-MM-DD in the shop's timezone
  isClosed: boolean;
  opens: string | null;
  closes: string | null;
  note: string;
};

export type Category = {
  id: number;
  slug: string;
  name: string;
  description: string;
  imageUrl: string | null;
  sortOrder: number;
  isVisible: boolean;
};

export type Product = {
  id: number;
  categoryId: number;
  sku: string;
  barcode: string;
  name: string;
  brand: string;
  spec: string;
  description: string;
  unitLabel: string;
  priceCents: number;
  wasPriceCents: number | null;
  costCents: number | null;
  stock: number | null; // null = not counted
  lowStockAt: number;
  binLocation: string;
  imageUrl: string | null;
  isFeatured: boolean;
  isOnline: boolean;
  isActive: boolean;
  maxPerOrder: number;
  sortOrder: number;
  updatedAt: string;
};

/** What the website shows about a product: no cost price, no shelf location. */
export type PublicProduct = Omit<Product, "costCents" | "binLocation" | "isActive" | "isOnline" | "updatedAt"> & {
  categorySlug: string;
  categoryName: string;
};

export type CategoryWithProducts = Category & { products: PublicProduct[] };

export type Channel = "online" | "pos";

export const ORDER_STATUSES = ["new", "picking", "ready", "completed", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type PaymentStatus = "unpaid" | "paid" | "partially_refunded" | "refunded";
export const PAYMENT_METHODS = ["cash", "mpesa", "card", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type OrderLine = {
  id: number;
  productId: number | null;
  sku: string;
  name: string;
  unitLabel: string;
  binLocation: string;
  unitPriceCents: number;
  costCents: number | null;
  quantity: number;
  lineTotalCents: number;
  refundedQty: number;
  picked: boolean;
};

export type Payment = {
  id: number;
  kind: "payment" | "refund";
  method: PaymentMethod;
  amountCents: number;
  tenderedCents: number | null;
  changeCents: number;
  reference: string;
  staffName: string;
  createdAt: string;
};

export type Order = {
  id: number;
  channel: Channel;
  code: string;
  token: string;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  notes: string;
  scheduledFor: string | null; // ISO
  promisedAt: string | null; // ISO
  subtotalCents: number;
  discountCents: number;
  discountReason: string;
  totalCents: number;
  vatCents: number;
  paidCents: number;
  refundedCents: number;
  paymentStatus: PaymentStatus;
  receiptNo: number | null;
  cashierName: string;
  isTest: boolean;
  cancelReason: string;
  createdAt: string; // ISO
  pickingAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  paidAt: string | null;
};

export type OrderWithLines = Order & { lines: OrderLine[] };
export type OrderDetail = OrderWithLines & { payments: Payment[] };

export type OrderEvent = { id: number; status: string; note: string; actor: string; createdAt: string };

/** What the browser keeps in its cart. Prices are always recomputed on the server. */
export type CartLineInput = { productId: number; quantity: number };
