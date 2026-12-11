// The basket, kept in the browser (localStorage) so it survives reloads. It
// stores product ids and quantities, plus the name and price at the time for
// display; the checkout always asks the server for today's prices and stock.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type CartLine = {
  productId: number;
  quantity: number;
  name: string;
  sku: string;
  unitLabel: string;
  priceCents: number;
  /** Most that can be ordered at the time it was added. 0 = unknown. */
  maxQuantity: number;
};

type CartState = { lines: CartLine[]; when: string }; // when: "asap" or an ISO time

const EMPTY: CartState = { lines: [], when: "asap" };
const STORAGE_KEY = "lhl-cart-v1";

type CartContextValue = CartState & {
  ready: boolean;
  count: number;
  subtotalCents: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  add: (line: Omit<CartLine, "quantity">, quantity?: number) => void;
  setQuantity: (productId: number, quantity: number) => void;
  quantityOf: (productId: number) => number;
  remove: (productId: number) => void;
  clear: () => void;
  setWhen: (when: string) => void;
  /** Updates names and prices from the server after a check. */
  refresh: (updates: { productId: number; name: string; priceCents: number; maxQuantity: number }[]) => void;
};

const CartContext = createContext<CartContextValue | null>(null);

function clamp(quantity: number, max: number) {
  const q = Math.max(0, Math.floor(quantity));
  return max > 0 ? Math.min(q, max) : Math.min(q, 999);
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CartState>(EMPTY);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CartState>;
        setState({ ...EMPTY, ...parsed, lines: Array.isArray(parsed.lines) ? parsed.lines.filter((l) => l && Number(l.productId) > 0) : [] });
      }
    } catch {
      /* start empty */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (ready) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state, ready]);

  // Keep tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      try {
        setState(e.newValue ? { ...EMPTY, ...JSON.parse(e.newValue) } : EMPTY);
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const add = useCallback((line: Omit<CartLine, "quantity">, quantity = 1) => {
    setState((s) => {
      const existing = s.lines.find((l) => l.productId === line.productId);
      const lines = existing
        ? s.lines.map((l) => (l.productId === line.productId ? { ...l, ...line, quantity: clamp(l.quantity + quantity, line.maxQuantity) } : l))
        : [...s.lines, { ...line, quantity: clamp(quantity, line.maxQuantity) }];
      return { ...s, lines: lines.filter((l) => l.quantity > 0) };
    });
  }, []);

  const setQuantity = useCallback((productId: number, quantity: number) => {
    setState((s) => ({
      ...s,
      lines: s.lines.map((l) => (l.productId === productId ? { ...l, quantity: clamp(quantity, l.maxQuantity) } : l)).filter((l) => l.quantity > 0),
    }));
  }, []);

  const value = useMemo<CartContextValue>(
    () => ({
      ...state,
      ready,
      open,
      setOpen,
      count: state.lines.reduce((n, l) => n + l.quantity, 0),
      subtotalCents: state.lines.reduce((n, l) => n + l.priceCents * l.quantity, 0),
      add,
      setQuantity,
      quantityOf: (productId) => state.lines.find((l) => l.productId === productId)?.quantity ?? 0,
      remove: (productId) => setState((s) => ({ ...s, lines: s.lines.filter((l) => l.productId !== productId) })),
      clear: () => setState(EMPTY),
      setWhen: (when) => setState((s) => ({ ...s, when })),
      refresh: (updates) =>
        setState((s) => ({
          ...s,
          lines: s.lines.map((l) => {
            const u = updates.find((x) => x.productId === l.productId);
            return u ? { ...l, name: u.name, priceCents: u.priceCents, maxQuantity: u.maxQuantity } : l;
          }),
        })),
    }),
    [state, ready, open, add, setQuantity],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
