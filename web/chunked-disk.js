// A read-only unkernel BlockDevice over a disk image split into several files
// (kept under GitHub's 100 MB file limit). The manifest lists the parts:
//   {"size": N, "sha256": "...", "parts": [{"file": "mads-demo.erofs.000", "size": n0}, ...]}
// Reads are served from block-aligned range requests, cached and
// de-duplicated while in flight.
//
// The kernel reads one block at a time, so on a real network the boot is
// bound by round trips. A trace of the blocks a demo session reads (recorded
// by tools/record-trace.cjs, in the order they were first read) lets the
// disk fetch them ahead, several runs at once, before the kernel asks.
export async function openChunkedDisk(manifestUrl, {
  onFetch,
  blockSize = 64 * 1024,          // erofs compresses in 64 KiB clusters
  cacheBytes = 256 * 1024 * 1024, // more than the demo reads: nothing is fetched twice
  trace = null,                   // {blockSize, sha256, blocks: [...]} or null
  concurrency = 8,
  maxRunBlocks = 32,              // a prefetch request covers at most 2 MiB
  maxGap = 2,                     // fetch up to 2 unneeded blocks to join two runs
} = {}) {
  const base = new URL(manifestUrl, location.href);
  const r = await fetch(base);
  if (!r.ok) throw new Error(`${base}: ${r.status}`);
  const m = await r.json();
  let off = 0;
  const parts = m.parts.map((p) => {
    const part = { url: new URL(p.file, base).href, start: off, size: p.size };
    off += p.size;
    return part;
  });
  if (off !== m.size) throw new Error(`manifest parts add up to ${off}, not ${m.size}`);

  const BLOCK = blockSize;
  const nBlocks = Math.ceil(m.size / BLOCK);
  const maxBlocks = Math.max(16, Math.floor(cacheBytes / BLOCK));
  const cache = new Map(); // block index -> Promise<Uint8Array>
  const fetchedOnce = new Set();
  const pages = new Set();  // 4 KiB pages the kernel asked for
  const order = [];         // blocks in the order the kernel first read them
  const st = { requests: 0, fetchedBytes: 0, refetchedBytes: 0, prefetchedBytes: 0, prefetchHits: 0 };
  const prefetched = new Set();

  async function fetchRange(start, end) { // [start, end) of the whole image
    const out = new Uint8Array(end - start);
    const jobs = [];
    for (const p of parts) {
      const s = Math.max(start, p.start), e = Math.min(end, p.start + p.size);
      if (s >= e) continue;
      jobs.push((async () => {
        st.requests++;
        const res = await fetch(p.url, { headers: { Range: `bytes=${s - p.start}-${e - p.start - 1}` } });
        if (res.status !== 206 && res.status !== 200) throw new Error(`${p.url}: ${res.status}`);
        let buf = new Uint8Array(await res.arrayBuffer());
        if (res.status === 200) buf = buf.subarray(s - p.start, e - p.start); // server ignored Range
        out.set(buf.subarray(0, e - s), s - start);
        st.fetchedBytes += e - s;
        onFetch?.(e - s);
      })());
    }
    await Promise.all(jobs);
    return out;
  }

  function remember(i, promise) {
    const start = i * BLOCK;
    if (fetchedOnce.has(i)) st.refetchedBytes += Math.min(BLOCK, m.size - start);
    fetchedOnce.add(i);
    promise.catch(() => cache.delete(i));
    cache.set(i, promise);
    if (cache.size > maxBlocks) cache.delete(cache.keys().next().value);
  }

  function block(i) {
    let b = cache.get(i);
    if (b) {
      cache.delete(i); cache.set(i, b);
      if (prefetched.delete(i)) st.prefetchHits++;
      return b;
    }
    const start = i * BLOCK;
    b = fetchRange(start, Math.min(start + BLOCK, m.size));
    remember(i, b);
    return b;
  }

  // ---- prefetch from a trace -------------------------------------------------
  function runsFromTrace(blocks) {
    // Keep the order of first use, but merge each block into the run it
    // extends (or nearly extends): runs come out in the order they are needed.
    const runs = [];
    const open = new Map(); // last block of a run -> run
    for (const b of blocks) {
      if (b < 0 || b >= nBlocks) continue;
      let joined = false;
      for (let g = 1; g <= maxGap + 1 && !joined; g++) {
        const run = open.get(b - g);
        if (run && run.count + g <= maxRunBlocks) {
          open.delete(b - g);
          run.count += g;
          open.set(b, run);
          joined = true;
        }
      }
      if (!joined && !runs.some((r) => b >= r.start && b < r.start + r.count)) {
        const run = { start: b, count: 1 };
        runs.push(run);
        open.set(b, run);
      }
    }
    return runs;
  }

  function startPrefetch(blocks) {
    const queue = runsFromTrace(blocks);
    st.prefetchRuns = queue.length;
    const worker = async () => {
      while (queue.length) {
        const run = queue.shift();
        // skip blocks the kernel has already asked for
        let s = run.start, e = run.start + run.count;
        while (s < e && cache.has(s)) s++;
        while (e > s && cache.has(e - 1)) e--;
        if (s >= e) continue;
        const range = fetchRange(s * BLOCK, Math.min(e * BLOCK, m.size));
        for (let i = s; i < e; i++) {
          if (cache.has(i)) continue;
          const at = (i - s) * BLOCK;
          remember(i, range.then((buf) => buf.subarray(at, at + BLOCK)));
          prefetched.add(i);
        }
        try {
          const buf = await range;
          st.prefetchedBytes += buf.length;
        } catch { /* the kernel's own read will retry */ }
      }
    };
    for (let k = 0; k < concurrency; k++) worker();
  }

  if (trace?.blocks?.length) {
    if (trace.blockSize !== BLOCK) console.warn("prefetch trace: block size differs, ignored");
    else if (trace.sha256 && m.sha256 && trace.sha256 !== m.sha256) console.warn("prefetch trace: recorded for another image, ignored");
    else startPrefetch(trace.blocks);
  }

  return {
    size: m.size,
    readOnly: true,
    async read(pos, views) {
      for (const v of views) {
        for (let pg = Math.floor(pos / 4096); pg * 4096 < pos + v.length; pg++) pages.add(pg);
        let done = 0;
        while (done < v.length) {
          const at = pos + done;
          const i = Math.floor(at / BLOCK);
          if (!fetchedOnce.has(i) || prefetched.has(i)) order.push(i);
          const data = await block(i);
          const from = at - i * BLOCK;
          const n = Math.min(v.length - done, data.length - from);
          if (n <= 0) throw new Error(`read past the end at ${at}`);
          v.set(data.subarray(from, from + n), done);
          done += n;
        }
        pos += v.length;
      }
    },
    write() { throw new Error("read-only disk"); },
    stats: () => ({ ...st, blockSize: BLOCK, requestedBytes: pages.size * 4096 }),
    /** The blocks read so far, each once, in the order of first use: a trace. */
    trace: () => ({ blockSize: BLOCK, sha256: m.sha256, blocks: [...new Set(order)] }),
  };
}
