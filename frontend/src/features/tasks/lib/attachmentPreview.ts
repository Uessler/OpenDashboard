export type AttachmentPreviewKind = 'image' | 'pdf' | 'video' | 'audio' | 'text' | 'none';

export interface AttachmentPreviewInput {
  fileName: string;
  contentType?: string | null;
}

export const MAX_TEXT_PREVIEW_BYTES = 512 * 1024;

const IMAGE_MIME_ALLOWLIST = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

const VIDEO_MIME_MAP: Record<string, string> = {
  'video/mp4': 'video/mp4',
  'video/webm': 'video/webm',
  'video/quicktime': 'video/quicktime',
};

const AUDIO_MIME_MAP: Record<string, string> = {
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/mp4': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/ogg': 'audio/ogg',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/webm': 'audio/webm',
};

const TEXT_MIME_ALLOWLIST = new Set([
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/javascript',
  'application/ecmascript',
  'application/x-javascript',
  'application/typescript',
  'application/x-typescript',
  'application/x-sh',
  'application/x-shellscript',
  'application/yaml',
  'application/x-yaml',
  'application/toml',
  'application/sql',
  'application/csv',
  'application/graphql',
  'application/xhtml+xml',
]);

const VIDEO_EXT_MIME_MAP: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

const AUDIO_EXT_MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  wav: 'audio/wav',
};

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'tsv',
  'json',
  'jsonc',
  'jsonl',
  'log',
  'xml',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'env',
  'properties',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'py',
  'pyw',
  'java',
  'kt',
  'kts',
  'groovy',
  'gradle',
  'scala',
  'go',
  'rs',
  'c',
  'h',
  'cpp',
  'hpp',
  'cc',
  'cs',
  'rb',
  'php',
  'swift',
  'dart',
  'sql',
  'css',
  'scss',
  'sass',
  'less',
  'html',
  'htm',
  'sh',
  'bash',
  'zsh',
  'fish',
  'ps1',
  'bat',
  'cmd',
  'dockerfile',
  'makefile',
  'graphql',
  'gql',
  'proto',
  'tf',
  'hcl',
  'vue',
  'svelte',
  'diff',
  'patch',
  'gitignore',
  'editorconfig',
]);

const MIME_TO_BADGE: Record<string, string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPG',
  'image/gif': 'GIF',
  'image/webp': 'WEBP',
  'application/pdf': 'PDF',
  'video/mp4': 'MP4',
  'video/webm': 'WEBM',
  'video/quicktime': 'MOV',
  'audio/mpeg': 'MP3',
  'audio/mp3': 'MP3',
  'audio/mp4': 'M4A',
  'audio/x-m4a': 'M4A',
  'audio/m4a': 'M4A',
  'audio/ogg': 'OGG',
  'audio/wav': 'WAV',
  'audio/x-wav': 'WAV',
  'audio/wave': 'WAV',
  'audio/webm': 'WEBM',
  'text/plain': 'TXT',
  'text/markdown': 'MD',
  'text/csv': 'CSV',
  'application/json': 'JSON',
  'text/html': 'HTML',
  'text/css': 'CSS',
  'text/xml': 'XML',
  'application/xml': 'XML',
};

export function normalizeContentType(contentType?: string | null): string {
  if (!contentType) {
    return '';
  }
  const semiIndex = contentType.indexOf(';');
  const bare = semiIndex >= 0 ? contentType.slice(0, semiIndex) : contentType;
  return bare.trim().toLowerCase();
}

export function getFileExtension(fileName: string): string {
  const trimmed = fileName.trim();
  const lastSlash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  const baseName = lastSlash >= 0 ? trimmed.slice(lastSlash + 1) : trimmed;
  const lastDot = baseName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === baseName.length - 1) {
    return '';
  }
  return baseName.slice(lastDot + 1).toLowerCase();
}

export function getAttachmentExtensionLabel(
  attachment: AttachmentPreviewInput,
): string | null {
  const ext = getFileExtension(attachment.fileName);
  if (ext) {
    return ext.slice(0, 6).toUpperCase();
  }
  const mime = normalizeContentType(attachment.contentType);
  if (mime && MIME_TO_BADGE[mime]) {
    return MIME_TO_BADGE[mime];
  }
  return null;
}

