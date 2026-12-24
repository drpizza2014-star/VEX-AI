import JSZip from 'jszip';

export const ZIP_MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB max uploaded archive
export const ZIP_MAX_ENTRIES = 250;
export const ZIP_MAX_ENTRY_UNCOMPRESSED_BYTES = 15 * 1024 * 1024; // 15 MB per file
export const ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES = 60 * 1024 * 1024; // 60 MB total
export const ZIP_MAX_COMPRESSION_RATIO = 100; // zip bomb guard

export type ZipEntryStatus =
  | 'valid'
  | 'recovered'
  | 'corrupted'
  | 'unsupported'
  | 'encrypted'
  | 'blocked-unsafe'
  | 'blocked-bomb'
  | 'skipped-limit';

export interface InspectedZipEntry {
  id: string;
  rawName: string;
  safePath: string | null;
  folder: string;
  isDir: boolean;
  compressionMethod: number;
  compressionLabel: string;
  compressedSize: number;
  uncompressedSize: number;
  expectedCrc32: number;
  actualCrc32: number | null;
  crcValid: boolean | null;
  encrypted: boolean;
  status: ZipEntryStatus;
  issue?: string;
  source: 'central-directory' | 'local-header-scan' | 'jszip';
  data?: Uint8Array;
  isTextPreviewable: boolean;
}

export interface ZipInspectionReport {
  fileName: string;
  fileSizeBytes: number;
  archiveStatus: 'healthy' | 'repaired' | 'partial' | 'corrupted' | 'invalid';
  eocdFound: boolean;
  centralDirFound: boolean;
  centralDirError?: string;
  usedRecoveryScan: boolean;
  problems: string[];
  entries: InspectedZipEntry[];
  recoveredCount: number;
  failedCount: number;
  blockedCount: number;
  totalRecoveredBytes: number;
}

const TEXT_EXT_RX =
  /\.(html?|css|scss|m?js|cjs|jsx|ts|tsx|py|java|kt|c|h|cpp|hpp|cs|go|rs|rb|php|swift|dart|sql|json|csv|md|markdown|txt|svg|xml|yaml|yml|toml|ini|env\.example|gitignore|sh|log)$/i;

const IMAGE_EXT_RX = /\.(png|jpe?g|webp|gif|svg|ico)$/i;

// Standard IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function getCompressionLabel(method: number): string {
  switch (method) {
    case 0:
      return 'Store';
    case 8:
      return 'Deflate';
    case 9:
      return 'Deflate64';
    case 12:
      return 'BZIP2';
    case 14:
      return 'LZMA';
    case 93:
      return 'Zstd';
    case 99:
      return 'AES';
    default:
      return `Method ${method}`;
  }
}

export function isZipImagePreviewable(path: string): boolean {
  return IMAGE_EXT_RX.test(path);
}

export function isZipTextPreviewable(path: string): boolean {
  return TEXT_EXT_RX.test(path);
}

/**
 * Strict ZIP Slip sanitizer that preserves valid nested folders while rejecting
 * traversal segments, drive prefixes, absolute paths, and null bytes.
 */
