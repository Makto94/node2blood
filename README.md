# node2blood

Move a Node service to [Blood](https://github.com/anomalyco/blood) one piece at a time, and know that the new
one answers the same before anybody depends on it.

`node2blood` is one executable, written in Blood, plus a [guide](GUIDE.md) with every step and the mistakes we made.

| Command | When | What it is for |
|---|---|---|
| `scan` | before | says what can switch the whole process off |
| `replay` | during | asks the old and the new service the same addresses and shows every difference |

`replay` only speaks HTTP, so the old service can be Python, PHP or anything else.

## What you gain

What we measured on services we moved ourselves:

| | Node | Blood | Condition |
|---|---|---|---|
| Memory of the backend processes | 178 MB | **91 MB** | the whole backend, 105 MB of it was Node; steady state |
| A page rendered by Next, through nginx | 69 ms | **12 ms** | median of the same 72 pages; Blood fills templates learned from Next; one page type, one site |
| The same, slowest 5% | 219 ms | **70 ms** | p95 |
| Rewriting an 11 KB JSON document | 140 us | **65 us** | our own parser against `JSON.parse` + `JSON.stringify` |

What the language gives you:

- **One file to ship.** No `node_modules` and no runtime to install on the server.
- **Errors are in the signature.** A function says how it can fail, and the caller has to deal with it.
- **So are effects.** A function that touches files, the network or the clock says so with `needs`.
- **Dependencies have permissions.** Each package lists what it may use, and the build refuses one that opens a socket without saying so.
- **You can check a function for crashes.** `scan` follows the emitted code, down to the last call.

What we did **not** gain: no processor saving that we could prove, and the API routes that wait for the
database answer in the same time as before. If your service mostly waits, measure first:
[when not to do it](GUIDE.md#first-when-not-to-do-it).

## Install

You need the Blood toolchain 0.0.23 in the `PATH`. Node is needed only for the demos.

```sh
git clone https://github.com/Makto94/node2blood
cd node2blood
blood pkg fetch
blood build --release
./node2blood replay --old http://127.0.0.1:3000 --new http://127.0.0.1:4000 access.log
```

## scan

```sh
./node2blood scan demo/trappy faulty.far
```

```text
not certified: faulty.far; checks that end the process: 1, things that cannot be followed: 0
  index out of range, in faulty.pick at faulty.blood:6
    faulty.far > faulty.middle > faulty.pick
recursion, calls through a pointer, heap memory and unknown symbols never get a certificate
```

It builds the package, reads the code the compiler emitted and follows every call from one function.
Exit code `0` only when it is certified, `1` when it is not, `2` when there is nothing to read.
`blood` must be in the `PATH`. `node demo/trappy.mjs` asks 14 questions with known answers.

**What it does not cover.** Heap memory, recursion and calls through a pointer never get a certificate, so
most ordinary code is "not certified". Use it on small readers of outside data, not on a whole service.
A certificate does not exclude endless loops, wrong results or wrong pointers in `unsafe`.

## replay

Give it the two services and a file. The file holds one path per line, or is a combined access log
(only the `GET` requests are kept, each distinct address once).

The repository has a demo: an "old" service and a "new" one that carries mistakes of the kind a move
from Node to Blood can produce.

```sh
node demo/pair.mjs 3000 4000     # leave it running, use a second terminal
printf '/players/two%%20words\n/json\n/cut\n/trap\n/clock\n/about\n' > paths.txt
./node2blood replay --old http://127.0.0.1:3000 --new http://127.0.0.1:4000 paths.txt
```

Output:

```text
differs  /players/two%20words  status 200 / 404
differs  /json  content-type 'text/html; charset=utf-8' / 'text/html'
differs  /cut  body parts at byte 8: '</h1>' / ''
silent   /trap  the new service gave no answer
unstable /clock  body parts at byte 0: '0' / '2'
6 asked: 1 same, 4 different or silent, 1 unstable by themselves
```

It compares the status, the headers and the body bytes. After a difference it asks the old service a
second time. A part that the old one changes by itself, such as a request id, cannot be compared, and
`node2blood` does not guess whether the new value is right: when nothing else differs, the address is
`unstable`. Lines of the list that are neither a path nor a `GET` are counted at the end.

| Option | Meaning | Default |
|---|---|---|
| `--ignore a,b` | headers that may differ; your list replaces the default one | `date,server,connection,keep-alive,transfer-encoding,content-length,x-powered-by` |
| `--limit N` | ask at most N addresses, `0` for all; the others are counted | `0` |
| `--timeout MS` | how long to wait for one answer | `10000` |

| Exit code | Meaning |
|---|---|
| `0` | every address was compared and is the same |
| `1` | something differs or stays silent, or the list had nothing to ask |
| `2` | wrong command, or a list that cannot be read |
| `3` | nothing differs, but some addresses are `unstable`, or were not asked (`--limit`, or not percent-encoded) |

If you have checked a header that is new at every visit, name it in `--ignore`: from then on nobody looks at it,
not even when it is missing.

## What it does not do

- It does not translate your Node code into Blood.
- `replay` only sends `GET`. `POST` and other writes in a log are skipped. A `GET` that changes
  something on your service will change it: point `replay` at services where that is acceptable.
- It takes only the path from a log: no cookies and no request headers. Signed-in pages and answers
  that depend on headers are not compared.
- It does not compare trailers, `1xx` answers, or bytes sent after the declared length: the HTTP library drops them.
- It does not follow redirects: a `301` against a `200` is a difference.
- It asks one address at a time. It is not a load test and it does not compare response times.
- It does not supervise the new service or switch back for you: the guide says how we do it.
- It is not a proxy and does not mirror live traffic.
- A list that does not contain a case proves nothing about that case.

## Limits

- **Blood is early pre-alpha.** The language, the libraries and this tool can change or break.
- **`unstable` means not compared.** If the old service changes the body or a cookie at every request, a wrong
  one in the new service is only shown as `unstable`, and the exit code is `3`, never `0`.
- An answer that is larger than the HTTP library accepts is reported as `silent`, not compared.
- `scan` knows a method of a trait by the name the compiler gives it, for example `app.Area_for_Square`.
- The toolchain is pinned to 0.0.23.
- Blood's authors declare its cryptography, JWT and TLS unaudited and not for production.
- The outputs shown here come from a Windows build. We say nothing here about other systems.
