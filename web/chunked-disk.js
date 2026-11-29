// A read-only unkernel BlockDevice over a disk image split into several files
// (GitHub Pages refuses files over 100 MB). The manifest lists the parts:
//   {"size": N, "parts": [{"file": "mads-demo.erofs.000", "size": n0}, ...]}
// Reads are served from BLOCK-aligned range requests, cached (LRU) and
// de-duplicated while in flight.
const BLOCK = 256 * 1024;
const CACHE_BLOCKS = 256; // 64 MiB

export async function openChunkedDisk(manifestUrl, { onFetch } = {}) {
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

  const cache = new Map(); // block index -> Promise<Uint8Array>

  async function fetchRange(start, end) { // [start, end) of the whole image
    const out = new Uint8Array(end - start);
    const jobs = [];
    for (const p of parts) {
      const s = Math.max(start, p.start), e = Math.min(end, p.start + p.size);
      if (s >= e) continue;
      jobs.push((async () => {
        const res = await fetch(p.url, { headers: { Range: `bytes=${s - p.start}-${e - p.start - 1}` } });
        if (res.status !== 206 && res.status !== 200) throw new Error(`${p.url}: ${res.status}`);
        let buf = new Uint8Array(await res.arrayBuffer());
        if (res.status === 200) buf = buf.subarray(s - p.start, e - p.start); // server ignored Range
        out.set(buf.subarray(0, e - s), s - start);
        onFetch?.(e - s);
      })());
    }
    await Promise.all(jobs);
    return out;
  }

  function block(i) {
    let b = cache.get(i);
    if (b) { cache.delete(i); cache.set(i, b); return b; }
    const start = i * BLOCK;
    b = fetchRange(start, Math.min(start + BLOCK, m.size));
    b.catch(() => cache.delete(i));
    cache.set(i, b);
    if (cache.size > CACHE_BLOCKS) cache.delete(cache.keys().next().value);
    return b;
  }

  return {
    size: m.size,
    readOnly: true,
    async read(pos, views) {
      for (const v of views) {
        let done = 0;
        while (done < v.length) {
          const at = pos + done;
          const i = Math.floor(at / BLOCK);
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
  };
}