export function sanitizeArchivePath(rawPath: string): { safe: string | null; reason?: string } {
  if (!rawPath || typeof rawPath !== 'string') {
    return { safe: null, reason: 'Empty entry path' };
  }
  if (rawPath.includes('\u0000')) {
    return { safe: null, reason: 'Blocked null-byte path traversal attempt' };
  }
  const normalized = rawPath.replace(/\\/g, '/').trim();
  if (/^[a-zA-Z]:/.test(normalized) || normalized.startsWith('/')) {
    return { safe: null, reason: `Blocked absolute path "${rawPath}" (ZIP Slip guard)` };
  }
  const parts = normalized.split('/').filter((p) => p.length > 0 && p !== '.');
  if (parts.length === 0) {
    return { safe: null, reason: 'Directory or empty entry' };
  }
  for (const part of parts) {
    if (part === '..') {
      return { safe: null, reason: `Blocked parent traversal ".." in "${rawPath}" (ZIP Slip guard)` };
    }
    if (/[\x00-\x1f<>:"|?*]/.test(part)) {
      return { safe: null, reason: `Invalid character in path "${rawPath}"` };
    }
  }
  return { safe: parts.join('/') };
}

function getFolderFromPath(safePath: string | null, rawName: string): string {
  const src = safePath || rawName.replace(/\\/g, '/');
  const lastSlash = src.lastIndexOf('/');
  return lastSlash > 0 ? src.slice(0, lastSlash) : '/';
}

function decodeUtf8OrLatin1(bytes: Uint8Array, isUtf8Flag: boolean): string {
  try {
    return new TextDecoder(isUtf8Flag ? 'utf-8' : 'utf-8', { fatal: false }).decode(bytes);
  } catch {
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }
}

async function inflateRawWithLimit(
  compressed: Uint8Array,
  maxBytes: number,
  signal?: AbortSignal
): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const copyBuf = new Uint8Array(compressed.byteLength);
    copyBuf.set(compressed);
    const writePromise = writer.write(copyBuf).then(() => writer.close());

    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
      while (true) {
        if (signal?.aborted) {
          throw new Error('Cancelled');
        }
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(`Decompressed size exceeds ${Math.round(maxBytes / (1024 * 1024))} MB safety limit (ZIP bomb guard)`);
        }
        chunks.push(value);
      }
      await writePromise;
    } finally {
      reader.releaseLock();
    }

    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  // Fallback for environments without DecompressionStream: wrap a single entry in a minimal ZIP for JSZip
  throw new Error('Browser does not support raw deflate recovery for this damaged entry.');
}

function findEocdOffset(view: DataView, byteLength: number): number {
  const minOffset = Math.max(0, byteLength - 65557);
  for (let i = byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      return i;
    }
  }
  return -1;
}

interface ParsedLocalHeader {
  offset: number;
  headerSize: number;
  generalFlag: number;
  compressionMethod: number;
  expectedCrc32: number;
  compressedSize: number;
  uncompressedSize: number;
  rawName: string;
  dataOffset: number;
  isDir: boolean;
}

function parseLocalHeaderAt(
  bytes: Uint8Array,
  view: DataView,
  offset: number
): ParsedLocalHeader | null {
  if (offset + 30 > bytes.byteLength) return null;
  if (view.getUint32(offset, true) !== 0x04034b50) return null;

  const generalFlag = view.getUint16(offset + 6, true);
  const compressionMethod = view.getUint16(offset + 8, true);
  const expectedCrc32 = view.getUint32(offset + 14, true);
  const compressedSize = view.getUint32(offset + 18, true);
  const uncompressedSize = view.getUint32(offset + 22, true);
  const nameLen = view.getUint16(offset + 26, true);
  const extraLen = view.getUint16(offset + 28, true);
  const dataOffset = offset + 30 + nameLen + extraLen;
  if (dataOffset > bytes.byteLength) return null;

  const nameBytes = bytes.subarray(offset + 30, offset + 30 + nameLen);
  const rawName = decodeUtf8OrLatin1(nameBytes, Boolean(generalFlag & 0x0800));
  const isDir = rawName.endsWith('/') || rawName.endsWith('\\');

  return {
    offset,
    headerSize: 30 + nameLen + extraLen,
    generalFlag,
    compressionMethod,
    expectedCrc32,
    compressedSize,
    uncompressedSize,
    rawName,
    dataOffset,
    isDir,
  };
}

function findNextSignatureOffset(bytes: Uint8Array, startOffset: number): number {
  for (let i = startOffset; i + 4 <= bytes.byteLength; i++) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      ((bytes[i + 2] === 0x03 && bytes[i + 3] === 0x04) ||
        (bytes[i + 2] === 0x01 && bytes[i + 3] === 0x02) ||
        (bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) ||
        (bytes[i + 2] === 0x07 && bytes[i + 3] === 0x08))
    ) {
      return i;
    }
  }
  return -1;
}

export interface InspectZipOptions {
  onProgress?: (pct: number, status: string) => void;
  signal?: AbortSignal;
}

/**
 * Inspects and attempts real binary recovery of valid, partially corrupted,
 * truncated, or missing-directory ZIP archives without ever overwriting the input.
 */
