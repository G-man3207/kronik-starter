# Kronik for a port

The SDK reference is [Writing actors](https://github.com/G-man3207/Kronik/wiki/Writing-actors).
`kronik explain <topic>` explains a concept or an error code offline;
`kronik explain --list` lists them, and `kronik explain agent` is the guide for
agents that propose changes to a running Kronik.

## What an actor is

An actor type (a *kind*) is a WebAssembly component. Each actor is `kind/key`,
with its own key-value state and its own SQLite database. Every input (an HTTP
request, a message, a timer) is one *turn*: it runs on a fresh instance, one at
a time per actor, and its writes commit together or not at all. Kronik records
every turn with its effects, which is what it replays through a proposed change.

```ts
import { actor } from "@kronik/sdk";

export default actor({
  kind: "orders",
  schemaVersion: 1,
  routes: [
    { method: "POST", pattern: "/orders/{key}" },
    { method: "GET", pattern: "/orders/{key}" },
  ],
  capabilities: ["http:api.example.com"],
  http(req, ctx) {
    const orders = ctx.state.getJson<Order[]>("orders") ?? [];
    // ...
    return ctx.json(201, order);
  },
});
```

The handlers are `http(req, ctx)`, `message(msg, ctx)`, `timer(timer, ctx)` and
`migrate(from, ctx)`.

## From a server to an actor

| In the original | In the actor |
| --- | --- |
| `app.post("/orders/:customer", ...)` | a route `{ method: "POST", pattern: "/orders/{key}" }`; the key is `req.param("key")` |
| other path parameters | more `{name}`s in the pattern, read with `req.param("name")` |
| `req.body` | `req.json<T>()` (throws on invalid JSON), `req.text()` |
| `req.query.x` | `req.queryParam("x")` |
| `req.get("x-sig")` | `req.header("x-sig")` |
| `res.status(201).json(x)` | `return ctx.json(201, x)`; `ctx.text`, `ctx.status(204)`; other headers below |
| a row per customer in a shared table | that customer's actor: `ctx.state.getJson` / `setJson` for small documents, `ctx.sql.query` / `execute` for tables |
| a migration | `migrate(from, ctx)`: a new actor runs it from 0, and raising `schemaVersion` runs the new steps; the only place for SQL DDL |
| `fetch`, axios, an SDK over HTTP | `await fetch(url)` in an `async` handler, or `ctx.http.fetch`; the host needs `http:<host>` in `capabilities` and a grant |
| an API key in `process.env` | a secret on the server: a header `"Bearer {{secret:api-key}}"` (capability `secret:api-key`); the actor never holds the value |
| an HMAC signature check | `ctx.crypto.hmacSha256(ctx.secret("signing-key"), body)`, with the capability `secret:signing-key`: the host computes it, and the actor never holds the key |
| an incoming API key (`x-api-key`) | compare it with `ctx.secrets.reveal(ctx.secret("api-key"))`, in constant time; the capability is `secret-reveal:api-key` |
| a JWT check (express-jwt, jsonwebtoken, passport-jwt) | HS256: check it yourself with `ctx.crypto.hmacSha256` and the secret, with the same header parsing, `exp`, `nbf` and error bodies. RS256, ES256 and EdDSA can't be checked: `ctx.crypto` only signs, with a secret (HMAC-SHA256, Ed25519), and in `crypto.subtle` importing an RSA or EC key traps the turn and Ed25519 is unknown (v0.6.5) |
| data that other code writes, an import | a `message(msg, ctx)` handler (`msg.name`, `msg.json<T>()`); an operator sends it with `kronik send <kind>/<key> <name> --text '<json>' --content-type application/json --reason "..."` |
| `Date.now()`, `new Date()` | the same: they give the turn's recorded time, which does not move during a turn |
| `Math.random()`, `crypto.randomUUID()` | the same: they follow the turn's seed, so a replay draws the same values. Each draw is a host call, so draw few, and never in module scope, which fails the build |
| `setTimeout`, cron, a queue consumer | `ctx.timers.schedule(ms, { name, body })` and a `timer(timer, ctx)` handler |
| calling another service | another actor: `ctx.send` (one way) or `ctx.call` (waits for the reply) |
| a log line | `console.log` or `ctx.log.info`, written to the turn's log |
| `app.listen(3000)` | nothing: Kronik's gateway routes by the manifest |

## The gateway

Kronik's gateway matches each request against the manifests' routes before an
actor runs:

- A pattern is literal segments and `{name}`s, and may start at `/`. `{key}`
  picks the actor; a route without it goes to one actor, `<kind>/_`, which
  takes its requests one at a time and keeps everything in one SQLite
  database, 1 GiB unless the operator raises it (`kronik limits set <kind>
  --sql-size`).
- A literal segment wins over a `{name}`. Matching is exact and
  case-sensitive: `/orders/1/` and `/ORDERS/1` don't match `/orders/{key}`,
  though Express matches both.
- `{name}` values arrive percent-decoded.
- HEAD and OPTIONS are routes like any other: declare them if clients send
  them, as a CORS preflight does.
- A request that matches no route gets the gateway's 404, and a key that isn't
  valid its 400 (keys are 1 to 256 bytes, without `/`, whitespace or control
  characters). Both are Kronik's JSON errors, without the headers your actor
  would add, CORS included.

## Answers with headers

`ctx.json` sets `content-type: application/json` and nothing else. Add headers
to the answer it returns:

```ts
import type { Output } from "@kronik/sdk";

function withCors(out: Output): Output {
  if (out.tag === "http") {
    out.val.headers.push({ name: "access-control-allow-origin", value: "*" });
  }
  return out;
}
```

## Choosing the key

The key is what one actor is. A good key:

- comes in every request of the service, in the path;
- owns its data: no request needs to change two keys at once;
- stays small: a customer's orders, not every order in the shop;
- is a valid key for every value it can take.

If a request has to change two keys together (move money between accounts,
reserve stock for an order), it becomes a `ctx.call` from one actor to the
other, with a compensation if the caller then fails. That is work, and the
verdict says so.

## Fuel

A turn has fuel and memory limits, 50 million fuel by default. JavaScript runs
in an interpreter, so fuel goes fast:

- an empty turn costs about 2.3 million;
- JSON costs about 110 fuel a byte to parse, and about as much to write;
- every value that comes from SQLite into JavaScript costs about 30,000, and
  every byte of a text parameter about 2,600. A list read row by row stops
  fitting at a few hundred rows: let SQLite build its JSON
  (`json_group_array(json_object(...))`) and parse one string;
- a library's first use can cost tens of millions (a schema library's first
  parse, about 20 million), on every turn. Warm it in module scope, which runs
  once, at build time: parse each schema once there.

