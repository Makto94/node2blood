<div align="center">

<img src="docs/img/banner.webp" width="820" alt="node2blood: a field of green hexagons turns red, one piece at a time.">

**Move from Node to Blood one piece at a time, and know it answers the same.**

One program and one guide, for services that people already use.

[Website](https://makto94.github.io/node2blood/) · [Quick start](#quick-start) · [The three commands](#the-three-commands) · [What we gained](#what-we-gained) · [The guide](GUIDE.md) · [Documentation](#documentation)

</div>

> [!WARNING]
> **[Blood](https://github.com/anomalyco/blood) is early pre-alpha.** The language, its libraries and this tool can change or break.
> We moved our own sites with it, and wrote down [the mistakes](GUIDE.md) and what they cost. Keep the old service ready until you no longer need it.

## What it is for

Rewriting a service is the easy half. The hard half is being sure: that the new one answers like the old one, that one bad request does not
switch it off, and that there is a way back at three in the morning.

<div align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/steps-dark.svg"><img src="docs/img/steps-light.svg" width="820" alt="Before: scan looks for what can end the process. During: replay asks the old and the new service the same addresses. After: keep runs the new one and goes back to the old one if it keeps falling."></picture></div>

The old service can be Python, PHP or anything else: `replay` and `keep` only speak HTTP. `node2blood` does not translate your code.

## Quick start

You need [Blood 0.0.30](https://github.com/anomalyco/blood/releases/tag/v0.0.30) in the `PATH`, and a system with glibc, not Alpine. Node is only for the demos.

```sh
git clone https://github.com/Makto94/node2blood
cd node2blood
blood pkg fetch
blood build --release
```

The first build downloads AWS-LC, the C library used for `https://`, and checks its SHA-256.

Now try it on two services that come with it. The "new" one carries mistakes that a move from Node really made:

```sh
node demo/pair.mjs 3000 4000     # leave it running, use a second terminal
printf '/players/two%%20words\n/json\n/cut\n/trap\n/clock\n/about\n' > paths.txt
./node2blood replay --old http://127.0.0.1:3000 --new http://127.0.0.1:4000 paths.txt
```

```text
differs  /players/two%20words  status 200 / 404
differs  /json  content-type 'text/html; charset=utf-8' / 'text/html'
differs  /cut  body parts at byte 8: '</h1>' / ''
silent   /trap  the new service gave no answer
unstable /clock  body parts at byte 0: '0' / '2'
6 asked: 1 same, 4 different or silent, 1 unstable by themselves
```

For your own service, give it the access log instead of `paths.txt`. Every address in it is really asked, so read
[what that can do](docs/replay.md) first.

## The three commands

**[`scan`](docs/scan.md), before.** In Blood an index out of range ends the whole process. `scan` follows one function down to its last call
and says what in there can do that:

```sh
./node2blood scan demo/trappy faulty.far
```

**[`replay`](docs/replay.md), during.** It asks both services the same addresses and compares status, headers and every byte of the body.
What follows a `?` and what is in a cookie is hidden in its output, but [not everything private is](docs/replay.md).

**[`keep`](docs/keep.md), after.** It runs the copies of the new service and starts again the ones that fall. If the new version keeps falling, it
first tries the previous one on another port, and goes back only if that one holds:

```sh
./node2blood keep --copies 2 --port 8080 --previous "node old.mjs" -- ./new-service
```

## What we gained

On one of our sites, with Next turned off and its pages written by Blood:

<div align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/img/gain-dark.svg"><img src="docs/img/gain-light.svg" width="820" alt="Before and after. Peak memory of the whole site: 945 MB, then 278 MB. Processor time per page: 137 ms, then 56 ms. Typical time of a player page: 104 ms, then 15 ms."></picture></div>

The gain came from the pages. Moving the rest of the API afterwards showed no further processor saving that we could prove, and routes that wait for
the database take as long as before. **If your service mostly waits, [measure first](GUIDE.md#first-when-not-to-do-it).**

<details>
<summary><b>All the numbers, and under which conditions</b></summary>
<br>

| | Before | Blood | Condition |
|---|---|---|---|
| Whole site, peak memory | 945 MB | **278 MB** | Next + Node backend, against Next off and its pages written by Blood; part of the backend was still Node |
| Whole site, processor time per page | 137 ms | **56 ms** | 59% less; real traffic, divided by the pages served; the "after" is 18 minutes, 1,152 pages |
| Player page, typical time | 104 ms | **15 ms** | median, real traffic |
| Club page, typical time | 265 ms | **131 ms** | median, real traffic |
| Later, removing the rest of Node: memory of the backend processes | 178 MB | **91 MB** | the whole backend, 105 MB of it was Node; steady state |
| A page rendered by Next, through nginx | 69 ms | **12 ms** | median of the same 72 pages; Blood fills templates learned from Next; one page type, one site |
| The same, slowest 5% | 219 ms | **70 ms** | p95 |
| Rewriting an 11 KB JSON document | 140 us | **65 us** | our own parser against `JSON.parse` + `JSON.stringify` |

The before and after are different hours of the same site, not a laboratory test.

</details>

What the language itself gives you: one file to ship, with no `node_modules`; functions that say how they can fail and what they touch;
packages that cannot open a socket without permission.

## Documentation

| Page | What you find |
|---|---|
| [The guide](GUIDE.md) | Every step of a move, when not to do it, security, and the mistakes we made |
| [`scan`](docs/scan.md) | What a certificate means, and what never gets one |
| [`replay`](docs/replay.md) | Options, exit codes, what you can share of its output |
| [`keep`](docs/keep.md) | How it decides to go back, every option |
| [AGENTS.md](AGENTS.md) | For a coding assistant |

## Limits

- **`scan` certifies little.** Heap memory, recursion and calls through a pointer never get a certificate. Use it on small readers of outside data.
- **`replay` only sends `GET`**, without cookies or request headers: signed-in pages and forms are not compared.
- **A list that does not hold a case proves nothing about that case.**
- **`keep` is not a proxy.** Put nginx or Caddy in front.
- **During a way back both versions run together.** Do not use it where two at once do harm, such as two schedulers.
- **`https://` is TLS 1.3 only**, and Blood's authors call their bindings to AWS-LC unaudited.
- **Where it was tried:** Windows and Linux on x86-64. Not macOS.

Each command's page has its own list, longer than this one.

## Questions and mistakes

[Open an issue](https://github.com/Makto94/node2blood/issues), above all if the guide led you wrong.

Starting something new instead? [BlooDust](https://github.com/Makto94/bloodust) is our web framework for Blood and PostgreSQL.

## License

[MIT](LICENSE). An independent project, not affiliated with Blood, Node.js, Vercel or AWS.
