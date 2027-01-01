# node2blood

Move a Node service to [Blood](https://github.com/anomalyco/blood) one piece at a time, and know that the new
one answers the same before anybody depends on it.

`node2blood` is one executable, written in Blood, plus a [guide](GUIDE.md) with every step and the mistakes we made.

| Command | When | What it is for |
|---|---|---|
| `scan` | before | says what can switch the whole process off |
| `replay` | during | asks the old and the new service the same addresses and shows every difference |
| `keep` | after | keeps the copies running, and goes back once the previous version has proved that it works |

`replay` and `keep` only speak HTTP, so the old service can be Python, PHP or anything else.

## What you gain

What we measured on services we moved ourselves:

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

What the language gives you:

- **One file to ship.** No `node_modules` and no runtime to install on the server.
- **Errors are in the signature.** A function says how it can fail, and the caller has to deal with it.
- **So are effects.** A function that touches files, the network or the clock says so with `needs`.
- **Dependencies have permissions.** Each package lists what it may use, and the build refuses one that opens a socket without saying so.
- **You can check a function for crashes.** `scan` follows the emitted code, down to the last call.

The processor saving came from the pages: rendering them in Blood instead of Next. The before and after are
different hours of the same site, not a laboratory test.

What we did **not** gain: moving the remaining Node API and jobs, after the pages, showed no further processor
saving that we could prove in five minutes, and the API routes that wait for the database answer in the same
time as before. If your service mostly waits, measure first:
[when not to do it](GUIDE.md#first-when-not-to-do-it).

## Install

You need the Blood toolchain 0.0.28 in the `PATH`, and a system with glibc, not Alpine. The first build downloads AWS-LC, the C library used
for `https://`, and checks its SHA-256. Node is needed only for the demos.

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
| `--show-values` | print the values of queries and cookies too | hidden |

**What you can share.** These are printed as `***`, with the line of the list where the address is: what follows a `?` or a `#` in an
address or in a header, what follows a `?` in the body until a space or a quote, and everything in a `Set-Cookie` but its name and the usual
attributes. The rest is printed as it is: the path itself, which may hold a token such as `/reset/8f3a…`, and up to 24 bytes of the other
headers and of the body where the two part, such as a token in a JSON answer. Read the output before you send it to somebody.

**Every address is really asked**, of both services, and of the old one again after a difference. A link that works once, to confirm an
email or to enter without a password, is used up, and one that cancels something cancels it. Take them out of the list.

| Exit code | Meaning |
|---|---|
| `0` | every address was compared and is the same |
| `1` | something differs or stays silent, or the list had nothing to ask |
| `2` | wrong command, or a list that cannot be read |
| `3` | nothing differs, but some addresses are `unstable`, or were not asked (`--limit`, or not percent-encoded) |

If you have checked a header that is new at every visit, name it in `--ignore`: from then on nobody looks at it,
not even when it is missing.

## keep

```sh
./node2blood keep --copies 2 --port 8080 --previous "node old.mjs" -- ./new-service
```

It runs two copies of the new service on ports 8080 and 8081, each told its port in `PORT`, and starts again the
ones that end or stop answering. It never switches to a version that has not just shown that it works:

1. When the new version falls three times, `keep` starts **one trial copy** of the previous version on the
   next port, 8082. Nothing is stopped. A fall is a copy that ends by itself, or misses three health checks in a row.
2. It goes back only if the trial copy answers every check while the new version falls three more times.
   Only copies started after the trial copy first answered count.
3. The copies move one at a time: the next one leaves only after the last one has answered three checks in its place.
4. If the trial copy falls too, the fault may be a database that both need, or the old command. The new version
   stays, and the trial is repeated after 30 seconds, then 60, then 120, up to `--window`.
5. If the new version runs for `--window` (10 minutes) without a fall and every copy answers, the trial copy is
   stopped and the falls are forgotten.

A port held by another process is not a fall: `keep` says so, does not touch that process, and tries again every second.

What it prints when the new version dies as soon as it starts, with the default options:

```text
node2blood: keep: copy 1 (port 18600, new) ended by itself: code(1)
node2blood: keep: copy 2 (port 18601, new) ended by itself: code(1)
node2blood: keep: copy 1 starts again in 1000 ms
node2blood: keep: copy 2 starts again in 1000 ms
node2blood: keep: the new version keeps falling: trying the previous one on port 18602, without stopping anything
node2blood: keep: trial copy (port 18602, previous) started, pid 17824
node2blood: keep: trial copy (port 18602, previous) is up
...
node2blood: keep: the previous version kept answering while the new one fell 3 more times: going back to it, one copy at a time
node2blood: keep: copy 2 (port 18601, previous) started, pid 40268
node2blood: keep: copy 2 (port 18601, previous) is up
```

In that run the previous version answered on 18601 after 16 seconds. A new version that starts but never answers
its health check takes longer: **four minutes** with the default options, because every copy gets 30 seconds to
start, and just under two with `--start-grace 5000`. Set it to what your service really needs.

| Option | Meaning | Default |
|---|---|---|
| `--copies N` | how many copies, 1 to 32 | `2` |
| `--port P` | port of the first copy; the trial copy uses `P + N`, keep it free | `8080` |
| `--previous "CMD"` | the previous version; without it there is no way back | none |
| `--health PATH` | asked on `127.0.0.1`, healthy on a `2xx`; empty: healthy when it accepts a connection | `/health` |
| `--previous-health PATH` | the same for the previous version, when it has no such path | as `--health` |
| `--health-every`, `--health-timeout` | milliseconds between two checks, and for one answer | `5000`, `2000` |
| `--misses N` | checks missed in a row that stop a copy, and answered in a row that prove the previous version | `3` |
| `--start-grace MS` | time to start before missed checks count | `30000` |
| `--falls N` | falls that open the trial, and falls during it that decide | `3` |
| `--window MS` | time without a fall after which the new version is well | `600000` |
| `--rest-min`, `--rest-max` | rest before a restart, doubling from one to the other | `500`, `30000` |
| `--grace MS` | time to end after `SIGTERM`, before it is killed | `7000` |

`SIGTERM`, `SIGINT`, `SIGQUIT` and `SIGHUP` stop the copies, then `keep`. Under `nohup`, `SIGHUP` is ignored.
`node demo/dying.mjs drive ./node2blood` tries all of this in about 40 seconds.

**What it does not cover.**

- **It is not a proxy.** Put nginx or Caddy in front, and let it skip a copy that does not answer. With one copy
  there is a moment with nobody on the port while that copy moves.
- **During the trial and the move both versions run together.** Do not use `--previous` if two versions at once can do harm:
  two schedulers, two queue consumers, a migration at the start.
- **The trial copy gets checks, not visitors.** If the visitors are what brings a version down, the previous one
  can pass the trial and fall later. After the way back, `keep` only restarts it, even if the new one would now do better.
- **A health check sees what you make it see.** With an empty `--previous-health`, or a `/health` that always says
  `200`, a previous version that cannot work passes for a good one, also when the fault is a database that both need.
  Let `/health` fail when the service cannot do its work, and never answer it from a cache: a `200` that is a second old
  can be enough for a wrong way back.
- **Slow falls.** A version that falls less than once every `--window` never goes back.
- **The way back is not remembered.** If you start `keep` again, the new version gets another chance and has to
  fall again. After a way back, put the previous command after `--`.
- **`kill -9` on `keep` leaves the copies running on Linux.** The next `keep` finds their ports taken and waits:
  end them yourself. On Windows they end with it.
- The commands stay in the foreground, listen on `PORT` and do not go through a shell. If you need one, write
  `sh -c 'cd x && exec server'`: without `exec` the stop signal reaches the shell and not your service.
- **Somebody has to read its messages.** If they go into a pipe that is full and nobody empties, `keep` waits: it does not
  restart copies and does not answer `SIGTERM`. Send them to a file or to the journal.
- **In a container** start it with an init (`docker run --init`), or children left by your service stay as zombies.
- **A port is taken when `127.0.0.1` is.** Another process on the same port of another address is not seen, and a copy
  that cannot start because of it counts as a fall.

## What it does not do

- It does not translate your Node code into Blood.
- `replay` only sends `GET`. `POST` and other writes in a log are skipped. A `GET` that changes
  something on your service will change it: point `replay` at services where that is acceptable.
- It takes only the path from a log: no cookies and no request headers. Signed-in pages and answers
  that depend on headers are not compared.
- It does not compare trailers, `1xx` answers, or bytes sent after the declared length: the HTTP library drops them.
- It does not follow redirects: a `301` against a `200` is a difference.
- It asks one address at a time. It is not a load test and it does not compare response times.
- It is not a proxy and does not mirror live traffic.
- A list that does not contain a case proves nothing about that case.

## Limits

- **Blood is early pre-alpha.** The language, the libraries and this tool can change or break.
- **`unstable` means not compared.** If the old service changes the body or a cookie at every request, a wrong
  one in the new service is only shown as `unstable`, and the exit code is `3`, never `0`.
- An answer that is larger than the HTTP library accepts is reported as `silent`, not compared.
- `scan` knows a method of a trait by the name the compiler gives it, for example `app.Area_for_Square`.
- **`https://` goes through AWS-LC**, a maintained C library, but Blood's authors call their bindings to it unaudited. TLS 1.3 only.
- The toolchain is pinned to 0.0.28. `scan` reads what that compiler emits, and another version can write it differently.
- The outputs shown here come from a Windows build. `keep` was also tried on Linux x86-64, not on macOS.
