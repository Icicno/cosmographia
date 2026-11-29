import crypto from 'node:crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export type AllowedImageMime =
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/gif';

export type AllowedImageExtension = 'png' | 'jpg' | 'webp' | 'gif';

export interface DetectedImageType {
  mimeType: AllowedImageMime;
  extension: AllowedImageExtension;
}

export type UploadErrorCode =
  | 'NOT_CONFIGURED'
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT'
  | 'POLYGLOT_DETECTED'
  | 'MISMATCHED_METADATA'
  | 'UPLOAD_FAILED';

export class UploadError extends Error {
  readonly code: UploadErrorCode;
  readonly statusCode: number;

  constructor(code: UploadErrorCode, message: string, statusCode: number) {
    super(message);
    this.name = 'UploadError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface R2UploadConfig {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicBaseUrl: string | null;
}

export interface UploadMetadata {
  filename?: string;
  claimedMimeType?: string;
}

export interface PutObjectParams {
  bucket: string;
  key: string;
  body: Uint8Array;
  contentType: AllowedImageMime;
  cacheControl: string;
}

export type PutObjectFn = (
  config: R2UploadConfig,
  params: PutObjectParams
) => Promise<void>;

export interface UploadImageOptions extends UploadMetadata {
  env?: Record<string, string | undefined>;
  putObjectFn?: PutObjectFn;
  now?: Date;
  objectId?: string;
}

export interface UploadResult {
  url: string;
  key: string;
  mime_type: AllowedImageMime;
  size_bytes: number;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Read required Cloudflare R2 write credentials from environment variables.
 * Returns `null` when any required credential is missing so callers can return HTTP 501.
 */
export function getR2UploadConfig(
  env: Record<string, string | undefined> = process.env
): R2UploadConfig | null {
  const endpoint = env.R2_ENDPOINT?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = env.R2_BUCKET_NAME?.trim();

  if (!endpoint || !accessKeyId || !secretAccessKey || !bucketName) {
    return null;
  }

  const publicBaseRaw = env.NEXT_PUBLIC_R2_BASE_URL?.trim();
  const publicBaseUrl = publicBaseRaw ? trimTrailingSlash(publicBaseRaw) : null;

  return {
    endpoint: trimTrailingSlash(endpoint),
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicBaseUrl,
  };
}

export function isR2UploadConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return getR2UploadConfig(env) !== null;
}

/**
 * Inspect binary file header Magic Bytes.
 * Strictly allows ONLY PNG, JPEG, WebP, and GIF (rejecting SVG, HTML, text, etc.).
 */
export function detectImageMagicBytes(
  bytes: Uint8Array
): DetectedImageType | null {
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  // JPEG: FF D8 FF followed by a valid JPEG marker byte (>= 0xC0)
  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[3] >= 0xc0
  ) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  // GIF87a or GIF89a: 47 49 46 38 (37|39) 61
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return { mimeType: 'image/gif', extension: 'gif' };
  }

  // WebP: RIFF....WEBP (bytes 0..3 = "RIFF", bytes 8..11 = "WEBP")
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }

  return null;
}

const POLYGLOT_SIGNATURE_RE =
  /<script[\s>]|<svg[\s>]|<!doctype\s+html|<html[\s>]|<iframe[\s>]/i;

/**
 * Scan the leading header and trailing bytes of an image payload for embedded
 * HTML/SVG/script polyglot payloads (e.g. GIF89a<script>alert(1)</script>).
 */
export function containsPolyglotPayload(bytes: Uint8Array): boolean {
  const headSlice = bytes.subarray(0, Math.min(bytes.length, 2048));
  const headText = Buffer.from(headSlice).toString('latin1');
  if (POLYGLOT_SIGNATURE_RE.test(headText)) {
    return true;
  }

  if (bytes.length > 2048) {
    const tailStart = Math.max(2048, bytes.length - 512);
    const tailSlice = bytes.subarray(tailStart);
    const tailText = Buffer.from(tailSlice).toString('latin1');
    if (POLYGLOT_SIGNATURE_RE.test(tailText)) {
      return true;
    }
  }

  return false;
}

const EXTENSION_TO_MIME: Record<string, AllowedImageMime> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

const DANGEROUS_SEGMENT_RE = /\.(?:svg|svgz|html?|xhtml|xml|js|mjs|cjs)\./i;

function normalizeClaimedMime(mime: string): string {
  const lowered = mime.split(';')[0].trim().toLowerCase();
  if (lowered === 'image/jpg') return 'image/jpeg';
  return lowered;
}

/**
 * Validate binary size, Magic Bytes, polyglot absence, and metadata consistency.
 */
