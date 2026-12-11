// Who can do what. Shared by the server (to enforce) and the pages (to show
// only what a person can use).
//
// Three roles. The owner can do everything. Managers and cashiers have a base
// set of permissions, plus extras the owner switches on or off under
// Dashboard → Team (stored in the settings perm_manager and perm_cashier).

export type Role = "owner" | "manager" | "cashier";
export const ROLES: Role[] = ["owner", "manager", "cashier"];

export type Permission =
  | "pos" // ring up sales and take payment for online orders
  | "orders" // online orders: pick, mark ready, cancel
  | "dashboard" // the dashboard home with today's figures
  | "sales" // sales figures, receipts history and reports
  | "products" // add products and change prices
  | "stock" // receive, count and write off stock
  | "refunds" // refund a sale
  | "discounts" // give a discount at the till
  | "cashiers" // add and remove cashiers
  | "team" // add and remove anyone, and set what managers can do
  | "settings" // shop details, hours, online ordering, receipts
  | "costs"; // cost prices and profit

export const ALL_PERMISSIONS: Permission[] = [
  "pos",
  "orders",
  "dashboard",
  "sales",
  "products",
  "stock",
  "refunds",
  "discounts",
  "cashiers",
  "team",
  "settings",
  "costs",
];

/** Always on for the role. */
export const BASE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: ALL_PERMISSIONS,
  manager: ["pos", "orders", "dashboard"],
  cashier: ["pos", "orders"],
};

/** What the owner can switch on or off, per role, in the order shown. */
export const OPTIONAL_PERMISSIONS: Record<Exclude<Role, "owner">, Permission[]> = {
  manager: ["sales", "products", "stock", "refunds", "discounts", "cashiers", "settings", "costs"],
  cashier: ["discounts", "refunds", "stock"],
};

/** Used until the owner changes them. */
export const DEFAULT_OPTIONAL: Record<Exclude<Role, "owner">, Permission[]> = {
  manager: ["sales", "products", "stock", "refunds", "discounts", "cashiers"],
  cashier: [],
};

export const PERMISSION_INFO: Record<Permission, string> = {
  pos: "Use the till",
  orders: "Pick and hand over online orders",
  dashboard: "See the dashboard",
  sales: "See sales figures, receipts and reports",
  products: "Add products and change prices",
  stock: "Receive, count and write off stock",
  refunds: "Give refunds",
  discounts: "Give discounts at the till",
  cashiers: "Add and remove cashiers",
  team: "Add and remove anyone on the team",
  settings: "Change shop details, hours and online ordering",
  costs: "See cost prices and profit",
};

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  owner: { label: "Owner", description: "Everything, including the team and what managers can do." },
  manager: { label: "Manager", description: "Runs the shop day to day. You choose what else they can do." },
  cashier: { label: "Cashier", description: "The till and online orders." },
};

/** Reads a stored permission list ("sales,stock"), keeping only what the role may have. */
export function parseOptional(role: Exclude<Role, "owner">, stored: string | null | undefined): Permission[] {
  if (stored == null || stored === "") return stored === "" ? [] : DEFAULT_OPTIONAL[role];
  const allowed = new Set(OPTIONAL_PERMISSIONS[role]);
  return stored
    .split(",")
    .map((p) => p.trim())
    .filter((p): p is Permission => allowed.has(p as Permission));
}

export function permissionsFor(role: Role, optional: { manager: Permission[]; cashier: Permission[] }): Permission[] {
  if (role === "owner") return ALL_PERMISSIONS;
  return [...new Set([...BASE_PERMISSIONS[role], ...optional[role]])];
}

export type StaffUser = {
  /** null for the owner's own code (OWNER_PIN), which has no row in the staff table. */
  id: number | null;
  name: string;
  role: Role;
  permissions: Permission[];
};

export function can(user: Pick<StaffUser, "permissions"> | null | undefined, permission: Permission) {
  return Boolean(user && user.permissions.includes(permission));
}

/** Where someone lands after signing in, when they didn't ask for a page. */
export function homeFor(user: Pick<StaffUser, "permissions">) {
  return can(user, "dashboard") ? "/dashboard" : "/pos";
}

/** "Amina (Cashier)": how a person is named in logs and histories. Just "Owner" for the owner code's default name. */
export function actorLabel(user: Pick<StaffUser, "name" | "role">) {
  const role = ROLE_INFO[user.role].label;
  return user.name === role ? role : `${user.name} (${role})`;
}

/** The note shown after being sent away from a page (a redirect with ?denied=permission). */
export function deniedMessage(param: string | null) {
  return param && param in PERMISSION_INFO ? `You don't have access to that. Ask the owner if you need to: “${PERMISSION_INFO[param as Permission]}”.` : null;
}