Measure the largest requests in a test:
`host.api("GET", "/v1/actors/<kind>/<key>/history")` lists the actor's turns
with their `fuel_used`. To try a higher limit, `host.api("POST", "/v1/limits",
{ kind, fuel: 400_000_000, reason: "..." })`; on a server it is
`kronik limits set <kind> --fuel 400M --reason "..."`.

## TypeScript

`kronik init` makes a strict `tsconfig.json`, and `kronik build` checks it:

- `verbatimModuleSyntax` rejects a type imported without `type` (TS1484). Set
  it to `false` rather than edit copied files.
- `erasableSyntaxOnly` rejects enums, namespaces, parameter properties and
  `import x = require(...)`. CommonJS (`require`, `module.exports`) becomes ES
  modules; list the lines.
- Code written without `strict` fails its checks (TS2345 and others). Don't
  turn `strict` or `strictNullChecks` off: the SDK in `vendor/` needs them. Fix
  the lines with the fewest casts, and list them.
- `atob` and `btoa` work, but the SDK doesn't declare them:
  `declare function atob(data: string): string;`.
- Two builds of the same code are not byte for byte the same, so every run of
  the workflow proposes a new version.

## What is not there

- No file system, no processes, no sockets: `fs`, `net`, `child_process`,
  database drivers and Redis clients don't work. Data that lives in a database
  moves into the actors' state; a database other systems also use stays where
  it is, and that is a reason the service doesn't fit yet.
- No Node built-ins in TypeScript. Plain logic and pure libraries in ES modules
  work; check each dependency with `kronik build`, which fails with
  `IMPORT_NOT_ALLOWED` on what an actor can't import.
- Module scope runs once, at build time, and every turn starts from what it
  left: a good place to warm libraries, but what a turn writes to a module
  variable is gone after it. State goes in `ctx.state` or `ctx.sql`.
- No `Intl`: time zones, `toLocaleString` and collation fail with
  `ReferenceError: Intl is not defined` when the turn runs, though the type
  check passes. Use a fixed offset and say where daylight saving time breaks
  it, or sort in SQLite.
- In `crypto.subtle`, SHA-256 digests and HMAC-SHA256 (import, sign, verify)
  work; importing an RSA or EC key traps the turn, and Ed25519 is unknown.
- Time does not move during a turn: a deadline computed in it never passes,
  and a loop that waits for one burns the turn's fuel. Wait with a timer.

## Tests

`npm test` runs the actor in Kronik's test host, an in-memory node where the
clock moves only when the test says so and outgoing HTTP is answered by stubs:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { TestHost } from "@kronik/sdk/testkit";

test("an order gets its total", async (t) => {
  const host = await TestHost.start();
  t.after(() => host.close());
  await host.grant("orders", "http:api.example.com");
  await host.stub({ url: "https://api.example.com/rates", status: 200, body: { sek: 1 } });
  const res = await host.http("POST", "/orders/c-1", { body: { items: [{ sku: "tee", qty: 2 }] } });
  assert.equal(res.status, 201);
  assert.equal(res.json<{ total: number }>().total, 3800);
});
```

`host.advance(ms)` moves the clock and fires the timers that came due,
`host.requests()` lists the outgoing requests, `host.send(actor, name, body)`
sends a message, `host.secret(name, value)` sets a secret, and
`host.stateJson(actor, key)` reads an actor's state. The test host sends no
`Host` header unless the test gives one.

## The template

[kronik-starter](https://github.com/G-man3207/kronik-starter) is a finished
port of a small order service: `src/actor.ts`, `src/pricing.ts` (the rules,
unchanged), the tests, the workflow and a traffic generator. Read it before you
write the first actor.
