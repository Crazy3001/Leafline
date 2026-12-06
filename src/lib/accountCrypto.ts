// Encryption for the account backup. The records file is gzipped, then sealed with AES-GCM under a
// key made from a passphrase only the player knows (PBKDF2-SHA256). The server stores the sealed
// bytes and can't read them; a lost passphrase can't be recovered by anyone.
//
// Layout of a sealed backup:
//   "LLB1" | iterations (u32, big endian) | salt (16) | iv (12) | AES-GCM ciphertext of gzip(records)
// The first 24 bytes (label, iterations, salt) are authenticated, so they can't be swapped.

const MAGIC = [0x4c, 0x4c, 0x42, 0x31];
const SALT_BYTES = 16;
const IV_BYTES = 12;
const HEADER_BYTES = 4 + 4 + SALT_BYTES;
export const KDF_ITERATIONS = 600_000;
export const MIN_PASSPHRASE = 10;

/** The passphrase was wrong, or the backup was changed. */
export class WrongKeyError extends Error {
  constructor() {
    super("That passphrase doesn't open this backup.");
  }
}

export interface KeyInfo {
  key: CryptoKey;
  salt: Uint8Array;
  iterations: number;
}

export const randomSalt = () => crypto.getRandomValues(new Uint8Array(SALT_BYTES));

/** A key that can encrypt and decrypt but can't be read back out, so it is safe to keep in the browser. */
export async function deriveKey(passphrase: string, salt: Uint8Array, iterations = KDF_ITERATIONS): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** Whether these bytes carry a Leafline backup label, and the key settings they were sealed with. */
export function readHeader(blob: Uint8Array): { iterations: number; salt: Uint8Array } | null {
  if (blob.length < HEADER_BYTES + IV_BYTES + 16 || MAGIC.some((b, i) => blob[i] !== b)) return null;
  const iterations = new DataView(blob.buffer, blob.byteOffset, blob.byteLength).getUint32(4);
  if (iterations < 1 || iterations > 10_000_000) return null;
  return { iterations, salt: blob.slice(8, 8 + SALT_BYTES) };
}

export async function seal(records: Uint8Array, info: KeyInfo): Promise<Uint8Array> {
  const header = new Uint8Array(HEADER_BYTES);
  header.set(MAGIC);
  new DataView(header.buffer).setUint32(4, info.iterations);
  header.set(info.salt, 8);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const packed = await gzip(records);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: header as BufferSource }, info.key, packed as BufferSource),
  );
  const out = new Uint8Array(HEADER_BYTES + IV_BYTES + cipher.length);
  out.set(header);
  out.set(iv, HEADER_BYTES);
  out.set(cipher, HEADER_BYTES + IV_BYTES);
  return out;
}

export async function open(blob: Uint8Array, key: CryptoKey): Promise<Uint8Array> {
  if (!readHeader(blob)) throw new Error("That isn't a Leafline backup.");
  const header = blob.slice(0, HEADER_BYTES);
  const iv = blob.slice(HEADER_BYTES, HEADER_BYTES + IV_BYTES);
  const cipher = blob.slice(HEADER_BYTES + IV_BYTES);
  let packed: ArrayBuffer;
  try {
    packed = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource, additionalData: header as BufferSource }, key, cipher as BufferSource);
  } catch {
    throw new WrongKeyError();
  }
  return gunzip(new Uint8Array(packed));
}

/** SHA-256 of the records, to tell whether they changed since the last backup. */
export async function fingerprint(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}