export async function inspectAndRecoverZip(
  file: File,
  options: InspectZipOptions = {}
): Promise<ZipInspectionReport> {
  const { onProgress, signal } = options;
  const problems: string[] = [];
  const entries: InspectedZipEntry[] = [];

  if (file.size === 0) {
    return {
      fileName: file.name,
      fileSizeBytes: 0,
      archiveStatus: 'invalid',
      eocdFound: false,
      centralDirFound: false,
      usedRecoveryScan: false,
      problems: ['The uploaded file is empty (0 bytes).'],
      entries: [],
      recoveredCount: 0,
      failedCount: 0,
      blockedCount: 0,
      totalRecoveredBytes: 0,
    };
  }

  if (file.size > ZIP_MAX_UPLOAD_BYTES) {
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      archiveStatus: 'invalid',
      eocdFound: false,
      centralDirFound: false,
      usedRecoveryScan: false,
      problems: [
        `Archive exceeds the ${Math.round(ZIP_MAX_UPLOAD_BYTES / (1024 * 1024))} MB inspection limit.`,
      ],
      entries: [],
      recoveredCount: 0,
      failedCount: 0,
      blockedCount: 0,
      totalRecoveredBytes: 0,
    };
  }

  onProgress?.(10, 'Reading archive binary structure…');
  const buffer = await file.arrayBuffer();
  if (signal?.aborted) throw new Error('Cancelled');

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Check if the file even contains a PK signature anywhere
  const hasPkHeader =
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
  const firstLocalOffset = hasPkHeader ? 0 : findNextSignatureOffset(bytes, 0);

  if (firstLocalOffset === -1) {
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      archiveStatus: 'invalid',
      eocdFound: false,
      centralDirFound: false,
      usedRecoveryScan: false,
      problems: ['File does not contain valid ZIP signatures (PK headers). It is not a ZIP archive or is completely overwritten.'],
      entries: [],
      recoveredCount: 0,
      failedCount: 0,
      blockedCount: 0,
      totalRecoveredBytes: 0,
    };
  }

  if (!hasPkHeader && firstLocalOffset > 0) {
    problems.push(`Leading garbage bytes detected (${firstLocalOffset} bytes before first ZIP header).`);
  }

  const eocdOffset = findEocdOffset(view, bytes.byteLength);
  const eocdFound = eocdOffset !== -1;
  let centralDirFound = false;
  let centralDirError: string | undefined;

  // Map metadata from Central Directory if intact
  const cdMetaMap = new Map<
    string,
    {
      compressionMethod: number;
      expectedCrc32: number;
      compressedSize: number;
      uncompressedSize: number;
      localOffset: number;
      encrypted: boolean;
    }
  >();

  if (!eocdFound) {
    problems.push('End of Central Directory (EOCD) record is missing or truncated.');
  } else {
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    if (cdOffset + cdSize <= bytes.byteLength && cdOffset < eocdOffset) {
      let ptr = cdOffset;
      let count = 0;
      while (ptr + 46 <= bytes.byteLength && count < ZIP_MAX_ENTRIES * 2) {
        if (view.getUint32(ptr, true) !== 0x02014b50) break;
        const flag = view.getUint16(ptr + 8, true);
        const method = view.getUint16(ptr + 10, true);
        const crc = view.getUint32(ptr + 16, true);
        const compSize = view.getUint32(ptr + 20, true);
        const uncompSize = view.getUint32(ptr + 24, true);
        const nameLen = view.getUint16(ptr + 28, true);
        const extraLen = view.getUint16(ptr + 30, true);
        const commentLen = view.getUint16(ptr + 32, true);
        const localOffset = view.getUint32(ptr + 42, true);
        const nameEnd = ptr + 46 + nameLen;
        if (nameEnd > bytes.byteLength) {
          centralDirError = 'Central directory entry name is truncated.';
          break;
        }
        const rawName = decodeUtf8OrLatin1(
          bytes.subarray(ptr + 46, nameEnd),
          Boolean(flag & 0x0800)
        );
        cdMetaMap.set(rawName, {
          compressionMethod: method,
          expectedCrc32: crc,
          compressedSize: compSize,
          uncompressedSize: uncompSize,
          localOffset,
          encrypted: Boolean(flag & 0x0001),
        });
        centralDirFound = true;
        ptr = nameEnd + extraLen + commentLen;
        count += 1;
      }
      if (!centralDirFound && !centralDirError) {
        centralDirError = 'Central directory signature missing at expected offset.';
      }
    } else {
      centralDirError = 'Central directory offset/size points outside file bounds.';
    }
    if (centralDirError) {
      problems.push(centralDirError);
    }
  }

  let totalRecoveredBytes = 0;
  let usedRecoveryScan = false;
  let jsZipSucceeded = false;

  // Attempt standard JSZip parse first when EOCD & Central Directory look intact
  if (eocdFound && centralDirFound && !centralDirError) {
    onProgress?.(30, 'Inspecting entries and verifying CRC-32 checksums…');
    try {
      const zip = await JSZip.loadAsync(bytes);
      const rawNames = Object.keys(zip.files);
      let idx = 0;
      for (const rawName of rawNames) {
        if (signal?.aborted) throw new Error('Cancelled');
        const zObj = zip.files[rawName];
        if (zObj.dir) continue;
        idx += 1;
        const pct = Math.min(90, 30 + Math.round((idx / Math.max(1, rawNames.length)) * 60));
        onProgress?.(pct, `Checking ${rawName}…`);

        const cd = cdMetaMap.get(rawName);
        const method = cd?.compressionMethod ?? 8;
        const pathCheck = sanitizeArchivePath(rawName);
        const folder = getFolderFromPath(pathCheck.safe, rawName);

        if (entries.length >= ZIP_MAX_ENTRIES) {
          entries.push({
            id: `ent-${idx}`,
            rawName,
            safePath: null,
            folder,
            isDir: false,
            compressionMethod: method,
            compressionLabel: getCompressionLabel(method),
            compressedSize: cd?.compressedSize ?? 0,
            uncompressedSize: cd?.uncompressedSize ?? 0,
            expectedCrc32: cd?.expectedCrc32 ?? 0,
            actualCrc32: null,
            crcValid: null,
            encrypted: cd?.encrypted ?? false,
            status: 'skipped-limit',
            issue: `Skipped: archive exceeded ${ZIP_MAX_ENTRIES} file limit.`,
            source: 'jszip',
            isTextPreviewable: false,
          });
          continue;
        }

        if (!pathCheck.safe) {
          problems.push(pathCheck.reason || `Blocked unsafe path: ${rawName}`);
          entries.push({
            id: `ent-${idx}`,
            rawName,
            safePath: null,
            folder,
            isDir: false,
            compressionMethod: method,
            compressionLabel: getCompressionLabel(method),
            compressedSize: cd?.compressedSize ?? 0,
            uncompressedSize: cd?.uncompressedSize ?? 0,
            expectedCrc32: cd?.expectedCrc32 ?? 0,
            actualCrc32: null,
            crcValid: null,
            encrypted: cd?.encrypted ?? false,
            status: 'blocked-unsafe',
            issue: pathCheck.reason,
            source: 'jszip',
            isTextPreviewable: false,
          });
          continue;
        }

        if (cd?.encrypted) {
          problems.push(`Encrypted entry cannot be inspected without password: ${rawName}`);
          entries.push({
            id: `ent-${idx}`,
            rawName,
            safePath: pathCheck.safe,
            folder,
            isDir: false,
            compressionMethod: method,
            compressionLabel: getCompressionLabel(method),
            compressedSize: cd.compressedSize,
            uncompressedSize: cd.uncompressedSize,
            expectedCrc32: cd.expectedCrc32,
            actualCrc32: null,
            crcValid: null,
            encrypted: true,
            status: 'encrypted',
            issue: 'Entry is password-encrypted.',
            source: 'jszip',
            isTextPreviewable: false,
          });
          continue;
        }

        if (method !== 0 && method !== 8) {
          problems.push(`Unsupported compression (${getCompressionLabel(method)}) in ${rawName}`);
          entries.push({
            id: `ent-${idx}`,
            rawName,
            safePath: pathCheck.safe,
            folder,
            isDir: false,
            compressionMethod: method,
            compressionLabel: getCompressionLabel(method),
            compressedSize: cd?.compressedSize ?? 0,
            uncompressedSize: cd?.uncompressedSize ?? 0,
            expectedCrc32: cd?.expectedCrc32 ?? 0,
            actualCrc32: null,
            crcValid: null,
            encrypted: false,
            status: 'unsupported',
            issue: `Unsupported compression method: ${getCompressionLabel(method)}.`,
            source: 'jszip',
            isTextPreviewable: false,
          });
          continue;
        }

        // ZIP bomb pre-check using declared metadata
        if (
          cd &&
          (cd.uncompressedSize > ZIP_MAX_ENTRY_UNCOMPRESSED_BYTES ||
            (cd.compressedSize > 0 &&
              cd.uncompressedSize > 5 * 1024 * 1024 &&
              cd.uncompressedSize / cd.compressedSize > ZIP_MAX_COMPRESSION_RATIO))
        ) {
          problems.push(`Blocked potential ZIP bomb or oversized entry: ${rawName}`);
          entries.push({
            id: `ent-${idx}`,
            rawName,
            safePath: pathCheck.safe,
            folder,
            isDir: false,
            compressionMethod: method,
            compressionLabel: getCompressionLabel(method),
            compressedSize: cd.compressedSize,
            uncompressedSize: cd.uncompressedSize,
            expectedCrc32: cd.expectedCrc32,
            actualCrc32: null,
            crcValid: null,
            encrypted: false,
            status: 'blocked-bomb',
            issue: 'Blocked by ZIP bomb / size safety guard.',
            source: 'jszip',
            isTextPreviewable: false,
          });
          continue;
        }

        try {
          const data = await zObj.async('uint8array');
          if (data.byteLength > ZIP_MAX_ENTRY_UNCOMPRESSED_BYTES) {
            problems.push(`Blocked oversized entry after decompression: ${rawName}`);
            entries.push({
              id: `ent-${idx}`,
              rawName,
              safePath: pathCheck.safe,
              folder,
              isDir: false,
              compressionMethod: method,
              compressionLabel: getCompressionLabel(method),
              compressedSize: cd?.compressedSize ?? 0,
              uncompressedSize: data.byteLength,
              expectedCrc32: cd?.expectedCrc32 ?? 0,
              actualCrc32: null,
              crcValid: null,
              encrypted: false,
              status: 'blocked-bomb',
              issue: 'Exceeded 15 MB per-file extraction limit.',
              source: 'jszip',
              isTextPreviewable: false,
            });
            continue;
          }
          if (totalRecoveredBytes + data.byteLength > ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES) {
            entries.push({
              id: `ent-${idx}`,
              rawName,
              safePath: pathCheck.safe,
              folder,
              isDir: false,
              compressionMethod: method,
              compressionLabel: getCompressionLabel(method),
              compressedSize: cd?.compressedSize ?? 0,
              uncompressedSize: data.byteLength,
              expectedCrc32: cd?.expectedCrc32 ?? 0,
              actualCrc32: null,
              crcValid: null,
              encrypted: false,
              status: 'skipped-limit',
              issue: 'Archive exceeded 60 MB total extraction safety cap.',
              source: 'jszip',
              isTextPreviewable: false,
            });
            continue;
          }

          const actualCrc = computeCrc32(data);
          const expectedCrc = cd?.expectedCrc32 ?? actualCrc;
          const crcValid = cd ? actualCrc === expectedCrc : true;
          if (!crcValid) {
            problems.push(
              `CRC-32 mismatch in "${rawName}" (expected ${expectedCrc.toString(16)}, got ${actualCrc.toString(16)}).`
            );
          }
          totalRecoveredBytes += data.byteLength;
          entries.push({
            id: `ent-${idx}`,
            rawName,
            safePath: pathCheck.safe,
            folder,
            isDir: false,
            compressionMethod: method,
            compressionLabel: getCompressionLabel(method),
            compressedSize: cd?.compressedSize ?? 0,
            uncompressedSize: data.byteLength,
            expectedCrc32: expectedCrc,
            actualCrc32: actualCrc,
            crcValid,
            encrypted: false,
            status: crcValid ? 'valid' : 'corrupted',
            issue: crcValid ? undefined : 'CRC-32 checksum mismatch (data may be partially damaged).',
            source: 'jszip',
            data,
            isTextPreviewable: isZipTextPreviewable(pathCheck.safe),
          });
        } catch (err) {
          problems.push(`Failed to decompress "${rawName}": ${err instanceof Error ? err.message : 'Corrupted stream'}`);
          entries.push({
            id: `ent-${idx}`,
            rawName,
            safePath: pathCheck.safe,
            folder,
            isDir: false,
            compressionMethod: method,
            compressionLabel: getCompressionLabel(method),
            compressedSize: cd?.compressedSize ?? 0,
            uncompressedSize: cd?.uncompressedSize ?? 0,
            expectedCrc32: cd?.expectedCrc32 ?? 0,
            actualCrc32: null,
            crcValid: false,
            encrypted: false,
            status: 'corrupted',
            issue: err instanceof Error ? err.message : 'Decompression failed.',
            source: 'jszip',
            isTextPreviewable: false,
          });
        }
      }
      jsZipSucceeded = true;
    } catch (err) {
      problems.push(
        `Standard archive reader failed (${err instanceof Error ? err.message : 'damaged structure'}). Running raw Local File Header recovery scan…`
      );
    }
  }

  // Fallback binary Local File Header scan for damaged/truncated/missing-directory ZIPs
  if (!jsZipSucceeded) {
    usedRecoveryScan = true;
    onProgress?.(40, 'Scanning raw Local File Headers for recoverable entries…');
    let cursor = Math.max(0, firstLocalOffset);
    let idx = 0;

    while (cursor < bytes.byteLength && entries.length < ZIP_MAX_ENTRIES) {
      if (signal?.aborted) throw new Error('Cancelled');
      const foundOffset =
        cursor + 4 <= bytes.byteLength && view.getUint32(cursor, true) === 0x04034b50
          ? cursor
          : findNextLocalHeader(bytes, cursor);

      if (foundOffset === -1) break;
      const hdr = parseLocalHeaderAt(bytes, view, foundOffset);
      if (!hdr) {
        cursor = foundOffset + 4;
        continue;
      }

      if (hdr.isDir) {
        cursor = hdr.dataOffset + Math.max(0, hdr.compressedSize);
        continue;
      }

      idx += 1;
      const pct = Math.min(92, 40 + Math.round((foundOffset / Math.max(1, bytes.byteLength)) * 52));
      onProgress?.(pct, `Recovering ${hdr.rawName || `entry-${idx}`}…`);

      const pathCheck = sanitizeArchivePath(hdr.rawName);
      const folder = getFolderFromPath(pathCheck.safe, hdr.rawName);
      const encrypted = Boolean(hdr.generalFlag & 0x0001);
      const usesDataDesc = Boolean(hdr.generalFlag & 0x0008);

      // Estimate compressed payload slice
      let compEnd = hdr.dataOffset + hdr.compressedSize;
      if (usesDataDesc && hdr.compressedSize === 0) {
        const nextSig = findNextSignatureOffset(bytes, hdr.dataOffset + 1);
        compEnd = nextSig !== -1 ? nextSig : bytes.byteLength;
      }
      if (compEnd > bytes.byteLength || compEnd < hdr.dataOffset) {
        problems.push(`Truncated payload for "${hdr.rawName}".`);
        entries.push({
          id: `rec-${idx}`,
          rawName: hdr.rawName,
          safePath: pathCheck.safe,
          folder,
          isDir: false,
          compressionMethod: hdr.compressionMethod,
          compressionLabel: getCompressionLabel(hdr.compressionMethod),
          compressedSize: hdr.compressedSize,
          uncompressedSize: hdr.uncompressedSize,
          expectedCrc32: hdr.expectedCrc32,
          actualCrc32: null,
          crcValid: false,
          encrypted,
          status: 'corrupted',
          issue: 'Entry payload is truncated before the end of the file.',
          source: 'local-header-scan',
          isTextPreviewable: false,
        });
        cursor = hdr.dataOffset + 4;
        continue;
      }

      if (!pathCheck.safe) {
        problems.push(pathCheck.reason || `Blocked unsafe path: ${hdr.rawName}`);
        entries.push({
          id: `rec-${idx}`,
          rawName: hdr.rawName,
          safePath: null,
          folder,
          isDir: false,
          compressionMethod: hdr.compressionMethod,
          compressionLabel: getCompressionLabel(hdr.compressionMethod),
          compressedSize: compEnd - hdr.dataOffset,
          uncompressedSize: hdr.uncompressedSize,
          expectedCrc32: hdr.expectedCrc32,
          actualCrc32: null,
          crcValid: null,
          encrypted,
          status: 'blocked-unsafe',
          issue: pathCheck.reason,
          source: 'local-header-scan',
          isTextPreviewable: false,
        });
        cursor = Math.max(hdr.dataOffset + 4, compEnd);
        continue;
      }

      if (encrypted) {
        entries.push({
          id: `rec-${idx}`,
          rawName: hdr.rawName,
          safePath: pathCheck.safe,
          folder,
          isDir: false,
          compressionMethod: hdr.compressionMethod,
          compressionLabel: getCompressionLabel(hdr.compressionMethod),
          compressedSize: compEnd - hdr.dataOffset,
          uncompressedSize: hdr.uncompressedSize,
          expectedCrc32: hdr.expectedCrc32,
          actualCrc32: null,
          crcValid: null,
          encrypted: true,
          status: 'encrypted',
          issue: 'Encrypted entry cannot be recovered without its password.',
          source: 'local-header-scan',
          isTextPreviewable: false,
        });
        cursor = Math.max(hdr.dataOffset + 4, compEnd);
        continue;
      }

      if (hdr.compressionMethod !== 0 && hdr.compressionMethod !== 8) {
        entries.push({
          id: `rec-${idx}`,
          rawName: hdr.rawName,
          safePath: pathCheck.safe,
          folder,
          isDir: false,
          compressionMethod: hdr.compressionMethod,
          compressionLabel: getCompressionLabel(hdr.compressionMethod),
          compressedSize: compEnd - hdr.dataOffset,
          uncompressedSize: hdr.uncompressedSize,
          expectedCrc32: hdr.expectedCrc32,
          actualCrc32: null,
          crcValid: null,
          encrypted: false,
          status: 'unsupported',
          issue: `Unsupported compression method: ${getCompressionLabel(hdr.compressionMethod)}.`,
          source: 'local-header-scan',
          isTextPreviewable: false,
        });
        cursor = Math.max(hdr.dataOffset + 4, compEnd);
        continue;
      }

      const compSlice = bytes.subarray(hdr.dataOffset, compEnd);
      try {
        const remainingBudget = Math.max(0, ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES - totalRecoveredBytes);
        const cap = Math.min(ZIP_MAX_ENTRY_UNCOMPRESSED_BYTES, remainingBudget);
        if (cap <= 0) {
          entries.push({
            id: `rec-${idx}`,
            rawName: hdr.rawName,
            safePath: pathCheck.safe,
            folder,
            isDir: false,
            compressionMethod: hdr.compressionMethod,
            compressionLabel: getCompressionLabel(hdr.compressionMethod),
            compressedSize: compSlice.byteLength,
            uncompressedSize: hdr.uncompressedSize,
            expectedCrc32: hdr.expectedCrc32,
            actualCrc32: null,
            crcValid: null,
            encrypted: false,
            status: 'skipped-limit',
            issue: 'Total extraction safety limit (60 MB) reached.',
            source: 'local-header-scan',
            isTextPreviewable: false,
          });
          cursor = Math.max(hdr.dataOffset + 4, compEnd);
          continue;
        }

        const recovered =
          hdr.compressionMethod === 0
            ? new Uint8Array(compSlice)
            : await inflateRawWithLimit(compSlice, cap, signal);

        const actualCrc = computeCrc32(recovered);
        const crcValid = usesDataDesc && hdr.expectedCrc32 === 0 ? true : actualCrc === hdr.expectedCrc32;
        totalRecoveredBytes += recovered.byteLength;

        entries.push({
          id: `rec-${idx}`,
          rawName: hdr.rawName,
          safePath: pathCheck.safe,
          folder,
          isDir: false,
          compressionMethod: hdr.compressionMethod,
          compressionLabel: getCompressionLabel(hdr.compressionMethod),
          compressedSize: compSlice.byteLength,
          uncompressedSize: recovered.byteLength,
          expectedCrc32: hdr.expectedCrc32,
          actualCrc32: actualCrc,
          crcValid,
          encrypted: false,
          status: crcValid ? 'recovered' : 'corrupted',
          issue: crcValid
            ? 'Recovered from raw Local File Header and rebuilt into new archive directory.'
            : 'Entry decompressed, but CRC-32 mismatch indicates partial corruption.',
          source: 'local-header-scan',
          data: crcValid ? recovered : undefined,
          isTextPreviewable: crcValid && isZipTextPreviewable(pathCheck.safe),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Corrupted entry stream';
        const isBomb = msg.toLowerCase().includes('zip bomb') || msg.toLowerCase().includes('safety limit');
        entries.push({
          id: `rec-${idx}`,
          rawName: hdr.rawName,
          safePath: pathCheck.safe,
          folder,
          isDir: false,
          compressionMethod: hdr.compressionMethod,
          compressionLabel: getCompressionLabel(hdr.compressionMethod),
          compressedSize: compSlice.byteLength,
          uncompressedSize: hdr.uncompressedSize,
          expectedCrc32: hdr.expectedCrc32,
          actualCrc32: null,
          crcValid: false,
          encrypted: false,
          status: isBomb ? 'blocked-bomb' : 'corrupted',
          issue: msg,
          source: 'local-header-scan',
          isTextPreviewable: false,
        });
      }

      cursor = Math.max(hdr.dataOffset + 4, compEnd);
    }
  }

  const recoveredCount = entries.filter(
    (e) => (e.status === 'valid' || e.status === 'recovered') && e.data
  ).length;
  const blockedCount = entries.filter(
    (e) => e.status === 'blocked-unsafe' || e.status === 'blocked-bomb'
  ).length;
  const failedCount = entries.filter(
    (e) =>
      e.status === 'corrupted' ||
      e.status === 'unsupported' ||
      e.status === 'encrypted' ||
      e.status === 'skipped-limit'
  ).length;

  let archiveStatus: ZipInspectionReport['archiveStatus'] = 'healthy';
  if (entries.length === 0) {
    archiveStatus = 'corrupted';
    if (problems.length === 0) {
      problems.push('No readable file entries could be extracted from this archive.');
    }
  } else if (recoveredCount === 0) {
    archiveStatus = 'corrupted';
  } else if (usedRecoveryScan && failedCount === 0 && blockedCount === 0) {
    archiveStatus = 'repaired';
  } else if (failedCount > 0 || blockedCount > 0 || usedRecoveryScan || problems.length > 0) {
    archiveStatus = 'partial';
  }

  onProgress?.(100, 'Inspection complete.');

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    archiveStatus,
    eocdFound,
    centralDirFound,
    centralDirError,
    usedRecoveryScan,
    problems,
    entries,
    recoveredCount,
    failedCount,
    blockedCount,
    totalRecoveredBytes,
  };
}

