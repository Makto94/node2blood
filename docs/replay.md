[node2blood](../README.md)

# replay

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

**What it does not cover.**

- It only sends `GET`. `POST` and other writes in a log are skipped. A `GET` that changes
  something on your service will change it: point `replay` at services where that is acceptable.
- It takes only the path from a log: no cookies and no request headers. Signed-in pages and answers
  that depend on headers are not compared.
- It does not compare trailers, `1xx` answers, or bytes sent after the declared length: the HTTP library drops them.
- It does not follow redirects: a `301` against a `200` is a difference.
- It asks one address at a time. It is not a load test and it does not compare response times.
- It is not a proxy and does not mirror live traffic.
- A list that does not contain a case proves nothing about that case.
- **`unstable` means not compared.** If the old service changes the body or a cookie at every request, a wrong
  one in the new service is only shown as `unstable`, and the exit code is `3`, never `0`.
- An answer that is larger than the HTTP library accepts is reported as `silent`, not compared.
- `https://` goes through AWS-LC, a maintained C library, but Blood's authors call their bindings to it unaudited. TLS 1.3 only.
