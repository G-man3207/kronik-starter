// The shop's prices. Every amount is in cents.

export interface Line {
  sku: string;
  qty: number;
  unit_price: number;
}

export interface Quote {
  subtotal: number;
  discount: number;
  shipping: number;
  total: number;
}

/** Orders that come to this much after the discount ship for free. */
export const FREE_SHIPPING_FROM = 5000;
export const SHIPPING = 495;
/** 10% off a customer's first order. */
export const WELCOME_COUPON = "WELCOME10";

export function quote(lines: Line[], coupon: string | null, firstOrder: boolean): Quote {
  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.unit_price, 0);
  const welcome = firstOrder && coupon?.trim().toUpperCase() === WELCOME_COUPON;
  const discount = welcome ? Math.round(subtotal / 10) : 0;
  const shipping = subtotal - discount >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
  return { subtotal, discount, shipping, total: subtotal - discount + shipping };
}
