// The actor in an in-memory Kronik node: `npm test` builds it and runs these
// tests (with kronik on PATH, or KRONIK_BIN).
import assert from "node:assert/strict";
import { test } from "node:test";
import { TestHost } from "@kronik/sdk/testkit";

const tee = { sku: "tee", qty: 2, unit_price: 1900 };

test("the first order with the coupon gets 10% off, the next does not", async (t) => {
  const host = await TestHost.start();
  t.after(() => host.close());
  const first = await host.http("POST", "/orders/ada", { body: { items: [tee], coupon: "welcome10" } });
  assert.equal(first.status, 201);
  assert.deepEqual(first.json(), {
    id: 1,
    items: [tee],
    subtotal: 3800,
    discount: 380,
    shipping: 495,
    total: 3915,
  });
  const second = await host.http("POST", "/orders/ada", { body: { items: [tee], coupon: "WELCOME10" } });
  assert.equal(second.json().discount, 0);
  const history = await host.http("GET", "/orders/ada");
  assert.equal(history.json().spent, 3915 + 4295);
});

test("orders from 50.00 ship for free", async (t) => {
  const host = await TestHost.start();
  t.after(() => host.close());
  const res = await host.http("POST", "/orders/bo", {
    body: { items: [{ sku: "hoodie", qty: 1, unit_price: 5000 }] },
  });
  assert.equal(res.json().shipping, 0);
});

test("invalid orders get 400 and change nothing", async (t) => {
  const host = await TestHost.start();
  t.after(() => host.close());
  for (const body of [{}, { items: [] }, { items: [{ ...tee, qty: 0 }] }]) {
    const res = await host.http("POST", "/orders/cy", { body });
    assert.equal(res.status, 400);
  }
  assert.deepEqual((await host.http("GET", "/orders/cy")).json(), { orders: [], spent: 0 });
});