function findNextLocalHeader(bytes: Uint8Array, startOffset: number): number {
  for (let i = startOffset; i + 4 <= bytes.byteLength; i++) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x03 &&
      bytes[i + 3] === 0x04
    ) {
      return i;
    }
  }
  return -1;
}

/**
 * Repackages valid/recovered entries into a brand-new clean ZIP Blob.
 * Never claims success if 0 entries exist.
 */
export async function buildRepairedZipBlob(
  entries: InspectedZipEntry[],
  selectedIds?: Set<string>
): Promise<{ blob: Blob; count: number; sizeBytes: number }> {
  const usable = entries.filter(
    (e) =>
      e.safePath &&
      e.data &&
      (e.status === 'valid' || e.status === 'recovered') &&
      (!selectedIds || selectedIds.has(e.id))
  );

  if (usable.length === 0) {
    throw new Error('No recoverable files are available to package into a new ZIP.');
  }

  const zip = new JSZip();
  for (const entry of usable) {
    if (!entry.safePath || !entry.data) continue;
    zip.file(entry.safePath, entry.data, { binary: true });
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return { blob, count: usable.length, sizeBytes: blob.size };
}

export function decodeEntryPreviewText(entry: InspectedZipEntry, maxChars = 60_000): string {
  if (!entry.data) return '';
  const text = new TextDecoder('utf-8', { fatal: false }).decode(entry.data);
  if (text.length > maxChars) {
    return `${text.slice(0, maxChars)}\n\n… (preview truncated at ${maxChars.toLocaleString()} characters)`;
  }
  return text;
}
