// Streaming JSONL reader with bounded memory: a reusable 1 MB buffer per thread, lines classified by their
// first bytes, and lines nobody wants (tool outputs, file dumps: most of the bytes) skipped without copying.
import { openSync, readSync, closeSync, createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import * as zlib from "node:zlib";

const CHUNK = 1 << 20;
const HEAD = 1536;
let buf: Buffer | null = null;

type Want = (head: string, length: number) => boolean;

/**
 * Splits consecutive chunks of a file into lines. Calls `want(head)` with the first bytes of each line
 * (latin1, ≤1.5 KB); when it returns true the whole line is decoded as UTF-8 and handed to `line`.
 * The caller may reuse a chunk's memory once `push` returns.
 */
function splitter(want: Want, line: (text: string) => void) {
  // a line that crosses chunk boundaries: either being kept (parts) or being skipped
  let parts: Buffer[] | null = null;
  let partLen = 0;
  let partHead = "";
  let skipping = false;
  return {
    push(buf: Buffer) {
      const n = buf.length;
      let pos = 0;
      while (pos < n) {
        const nl = buf.indexOf(10, pos);
        const end = nl < 0 ? n : nl;
        const complete = nl >= 0;
        if (skipping) {
          if (complete) skipping = false;
        } else if (parts) {
          if (partHead.length < HEAD) {
            // the line started near the end of the last chunk: finish reading its head before deciding
            partHead += buf.toString("latin1", pos, Math.min(end, pos + HEAD - partHead.length));
            if (!complete && partHead.length >= HEAD && !want(partHead, -1)) {
              parts = null;
              skipping = true;
              break;
            }
          }
          partLen += end - pos;
          if (complete) {
            // The final slice is consumed synchronously, before the next read reuses buf.
            if (want(partHead, partLen)) {
              parts.push(buf.subarray(pos, end));
              line(Buffer.concat(parts, partLen).toString("utf8"));
            }
            parts = null;
          } else parts.push(Buffer.from(buf.subarray(pos, end)));
        } else if (complete) {
          if (end - pos > 1) {
            const head = buf.toString("latin1", pos, Math.min(end, pos + HEAD));
            if (want(head, end - pos)) line(buf.toString("utf8", pos, end));
          }
        } else {
          // the line continues in the next chunk: decide now if it's worth keeping
          const head = buf.toString("latin1", pos, Math.min(end, pos + HEAD));
          if (end - pos >= HEAD && !want(head, -1)) skipping = true;
          else {
            parts = [Buffer.from(buf.subarray(pos, end))];
            partLen = end - pos;
            partHead = head;
          }
        }
        if (!complete) break;
        pos = nl + 1;
      }
    },
    end() {
      if (parts && partLen > 1) {
        if (want(partHead, partLen)) line((parts.length === 1 ? parts[0] : Buffer.concat(parts, partLen)).toString("utf8"));
      }
    },
  };
}

export function eachLine(path: string, want: Want, line: (text: string) => void) {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return;
  }
  buf ??= Buffer.allocUnsafe(CHUNK);
  const lines = splitter(want, line);
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, CHUNK, null);
      if (n <= 0) break;
      lines.push(buf.subarray(0, n));
    }
    lines.end();
  } finally {
    closeSync(fd);
  }
}

// a namespace import: runtimes without zstd (older Bun) must still load and read everything else
export const canZstd = typeof zlib.createZstdDecompress === "function";

/** `eachLine` for a zstd-compressed file, streamed so a large log is never held in memory whole. */
export async function eachZstdLine(path: string, want: Want, line: (text: string) => void) {
  const lines = splitter(want, line);
  await pipeline(createReadStream(path), zlib.createZstdDecompress({ chunkSize: CHUNK }), async (chunks) => {
    for await (const chunk of chunks) lines.push(chunk as Buffer);
  });
  lines.end();
}
