# Kronik starter

A small service on [Kronik](https://kronik.se), set up so that every pull
request shows what it would have done to real traffic before it ships.

| | |
| --- | --- |
| `src/actor.ts` | The `orders` actor: one actor per customer, with that customer's orders as its state |
| `src/pricing.ts` | The prices: a welcome coupon, shipping, and free shipping from 50.00 |
| `test/` | Tests that run the actor in an in-memory Kronik |
| `scripts/traffic.mjs` | Sends a few hundred orders, so that there is traffic to replay |
| `.github/workflows/kronik.yml` | Proposes every pull request, and main, to your Kronik server |
| `vendor/kronik-sdk/` | Kronik's TypeScript SDK, as `kronik init` writes it |
| `skills/port-to-kronik/` | A skill for coding agents that ports a service of yours to Kronik |

From an empty Linux server to an approved change takes about an hour. Every
step is on **[kronik.se/start](https://kronik.se/start)**. In short:

1. Run Kronik on a Linux server that GitHub can reach, connect it to
   [Kronik Cloud](https://cloud.kronik.se), and run the command under
   **Policies** there: with the workspace's rules, a change that would answer
   a real request differently waits for a person.
2. Make a repository from this template (**Use this template**), and give it
   two secrets: `KRONIK_URL`, your server's API, such as
   `https://kronik.example.com:7443`, and `KRONIK_TOKEN`, a token that may
   read and propose:

   ```sh
   sudo kronik token create --name github --scopes read,propose --reason "GitHub proposes changes"
   ```

3. **Actions → Kronik → Run workflow.** The first version shows up in Kronik
   Cloud under **Changes**. Promote it.
4. Send some traffic, from any machine with Node.js 22 or later:

   ```sh
   node scripts/traffic.mjs https://kronik.example.com
   ```

5. Change something and open a pull request.

Kronik is pre-alpha. Try it on a server of its own, not next to production.

## A change to try

Let orders ship for free from 40.00, in `src/pricing.ts`:

```diff
-export const FREE_SHIPPING_FROM = 5000;
+export const FREE_SHIPPING_FROM = 4000;
```

Kronik replays the orders it recorded through the new code. The pull request
gets a comment and a check: a few percent of the answers change and nothing
fails, so the workspace's policy asks for a person. The check says
`APPROVAL REQUIRED` without blocking the merge. After the merge, the change
waits in Kronik Cloud with the answers that would change: approve it there,
then promote it.

## Break it on purpose

Refuse bulk orders the quick way, in `src/actor.ts`, right after
`const { sku, qty, unit_price } = item ?? {};`:

```ts
if (qty! > 10) throw new Error("bulk orders go through sales");
```

The tests still pass: none of them orders more than ten of anything. Real
customers did, so Kronik's check fails: errors introduced, policy `deny`.

## Your own service

The repository has a skill for coding agents, `port-to-kronik`. It reads your
repository, says whether Kronik fits and why, picks the first service and
ports it next to the original, in `kronik/<kind>/`, with its tests, a
comparison against the original's answers and its own workflow. It says so
when nothing fits yet. Add it to your repository, then ask your agent to try
Kronik on your code:

```sh
npx skills add G-man3207/kronik-starter --skill port-to-kronik
```

Check what it ported before you trust it: its report says what it compared,
what differed and what it could not check.

## Working on it

```sh
npm install
npm test        # runs the actor in an in-memory Kronik: needs kronik on PATH
npm run build   # dist/orders.wasm
```

[Writing actors](https://github.com/G-man3207/Kronik/wiki/Writing-actors)
covers the SDK, and [the GitHub Action](https://github.com/G-man3207/Kronik/wiki/GitHub-Action)
the workflow, including a stricter one that promotes from GitHub after a
reviewer approves.
