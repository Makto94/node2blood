# From Node to Blood without breaking the site

For a developer with a Node backend in production. It comes from moving the backend of one of our
sites, a football statistics site, off Node, and from a smaller move on another project, with Blood 0.0.23 in December 2026. The chapter on security is for 0.0.30.

Blood is early pre-alpha. This guide promises no speed: it is about not breaking what works.

## First: when not to do it

- The piece spends its time waiting for the database or the network, and you have not measured a gain.
  A new language does not shorten that wait.
- It runs only a few times a day.
- It needs a framework such as Next.js, Django or React.
- It handles money, sign-in, migrations or personal data: read [Security](#security-what-to-trust-and-what-to-leave-in-node) first.
- It talks to a server that only accepts TLS 1.2: the Blood client speaks TLS 1.3 only.
- It needs an HTTP proxy: the official HTTP package had no `CONNECT` when we read it in late December 2026.
- It needs a browser for scraping, large zip files, or a BullMQ queue (there is no client).
- It calls a service protected by an anti-bot filter that may refuse another client. Keep that call
  in Node; do not try to get around the protection.

## What we measured, so you know what to expect

First the pages, moved from Next to Blood. Whole site, real traffic, before and after in different hours:

| What | Before | After | Condition |
|---|---|---|---|
| Peak memory | 945 MB | 278 MB | Next off; part of the backend was still Node |
| Processor time per page served | 137 ms | 56 ms | after: 18 minutes, 1,152 pages |

Then the rest of the backend, API and jobs, from Node to Blood:

| What | Before | After | Condition |
|---|---|---|---|
| Memory of the backend processes (sum of `ps`) | 178 MB, 105 of them Node | 91 MB | after removing Node, at steady state |
| Processor | | **no further saving demonstrated** | measured over five minutes, pages already in Blood |
| API response times | | the same | first eight minutes of real traffic |

One page is a different story: there Next had rendered the page and Blood filled templates learned
from it. The same 72 pages asked of both through the front web server gave a median of 12 ms with
Blood and 69 with Next, p95 70 and 219. That is one page type on one site, not a forecast for yours.

## Step 1. Count who really asks, and pick the piece

**Do.** Read your logs: which routes, how often, and whether the caller is a person.
Measure processor, memory and time of the old piece before writing anything.

**node2blood.** Nothing for this step.

**Our mistake.** We took "not a known robot" to mean "a person". On one site 14,500 pages out of 15,200
"non-robot" ones came from programs disguised as browsers. A real browser calls, during the same day,
something that only JavaScript starts (session, internal navigation, the site API).
**Cost:** a wrong picture of where visitors wait. Once split this way, full pages were 5% of what
people feel; the rest was API calls and internal clicks.

## Step 2. Try the dangerous parts with a tiny program

**Do.** Start with `blood new app` and `blood pkg add http`: it prints the lines to copy into `package.blood`. Then read the
`HTTP/1.1 server` section in the README of that package.

Before porting, build a minimal program that touches the database driver, TLS, the headers
your front server sends and the target machine. Run the real release build, not only the check.

- The Blood server accepts 32 request headers and answers `431` beyond. In 0.0.23 the limit is fixed; since 0.0.28 there are `max_headers` and
  `max_head` in `http.Config`. Pass only the headers you read from the front server.
- The HTTP package answers `400`, `408`, `413`, `414`, `417`, `431`, `501` and `505` on its own, without
  going through your code. While the old service is still behind, fall back on all of them.
- By default Blood builds for x86-64-v3 and requires AVX2 (`BLOOD_CPU=generic` removes the requirement).
- The HTTP package answers `400` to a broken `%` escape anywhere in the address and to `%2F` in the path. Node may answer them
  in its own way, and once the old service is gone nothing catches them.
- A PostgreSQL connection has no read timeout. Set `statement_timeout`, and remember that it does not
  protect you from a frozen server.

**node2blood.** Nothing for this step.

**Our mistake.** We relied on `blood check`. A `fork` that receives the process environment passes
`blood check` and is rejected only by `blood build`.
**Cost:** a check that meant nothing for that error. The release build is now part of the gate, every time.

## Step 3. Write it so that one bad input cannot switch it off

**Do.** A runtime trap (index out of range, overflow, division by zero) closes the whole process, with
exit code 101 and without running `defer`. So: no `v[i]` and no bare arithmetic on outside data; every
wait has a maximum; every queue and cache has a ceiling; validate the whole document before using it.
Run a supervisor that restarts the process.

**node2blood.** `./node2blood scan <package directory> <namespace.function>` says what can switch the process off. Use it on the
small functions that read outside data. Ordinary code that allocates memory is never certified, and a whole
request handler gives a long list that also points inside the standard library.

**Our mistake.** The status of a matched route is `200`, not `0`. We compared with the wrong value and
the health route answered with an empty body.
**Cost:** the tests did not notice. Test each route end to end, not only the handler.

A second one: two routes with the same id make the program exit as soon as it starts, without saying
which one.

## Step 4. Produce the same answers, including the invisible details

**Do.** Let the **old** code write inputs and expected outputs, with a fixed seed and edge cases.
Never generate them from the new code. Where you do not know how to reproduce something, decline and
let the old program answer instead of guessing.

**node2blood.** `node2blood replay` shows status, header and body differences.

**Our mistake.** Node had been writing cached values with `JSON.stringify`. In Blood we recomputed them
from PostgreSQL with `json_build_object`, which puts spaces around the colons. A strict reader rejected them.
**Cost:** nothing failed until the last value written by Node expired; then there was no page for the
big clubs for 50 minutes. A comparison made earlier cannot see this: compare again after caches expire.

## Step 5. Replay real addresses, the ugly ones too

**Do.** Take hundreds of real addresses from the logs: with spaces, accents, query parameters, empty
values. Point `--new` straight at the new service: a fallback to the old one hides the failures.
Write down every difference you want, one by one, with its reason. A new `404` counts like a `5xx`.

**node2blood.**

```sh
./node2blood replay --old http://127.0.0.1:3000 --new http://127.0.0.1:4000 access.log
```

Read the `unstable` lines: a body that changes at every request cannot be compared.
`replay` has no list of accepted differences: move those addresses to a second file and write why next to them.
Queries and cookies are printed without their values. It really asks: take out links that work once, such as those that confirm an email.
It only sends `GET`: check `HEAD`, `POST` and unknown methods by hand. Addresses have to be percent-encoded.

**Our mistake.** With Next switched off, 4% of the players gave `404`: the name had a space (`%20`)
and no test contained one.
**Cost:** those addresses answered `404` once the old server was no longer behind.

## Step 6. Run it hidden on real traffic, if the risk deserves it

**Do.** The visitor gets the old answer; you compute the new one too and compare.

**node2blood.** Nothing for this step: `replay` works from a list, it does not mirror live traffic.

**Our mistake.** The hidden comparison started together with the real request. The old server rendered
one page at a time, so visitors also waited for the rendering asked by the comparison.
**Cost:** 33-41 ms more at the median in production; 6-14 ms with one comparison every four pages.
Start the comparison two seconds later, and measure the old server with the comparison on and off.

Two traps a reviewer found in our comparisons, in his own test:

- "Could not judge" was not counted as an error: 460 wrong pages in 200 seconds. After the planned
  retries, unreadable means different.
- We redrew the page with values read from the old one, so an extra field in the data was never seen:
  537 pages in 8 minutes. Compare the shape of the data too (names, order, types).

Do not wait for days: on our backend about 10 hours of hidden comparison found no difference. One pass
over hundreds of real addresses is worth more.

## Step 7. Make the way back before the way in

**Do.** Keep Node in the image and keep the old code. Going back is one command or one setting, and you
**try it** before switching. Decide what triggers it, and first list what changes **on purpose**.

**node2blood.** `node2blood keep` runs the copies and goes back by itself, but only to a version that has just shown
that it works:

```sh
./node2blood keep --copies 2 --port 8080 --previous "node old.mjs" -- ./new-service
```

Try it before the switch: put a command that always fails after `--`, for example your new
service started with a setting that makes it refuse to start, and watch the previous version take over.
If the previous version has no `/health`, give it `--previous-health` with a path that answers `2xx` only when it
really works. If two versions must never run together, leave `--previous` out and go back by hand.

**Our mistake.** The automatic return fired twice with the site healthy. It was looking at things that
had changed on purpose, such as a port that no longer existed.
**Cost:** two returns to Node out of two were wrong.

We then wrote a return that counted the falls of the new version, and a reviewer broke it in four ways: a port still
held by an old process, a previous command that no longer started, a database down for three minutes, a previous
version without `/health`. Each time it went back when it should not have, or to something that did not work.
Counting falls says that something is wrong, not whose fault it is. Now the previous version has to prove itself first.

A second one: a supervisor that looks at its children every 50 ms used a quarter of the processor by
itself. Every 250-500 ms is enough.

## Step 8. Switch one part at a time, then watch

**Do.** One class of routes, then the next. After each release read five minutes of logs: `5xx`, `404`,
`429`, fallbacks. For a periodic job, compare how many items each run handles with the old one.

**node2blood.** `keep` for going back; `replay` again, against the service now in place. In the log of `keep`, look for
`trying the previous one`: it means that the new version is falling, even if visitors do not notice.

**Our mistake.** We had tight deadlines, 0.9 and 2.8 seconds, which were harmless while Express answered
behind. Without it, a missed deadline is an error for the visitor: a list of 100 matches with a cold
cache, 1 request in 75.
**Cost:** errors to visitors until we raised the deadlines to 10 seconds.

Same family: with two copies, a rate limit counted in memory doubles.

## Step 9. Remove Node, and keep looking

**Do.** Count the real fallbacks in the logs, with the full address, and port that list, not everything
Express can do. On our backend they were 542 in five hours, 23% of the calls, and 310 came from a single
program. Then remove the fallback, and list what stays in Node and why.

**node2blood.** `replay` on the last routes, `scan` on the small functions that read outside data. `keep` stays on; once the old version is gone, start it
without `--previous`, or with the last good build of the new service there.

**Our mistake.** On another of our projects we did not check after a release. The new service refuses
to start when the sources it was ported from have changed, and the old server answers in its place.
**Cost:** between a release at 02:44 and 08:47 the savings were gone, with no error to tell us.
After each release, check that the new service is really the one answering.

## Security: what to trust, and what to leave in Node

Blood lets a program choose who does its cryptography. In `main` you provide one of the two:

| | `crypto.Unaudited`, `tls.Unaudited` | `crypto.awslc`, `tls.awslc` |
|---|---|---|
| Permission in `package.blood` | none | `allow_ffi: true`, and `caps: [.Random]` for `crypto.awslc`, `caps: [.Fs, .Random]` for `tls.awslc` |
| Who wrote it | Blood's authors, in Blood | AWS-LC and the reference Argon2, maintained C libraries |
| What is not proven | all of it | the bindings between Blood and the libraries |
| Runs on | everything Blood builds for | not Alpine (musl), not Windows on ARM, not WebAssembly |
| Use it for | trials | anything with people behind it, if you accept the line above |

Code that calls `std.crypto` or `std.hash` directly does not go through that choice: it is always Blood's own. Look for it in what you port.

- **Leave HTTPS for visitors to nginx or Caddy.** The Blood service listens on `127.0.0.1`.
- **Outgoing connections are TLS 1.3 only.** Try each service you call before you port the code that calls it.
- **Passwords.** `crypto.argon2` reads what Node wrote with Argon2id, if you keep memory, passes, lanes and salt. There is no bcrypt and no
  scrypt in `crypto.Crypto`: leave that sign-in in Node, or save an Argon2id hash there at each sign-in and move later.
- **Signed tokens.** `crypto.Crypto` has HMAC, Ed25519 and AES-GCM, and since Blood 0.0.29 also RSA and ECDSA on P-256 and P-384, the
  signatures behind `RS256`, `PS256`, `ES256` and `ES384`. They check a signature, not a token: you still compare the algorithm with the
  one you expect, the issuer, the audience and the dates. Take vectors from Node, forged ones included, before you move that check.
- **Leave in Node, for now:** payments and their webhooks, sign-in through other companies, and whatever a mistake would open to everybody.

**Moving people who are signed in.** A cookie that Blood signs is not one that Node can read, and the other way round: `http.Cookie.sign` and
`express-session` or `iron-session` write different things. Choose before you switch:

1. **Sessions kept in the database**, with a random name in the cookie: both can read them, and nobody notices. This is the easy case.
2. **Signed cookies:** write in Blood the check of the old format, HMAC-SHA-256 in most cases, and accept both for as long as a session lasts.
   Take vectors from Node, wrong ones included.
3. **Neither:** everybody signs in again, on the day of the switch and again on the day you go back. Say it beforehand.

`keep` can go back to Node by itself. With signed cookies that Node cannot read, that signs people out too.

## Checklist

- [ ] The gain is measured, or you said openly there may be none.
- [ ] Release build passes, not only the check.
- [ ] Outside data is never indexed or added without a bound: read the code, `scan` cannot certify most of it.
- [ ] Expected outputs were written by the old code.
- [ ] Real addresses replayed with no fallback behind; `unstable` lines read.
- [ ] The way back was tried, also by somebody who was signed in.
- [ ] `main` provides `crypto.awslc` and `tls.awslc`, and nothing that guards people calls `std.crypto` directly.
- [ ] Deadlines, limits and caches were reviewed for life without the old service.
- [ ] Logs read after each release.
