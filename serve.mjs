// Static file server with HTTP Range support, for testing the demo locally
// (unkernel reads the distro image with range requests).
//   node serve.mjs [dir=web] [port=8080]
// DELAY=40 adds 40 ms to every response (a network round trip, for testing).
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "web");
const port = Number(process.argv[3] ?? 8080);
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json",
  ".ini": "text/plain", ".sh": "text/plain", ".conf": "text/plain", ".md": "text/plain",
};

const DELAY = Number(process.env.DELAY ?? 0);

createServer((req, res) => {
  if (DELAY) setTimeout(() => serve(req, res), DELAY);
  else serve(req, res);
}).listen(port, () => console.log(`serving ${root} on http://localhost:${port}/`));

function serve(req, res) {
  const url = new URL(req.url, "http://x");
  let path = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!path.startsWith(root)) { res.writeHead(403).end(); return; }
  let st;
  try {
    st = statSync(path);
    if (st.isDirectory()) { path = join(path, "index.html"); st = statSync(path); }
  } catch { res.writeHead(404).end("not found"); return; }
  const headers = {
    "Content-Type": TYPES[extname(path)] ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (range) {
    let start = range[1] === "" ? st.size - Number(range[2]) : Number(range[1]);
    let end = range[1] === "" || range[2] === "" ? st.size - 1 : Number(range[2]);
    end = Math.min(end, st.size - 1);
    if (start > end || start < 0) {
      res.writeHead(416, { "Content-Range": `bytes */${st.size}` }).end();
      return;
    }
    res.writeHead(206, { ...headers, "Content-Range": `bytes ${start}-${end}/${st.size}`, "Content-Length": end - start + 1 });
    if (req.method === "HEAD") return res.end();
    createReadStream(path, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { ...headers, "Content-Length": st.size });
    if (req.method === "HEAD") return res.end();
    createReadStream(path).pipe(res);
  }
  if (process.env.LOG) console.log(req.method, url.pathname, req.headers.range ?? "");
}
