---
name: port-to-kronik
description: Use when someone wants to try Kronik on their own code, asks whether a service of theirs fits Kronik, or asks to port, move or rewrite a service for Kronik. Reads the repository, gives a verdict on fit, picks the first service and ports it to a Kronik actor next to the original, with its tests, a check that it answers as the original does, and the GitHub workflow. Says plainly when nothing fits yet.
---

# Port a first service to Kronik

Kronik runs services as actors and replays recorded production traffic through
every change before it ships ([kronik.se/start](https://kronik.se/start)). This
skill moves one service of the user's repository to Kronik, next to the
original, so that its pull requests are checked against real traffic.

Kronik is pre-alpha. A port that looks right and answers differently is the
worst first impression it can make. So:

- Give the verdict before you write code, and port only what fits.
- Keep the business rules as they are. Move them and call them; don't rewrite them.
- Claim only what you ran. Say what you checked and what you could not.
- Add, don't change: the port goes in a new directory, `kronik/<kind>/`, with
  its own workflow. The original stays as it is until the team switches, and
  its own build, tests and linters still pass.

Read [reference.md](reference.md) before step 4: the SDK, the gateway, what
Kronik gives an actor instead of a server, fuel, and the patterns for the usual
parts of a service.

## 1. Read the repository

Find, with the file and line for each:

- the services, their entry points, the HTTP framework and the routes;
- where each route's data lives (tables, collections, caches, files, memory),
  and who else reads or writes it;
- what each route calls outside (HTTP APIs, queues, mail, other services), the
  secrets it uses, and how it checks callers (tokens, sessions, signatures);
- background work: cron jobs, queue consumers, schedulers, workers;
- the tests, fixtures and example requests for those routes;
- how the repository builds, tests, lints and deploys.

## 2. Decide whether Kronik fits

| | Fits | Does not fit yet |
| --- | --- | --- |
| Language | TypeScript or JavaScript, Rust, Python, Go | any other |
| Where Kronik runs | a Linux server, x86_64 or aarch64, that the team runs | only Windows, macOS, a serverless platform or a PaaS, and no Linux server of its own |
| State | split by one key (a customer, an account, a booking) and owned by the service | a database that other systems read or write too; rules that must hold across keys in one transaction; queries across every key (search, feeds, top lists) |
| Outside calls | HTTP and HTTPS, to hosts you can list | raw TCP: database drivers, Redis, SMTP, AMQP; whatever URL a caller sends |
| Work per request | milliseconds of CPU, bodies up to a few hundred KB | model inference, video, large reports, long loops, slow password hashing |
| Code | its own logic and libraries without Node built-ins or native code | depends on `fs`, `net`, `child_process`, native modules, a headless browser, or a framework's runtime for its logic; checks RS256, ES256 or EdDSA tokens |
| Stage | the team can try it on a server of its own | it must carry production now: Kronik is pre-alpha |

The repository can't tell you whether the team can run a Linux server: once the
code fits, ask.

On the data:

- Other code in the same repository that writes the service's tables is work:
  it has to send the actor the change (a message, reference.md), or move too.
- Another system that reads or writes them is "not yet".
- A service without a key (one list for everyone) becomes one actor,
  `<kind>/_`, which takes its requests one at a time. That fits small data and
  little traffic; say so in the verdict.

A program that cannot move yet can run beside the actors as a foreign actor
([kronik.se/start#fit](https://kronik.se/start#fit), and `kronik explain
foreign-actor` once you have `kronik`): a Linux program from a container image,
in a sandbox without network, that actors call over `foreign://`. Mention it
when it would unblock the port, and say why not when it wouldn't, such as for a
program that needs the network. Don't port to it unasked.

The verdict is one of:

- **Fits.** Go on.
- **Fits with work.** Name what has to change first, such as a table that other
  code also writes, or a driver that has to become an HTTP call. Ask before you
  go on.
- **Not yet.** Name the rows that stop it and the files that show them, link
  [kronik.se/start#fit](https://kronik.se/start#fit), and stop. That is the
  report: the verdict and why, what you read, and what would fit better, if
  anything does.

## 3. Choose the first service

One service, not the application. The best first one:

- is small: a handful of routes;
- answers over HTTP or receives webhooks;
- gives answers that cost money or trust when wrong (prices, orders, bookings,
  payments, notifications), which is where a replayed diff pays;
- has a key that splits its state, and whose every value is a valid actor key:
  1 to 256 bytes, without `/`, whitespace or control characters. Usernames,
  emails and slugs often break this: find what the original accepts and say
  what happens to the rest;
- calls few hosts;
- changes often, and has tests or example requests.

If the only service that fits risks little when it is wrong, port it anyway as
the trial, and say that its diffs will show less.

Write the plan down, since it goes in the report: the kind (lowercase letters,
digits and `-`), the key and where each route gets it, the routes, the state
for one key, the hosts it calls, the secrets, the timers, and how the existing
data gets in. If two services are equally good, take the one with the fewest
outside calls.

## 4. Port it

1. Get `kronik`. It runs on Linux only:
   `curl -fsSL https://github.com/G-man3207/Kronik/releases/download/v0.6.5/install.sh | sh`.
   On macOS or Windows, use a Linux container or VM. If you can't, write the
   port anyway, leave the build and tests to the workflow, and say so.
2. `kronik init --lang ts <kind>` in `kronik/` (or `--lang rust`, `python`,
   `go`: the language of the original), then `npm install` in the project.
3. Keep the original whole. Its tools may pick up `kronik/`: a `tsconfig.json`
   without `include`, jest, prettier, eslint. Exclude `kronik/` from them, run
   its build, tests and linters, and list the lines you added.
4. Copy the modules with the business rules into the project unchanged. If one
   imports the framework or the database, split off the pure part, and list
   every line you had to change. `kronik build` type-checks strictly: change
   the one setting or the fewest lines that reference.md's TypeScript section
   names, and list them.
5. Write the actor ([reference.md](reference.md)): the routes with `{key}`; the
   same validation, status codes and bodies as the original; the state for one
   key; `fetch` for outside calls, with the hosts in the manifest's
   `capabilities`; timers for background work; a `message` handler for data
   that other code or an import writes.
6. Keep what the original answers, including its errors and what its framework
   answered by itself: a body parser's 400 and 413, CORS headers, OPTIONS and
   HEAD, ETags. Where Kronik makes that impossible (the gateway's own 404, a
   streaming response), note the difference for the report.

## 5. Check it

1. Run the tests in Kronik's test host (`npm test` in the project). Port the
   original's tests for these routes and keep their expectations. Where they
   mock the database, assert what the original's real code answers, not what
   the mock returns.
2. Compare with the original: the same requests, in the same order, to both,
   from the same empty start. Compare status codes, bodies and the headers its
   code sets. Run the original if you can. If it can't run as deployed, run its
   HTTP stack with only the database replaced in memory, and say what that
   can't cover. Only if neither works, compare against its tests and fixtures.
   One write that answers differently changes every later answer: fix it, or
   start both over, before you read on. Each difference is explained in the
   report or fixed.
3. `kronik build` passes. `IMPORT_NOT_ALLOWED` names something the code
   reaches for that an actor doesn't have.
4. The largest realistic request, and the largest list, fit in a turn: measure
   them (reference.md, Fuel). If they need more than the default, say how much,
   and put the `kronik limits set` in the report.

Don't stop at a passing build. The tests and the comparison are the point.

## 6. Add the workflow

Copy `.github/workflows/kronik.yml` from
[kronik-starter](https://github.com/G-man3207/kronik-starter) to
`.github/workflows/kronik-<kind>.yml`, then:

- name it `Kronik <kind>`, and put the kind in the concurrency group
  (`kronik-<kind>-${{ ... }}`), so that two such workflows don't cancel each
  other's runs;
- give the `propose` job, not the workflow, `defaults.run.working-directory:
  kronik/<kind>`: the `ready` job has no checkout;
- give `actions/setup-node` `cache-dependency-path:
  kronik/<kind>/package-lock.json`;
- set the propose step's `components` to `kronik/<kind>/dist`, from the
  repository's root: `working-directory` doesn't apply to `uses:` steps;
- add `paths: [kronik/<kind>/**, .github/workflows/kronik-<kind>.yml]` to
  `pull_request` and `push`, so that a change to the original alone proposes
  nothing.

Keep the pinned versions. It needs the repository secrets `KRONIK_URL` and
`KRONIK_TOKEN`, which come from the team's server. The Action posts one check
and one comment per pull request, so a second Kronik workflow in the same
repository would overwrite the first one's: if there is one already, ask.

## 7. Report

After a port, end with this, in this order:

1. **Verdict**, and the row of the table behind it.
2. **The service**, and why this one: the plan from step 3.
3. **What moved and what changed**: files copied unchanged, lines that had to
   change and why, settings, and the lines added to the original's tools.
4. **What was checked**: the tests, the comparison and its result, the build,
   the fuel of the largest requests.
5. **What was not**, and why: what needs the team's server, secrets or data,
   and how the existing data gets in.
6. **What the operator sets on the server**, each with `--reason`:
   `kronik grant <kind> http:<host>`; `kronik secret set <name>` and
   `kronik grant <kind> secret:<name>` (or `secret-reveal:<name>` for one the
   actor reads); `kronik limits set <kind> --fuel <N>`.
7. **Next**: the server, Kronik Cloud and the policy, as on
   [kronik.se/start](https://kronik.se/start#hour). Kronik replays only what it
   recorded, so the actor needs traffic before a pull request shows anything:
   the original's example requests, the comparison's, or a copy of real
   traffic. Until the team switches, the business rules exist twice: a change
   to them goes in both copies, and Kronik checks only the port's.