export function getAttachmentPreviewKind(
  attachment: AttachmentPreviewInput,
): AttachmentPreviewKind {
  const mime = normalizeContentType(attachment.contentType);

  if (mime && mime !== 'application/octet-stream') {
    if (IMAGE_MIME_ALLOWLIST.has(mime)) {
      return 'image';
    }
    if (mime === 'image/svg+xml' || mime === 'image/heic' || mime === 'image/heif') {
      return 'none';
    }
    if (mime === 'application/pdf') {
      return 'pdf';
    }
    if (VIDEO_MIME_MAP[mime]) {
      return 'video';
    }
    if (AUDIO_MIME_MAP[mime]) {
      return 'audio';
    }
    if (mime.startsWith('text/') || TEXT_MIME_ALLOWLIST.has(mime)) {
      return 'text';
    }
    return 'none';
  }

  const ext = getFileExtension(attachment.fileName);
  if (!ext || ext === 'svg' || ext === 'heic' || ext === 'heif') {
    return 'none';
  }
  if (ext === 'pdf') {
    return 'pdf';
  }
  if (VIDEO_EXT_MIME_MAP[ext]) {
    return 'video';
  }
  if (AUDIO_EXT_MIME_MAP[ext]) {
    return 'audio';
  }
  if (TEXT_EXTENSIONS.has(ext)) {
    return 'text';
  }
  return 'none';
}

export function getSafeMediaMimeType(attachment: AttachmentPreviewInput): string | null {
  const mime = normalizeContentType(attachment.contentType);
  if (mime && mime !== 'application/octet-stream') {
    if (VIDEO_MIME_MAP[mime]) {
      return VIDEO_MIME_MAP[mime];
    }
    if (AUDIO_MIME_MAP[mime]) {
      return AUDIO_MIME_MAP[mime];
    }
    return null;
  }

  const ext = getFileExtension(attachment.fileName);
  return VIDEO_EXT_MIME_MAP[ext] ?? AUDIO_EXT_MIME_MAP[ext] ?? null;
}

function trimTrailingIncompleteUtf8(bytes: Uint8Array): Uint8Array {
  const len = bytes.length;
  if (len === 0) {
    return bytes;
  }

  // Inspect at most the last 3 bytes to see if a multi-byte UTF-8 sequence was cut mid-character.
  let start = len - 1;
  let continuations = 0;
  while (start >= 0 && continuations < 3 && ((bytes[start] ?? 0) & 0xc0) === 0x80) {
    start -= 1;
    continuations += 1;
  }

  if (start < 0) {
    return bytes;
  }

  const lead = bytes[start] ?? 0;
  let expectedLength = 1;
  if ((lead & 0xe0) === 0xc0) {
    expectedLength = 2;
  } else if ((lead & 0xf0) === 0xe0) {
    expectedLength = 3;
  } else if ((lead & 0xf8) === 0xf0) {
    expectedLength = 4;
  }

  const actualLength = len - start;
  if (expectedLength > 1 && actualLength < expectedLength) {
    return bytes.subarray(0, start);
  }
  return bytes;
}

export interface DecodedTextPreview {
  text: string;
  truncated: boolean;
  encoding: 'utf-8' | 'windows-1252';
}

export function decodeTextPreviewBytes(
  bytes: Uint8Array,
  totalBytes?: number,
): DecodedTextPreview {
  const truncated =
    bytes.byteLength > MAX_TEXT_PREVIEW_BYTES ||
    (totalBytes !== undefined && totalBytes > MAX_TEXT_PREVIEW_BYTES);
  const rawSlice =
    bytes.byteLength > MAX_TEXT_PREVIEW_BYTES
      ? bytes.subarray(0, MAX_TEXT_PREVIEW_BYTES)
      : bytes;
  const utf8Candidate = truncated ? trimTrailingIncompleteUtf8(rawSlice) : rawSlice;

  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return {
      text: decoder.decode(utf8Candidate),
      truncated,
      encoding: 'utf-8',
    };
  } catch {
    const fallbackDecoder = new TextDecoder('windows-1252');
    return {
      text: fallbackDecoder.decode(rawSlice),
      truncated,
      encoding: 'windows-1252',
    };
  }
}
