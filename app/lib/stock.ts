// Stock wording shared by the server and the pages (the browser can't import
// stock.server.ts).

/** Why stock changed, as shown in the history. */
export const REASON_LABEL: Record<string, string> = {
  opening: "Opening stock",
  received: "Received",
  count: "Counted",
  damaged: "Written off",
  sale: "Sold at the till",
  online_order: "Online order",
  order_cancelled: "Online order cancelled",
  refund: "Returned",
};
