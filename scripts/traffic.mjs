// Sends orders to the orders actor the way a shop's customers would, so that
// Kronik has real traffic to replay a change against. Run it after the first
// deploy, and again whenever you like:
//
//   node scripts/traffic.mjs https://kronik.example.com [count]
//
// Every run sends the same orders: a seeded generator picks them.

const [address, count = "300"] = process.argv.slice(2);
if (!/^https?:\/\/[^/]/.test(address ?? "") || !(Number(count) > 0)) {
  console.error("usage: node scripts/traffic.mjs <your Kronik server, such as https://kronik.example.com> [count]");
  process.exit(2);
}

const catalog = [
  ["tee", 1900],
  ["hoodie", 4900],
  ["cap", 1500],
  ["mug", 1200],
  ["socks", 900],
  ["poster", 2500],
];
const coupons = [null, null, null, null, "WELCOME10", "welcome10", " Welcome10 ", "SPRING25"];

let seed = 20261204;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = (list) => list[Math.floor(random() * list.length)];

function order() {
  const items = Array.from({ length: 1 + Math.floor(random() * 3) }, () => {
    const [sku, unit_price] = pick(catalog);
    // Now and then a business buys in bulk.
    const qty = random() < 0.05 ? 12 + Math.floor(random() * 12) : 1 + Math.floor(random() * 3);
    return { sku, qty, unit_price };
  });
  // And now and then a client sends something broken.
  if (random() < 0.03) items[0].qty = 0;
  const coupon = pick(coupons);
  return coupon === null ? { items } : { items, coupon };
}

const answers = new Map();
for (let i = 1; i <= Number(count); i++) {
  const url = new URL(`/orders/customer-${1 + Math.floor(random() * 60)}`, address);
  const request =
    random() < 0.15
      ? { method: "GET" }
      : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(order()) };
  let res;
  try {
    res = await fetch(url, request);
    await res.arrayBuffer();
  } catch (error) {
    console.error(`Could not reach ${url.origin}: ${error.cause?.message ?? error.message}`);
    process.exit(1);
  }
  const answer = `${request.method} ${res.status}`;
  answers.set(answer, (answers.get(answer) ?? 0) + 1);
  if (i % 100 === 0) console.log(`${i} requests sent`);
}

console.log(`\nSent ${count} requests to ${new URL(address).origin}:`);
for (const [answer, n] of [...answers].sort()) console.log(`  ${answer}  ${n}`);
if ([...answers.keys()].every((a) => a.endsWith(" 404"))) {
  console.log("\nEvery answer was 404: is the orders actor deployed yet?");
}
