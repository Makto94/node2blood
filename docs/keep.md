[node2blood](../README.md)

# keep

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