export function validateImageUpload(
  bytes: Uint8Array,
  metadata: UploadMetadata = {}
): DetectedImageType {
  if (bytes.byteLength === 0) {
    throw new UploadError('EMPTY_FILE', 'Uploaded file is empty', 400);
  }

  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new UploadError(
      'FILE_TOO_LARGE',
      `File exceeds maximum upload size of ${MAX_UPLOAD_BYTES} bytes (5 MB)`,
      413
    );
  }

  const detected = detectImageMagicBytes(bytes);
  if (!detected) {
    throw new UploadError(
      'UNSUPPORTED_FORMAT',
      'Unsupported file format: only PNG, JPEG, WebP, and GIF images are allowed',
      400
    );
  }

  if (containsPolyglotPayload(bytes)) {
    throw new UploadError(
      'POLYGLOT_DETECTED',
      'Rejected file containing embedded HTML/SVG/script markup',
      400
    );
  }

  if (metadata.claimedMimeType && metadata.claimedMimeType.trim() !== '') {
    const normalizedClaim = normalizeClaimedMime(metadata.claimedMimeType);
    if (normalizedClaim !== detected.mimeType) {
      throw new UploadError(
        'MISMATCHED_METADATA',
        `Claimed MIME type (${normalizedClaim}) does not match detected image format (${detected.mimeType})`,
        400
      );
    }
  }

  if (metadata.filename && metadata.filename.trim() !== '') {
    const baseName = metadata.filename.trim().split(/[\\/]/).pop() ?? '';
    if (DANGEROUS_SEGMENT_RE.test(baseName)) {
      throw new UploadError(
        'MISMATCHED_METADATA',
        'Filename contains disallowed executable or markup extension segment',
        400
      );
    }

    const lastDot = baseName.lastIndexOf('.');
    if (lastDot > 0 && lastDot < baseName.length - 1) {
      const ext = baseName.slice(lastDot + 1).toLowerCase();
      const expectedMime = EXTENSION_TO_MIME[ext];
      if (!expectedMime || expectedMime !== detected.mimeType) {
        throw new UploadError(
          'MISMATCHED_METADATA',
          `File extension (.${ext}) does not match detected image format (${detected.mimeType})`,
          400
        );
      }
    }
  }

  return detected;
}

export function buildUploadObjectKey(
  extension: AllowedImageExtension,
  now: Date = new Date(),
  objectId: string = crypto.randomUUID()
): string {
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `uploads/${year}/${month}/${objectId}.${extension}`;
}

export function buildPublicAssetUrl(
  config: R2UploadConfig,
  key: string
): string {
  const cleanKey = key.replace(/^\/+/, '');
  if (config.publicBaseUrl) {
    return `${config.publicBaseUrl}/${cleanKey}`;
  }
  return `${config.endpoint}/${config.bucketName}/${cleanKey}`;
}

const defaultPutObject: PutObjectFn = async (config, params) => {
  const client = new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: params.bucket,
        Key: params.key,
        Body: params.body,
        ContentType: params.contentType,
        CacheControl: params.cacheControl,
      })
    );
  } finally {
    client.destroy();
  }
};

/**
 * Validate an image buffer via Magic Bytes and upload it directly to Cloudflare R2.
 * Throws `UploadError('NOT_CONFIGURED', ..., 501)` when R2 write env vars are unset.
 */
export async function uploadImageToR2(
  bytes: Uint8Array,
  options: UploadImageOptions = {}
): Promise<UploadResult> {
  const config = getR2UploadConfig(options.env);
  if (!config) {
    throw new UploadError(
      'NOT_CONFIGURED',
      'R2 image upload is not configured on this server',
      501
    );
  }

  const detected = validateImageUpload(bytes, {
    filename: options.filename,
    claimedMimeType: options.claimedMimeType,
  });

  const key = buildUploadObjectKey(
    detected.extension,
    options.now,
    options.objectId
  );

  const putObjectFn = options.putObjectFn ?? defaultPutObject;

  try {
    await putObjectFn(config, {
      bucket: config.bucketName,
      key,
      body: bytes,
      contentType: detected.mimeType,
      cacheControl: 'public, max-age=31536000, immutable',
    });
  } catch (err) {
    if (err instanceof UploadError) throw err;
    throw new UploadError(
      'UPLOAD_FAILED',
      err instanceof Error ? err.message : 'Failed to upload image to R2',
      502
    );
  }

  return {
    url: buildPublicAssetUrl(config, key),
    key,
    mime_type: detected.mimeType,
    size_bytes: bytes.byteLength,
  };
}
