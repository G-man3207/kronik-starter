// One actor per customer: `orders/<customer>` keeps that customer's orders in
// its state. Every request is one turn, written to Kronik's log with what it
// changed, and a proposed change is replayed against those turns.
//
// POST /orders/<customer> {"items": [{"sku": "tee", "qty": 2, "unit_price": 1900}], "coupon": "WELCOME10"}
//   201 {"id": 1, "items": [...], "subtotal": 3800, "discount": 380, "shipping": 495, "total": 3915}
// GET /orders/<customer>
//   200 {"orders": [...], "spent": 3915}
// Invalid input gets 400 and {"error": "..."}.

import { actor, type Request } from "@kronik/sdk";
import { quote, type Line, type Quote } from "./pricing.ts";

interface Order extends Quote {
  id: number;
  items: Line[];
}

/** Invalid input: answered with 400 and the message. */
class BadRequest extends Error {}

function order(req: Request): { items: Line[]; coupon: string | null } {
  let body: unknown;
  try {
    body = req.json();
  } catch {
    throw new BadRequest("the body must be JSON");
  }
  const { items, coupon } = (body ?? {}) as { items?: unknown; coupon?: unknown };
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    throw new BadRequest("items must be a list of 1 to 50 lines");
  }
  const lines = items.map((item: Partial<Line>): Line => {
    const { sku, qty, unit_price } = item ?? {};
    if (typeof sku !== "string" || sku === "") throw new BadRequest("every line needs a sku");
    if (!Number.isInteger(qty) || qty! < 1 || qty! > 99) {
      throw new BadRequest(`qty of ${sku} must be a whole number from 1 to 99`);
    }
    if (!Number.isInteger(unit_price) || unit_price! < 0) {
      throw new BadRequest(`unit_price of ${sku} must be a whole number of cents`);
    }
    return { sku, qty: qty!, unit_price: unit_price! };
  });
  if (coupon !== undefined && coupon !== null && typeof coupon !== "string") {
    throw new BadRequest("coupon must be a string");
  }
  return { items: lines, coupon: coupon ?? null };
}

export default actor({
  kind: "orders",
  schemaVersion: 1,
  // {key} picks the actor: here, the customer.
  routes: [
    { method: "POST", pattern: "/orders/{key}" },
    { method: "GET", pattern: "/orders/{key}" },
  ],
  http(req, ctx) {
    const orders = ctx.state.getJson<Order[]>("orders") ?? [];
    if (req.method === "GET") {
      const spent = orders.reduce((sum, o) => sum + o.total, 0);
      return ctx.json(200, { orders, spent });
    }
    try {
      const { items, coupon } = order(req);
      const placed: Order = {
        id: orders.length + 1,
        items,
        ...quote(items, coupon, orders.length === 0),
      };
      ctx.state.setJson("orders", [...orders, placed]);
      return ctx.json(201, placed);
    } catch (e) {
      if (e instanceof BadRequest) return ctx.json(400, { error: e.message });
      throw e;
    }
  },
});
