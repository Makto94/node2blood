[node2blood](../README.md)

# scan

Run these from the folder of the repository, after `blood build --release`.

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

`scan` knows a method of a trait by the name the compiler gives it, for example `app.Area_for_Square`. It reads what Blood 0.0.30 emits:
another version can write it differently.
