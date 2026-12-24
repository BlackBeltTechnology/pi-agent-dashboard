/**
 * Minimal zip writer for the script closure (stored entries, UTF-8 names, no zip64: a closure is at most 4 MiB).
 * Python's `zipfile` reads it on both backends. See change: port-blender-craft-skills (design D4).
 */
import { crc32 } from "node:zlib";

/** DOS date 1980-01-01: archives are deterministic. */
const DOS_DATE = 0x21;
const UTF8_NAMES = 0x0800;

export function writeZip(files: readonly { name: string; bytes: Uint8Array }[]): Uint8Array {
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const fields = Buffer.alloc(26); // version … extra length: shared by the local and the central header
    fields.writeUInt16LE(20, 0);
    fields.writeUInt16LE(UTF8_NAMES, 2);
    fields.writeUInt16LE(DOS_DATE, 8);
    fields.writeUInt32LE(crc32(f.bytes), 10);
    fields.writeUInt32LE(f.bytes.byteLength, 14);
    fields.writeUInt32LE(f.bytes.byteLength, 18);
    fields.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), fields, name]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), fields, tail, name]));
    chunks.push(local, Buffer.from(f.bytes));
    offset += local.length + f.bytes.byteLength;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...chunks, dir, end]));
}
