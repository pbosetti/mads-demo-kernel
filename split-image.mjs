// Split a disk image into parts under GitHub's 100 MB file limit and write
// the manifest that web/chunked-disk.js reads.
//   node split-image.mjs <image.erofs> <outdir> [partMiB=95]
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const [src, outDir, partMiB = "95"] = process.argv.slice(2);
if (!src || !outDir) { console.error("usage: node split-image.mjs <image> <outdir> [partMiB]"); process.exit(2); }
const partSize = Number(partMiB) * 1048576;
const size = statSync(src).size;
const name = basename(src);
mkdirSync(outDir, { recursive: true });
const fd = openSync(src, "r");
const sha = createHash("sha256");
const parts = [];
for (let off = 0, i = 0; off < size; off += partSize, i++) {
  const n = Math.min(partSize, size - off);
  const buf = Buffer.alloc(n);
  let got = 0;
  while (got < n) got += readSync(fd, buf, got, n - got, off + got);
  sha.update(buf);
  const file = `${name}.${String(i).padStart(3, "0")}`;
  writeFileSync(join(outDir, file), buf);
  parts.push({ file, size: n });
}
closeSync(fd);
const manifest = { image: name, size, sha256: sha.digest("hex"), parts };
const mname = name.replace(/\.erofs$/, "") + ".json";
writeFileSync(join(outDir, mname), JSON.stringify(manifest, null, 2) + "\n");
console.log(`${src}: ${size} bytes -> ${parts.length} parts, ${join(outDir, mname)}`);
