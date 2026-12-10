import { describe, expect, it } from 'vitest';
import {
  decodeTextPreviewBytes,
  getAttachmentExtensionLabel,
  getAttachmentPreviewKind,
  getSafeMediaMimeType,
  MAX_TEXT_PREVIEW_BYTES,
} from './attachmentPreview';

describe('attachmentPreview', () => {
  describe('getAttachmentPreviewKind', () => {
    it('classifies only allowlisted image MIME types as image and blocks SVG/HEIC', () => {
      expect(
        getAttachmentPreviewKind({ fileName: 'a.png', contentType: 'image/png' }),
      ).toBe('image');
      expect(
        getAttachmentPreviewKind({
          fileName: 'b.jpg',
          contentType: 'IMAGE/JPEG; charset=binary',
        }),
      ).toBe('image');
      expect(
        getAttachmentPreviewKind({ fileName: 'c.gif', contentType: 'image/gif' }),
      ).toBe('image');
      expect(
        getAttachmentPreviewKind({ fileName: 'd.webp', contentType: 'image/webp' }),
      ).toBe('image');

      // SVG and HEIC must never be previewed as image or document
      expect(
        getAttachmentPreviewKind({ fileName: 'logo.svg', contentType: 'image/svg+xml' }),
      ).toBe('none');
      expect(
        getAttachmentPreviewKind({
          fileName: 'logo.svg',
          contentType: 'application/octet-stream',
        }),
      ).toBe('none');
      expect(
        getAttachmentPreviewKind({ fileName: 'photo.heic', contentType: 'image/heic' }),
      ).toBe('none');
      expect(getAttachmentPreviewKind({ fileName: 'photo.heic', contentType: '' })).toBe(
        'none',
      );

      // Do not promote png/jpg to image when server sends octet-stream or empty
      expect(
        getAttachmentPreviewKind({
          fileName: 'fake.png',
          contentType: 'application/octet-stream',
        }),
      ).toBe('none');
      expect(getAttachmentPreviewKind({ fileName: 'fake.jpg', contentType: '' })).toBe(
        'none',
      );
    });

    it('classifies pdf, video, and audio by contentType or extension fallback', () => {
      expect(
        getAttachmentPreviewKind({
          fileName: 'report.pdf',
          contentType: 'application/pdf',
        }),
      ).toBe('pdf');
      expect(
        getAttachmentPreviewKind({
          fileName: 'report.pdf',
          contentType: 'application/octet-stream',
        }),
      ).toBe('pdf');

      expect(
        getAttachmentPreviewKind({ fileName: 'clip.mp4', contentType: 'video/mp4' }),
      ).toBe('video');
      expect(getAttachmentPreviewKind({ fileName: 'clip.mov', contentType: '' })).toBe(
        'video',
      );
      expect(
        getAttachmentPreviewKind({
          fileName: 'clip.webm',
          contentType: 'video/webm; codecs=vp9',
        }),
      ).toBe('video');

      expect(
        getAttachmentPreviewKind({ fileName: 'voice.mp3', contentType: 'audio/mpeg' }),
      ).toBe('audio');
      expect(
        getAttachmentPreviewKind({
          fileName: 'voice.m4a',
          contentType: 'application/octet-stream',
        }),
      ).toBe('audio');
      expect(
        getAttachmentPreviewKind({ fileName: 'voice.ogg', contentType: 'audio/ogg' }),
      ).toBe('audio');
      expect(
        getAttachmentPreviewKind({ fileName: 'voice.wav', contentType: 'audio/wav' }),
      ).toBe('audio');
      expect(
        getAttachmentPreviewKind({ fileName: 'voice.webm', contentType: 'audio/webm' }),
      ).toBe('audio');
    });

    it('classifies text, HTML, and common source files as plain text', () => {
      expect(
        getAttachmentPreviewKind({
          fileName: 'notes.txt',
          contentType: 'text/plain; charset=utf-8',
        }),
      ).toBe('text');
      expect(
        getAttachmentPreviewKind({ fileName: 'page.html', contentType: 'text/html' }),
      ).toBe('text');
      expect(
        getAttachmentPreviewKind({
          fileName: 'data.json',
          contentType: 'application/json',
        }),
      ).toBe('text');

      for (const name of [
        'README.md',
        'table.csv',
        'app.log',
        'config.xml',
        'deploy.yaml',
        'App.tsx',
        'script.py',
        'Main.java',
        'query.sql',
        'styles.css',
        'index.html',
        'run.sh',
      ]) {
        expect(
          getAttachmentPreviewKind({
            fileName: name,
            contentType: 'application/octet-stream',
          }),
        ).toBe('text');
      }
    });

    it('returns none for unsupported binary formats', () => {
      expect(
        getAttachmentPreviewKind({
          fileName: 'archive.zip',
          contentType: 'application/zip',
        }),
      ).toBe('none');
      expect(
        getAttachmentPreviewKind({
          fileName: 'proposal.docx',
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
      ).toBe('none');
      expect(getAttachmentPreviewKind({ fileName: 'README', contentType: '' })).toBe(
        'none',
      );
    });
  });

  describe('getSafeMediaMimeType & getAttachmentExtensionLabel', () => {
    it('returns only allowlisted media MIME types', () => {
      expect(
        getSafeMediaMimeType({
          fileName: 'demo.mp4',
          contentType: 'application/octet-stream',
        }),
      ).toBe('video/mp4');
      expect(
        getSafeMediaMimeType({
          fileName: 'clip.mov',
          contentType: 'video/quicktime',
        }),
      ).toBe('video/quicktime');
      expect(
        getSafeMediaMimeType({
          fileName: 'note.m4a',
          contentType: 'audio/x-m4a',
        }),
      ).toBe('audio/mp4');
      expect(
        getSafeMediaMimeType({
          fileName: 'evil.html',
          contentType: 'text/html',
        }),
      ).toBeNull();
    });

    it('derives uppercase extension badge labels', () => {
      expect(getAttachmentExtensionLabel({ fileName: 'spec.pdf', contentType: '' })).toBe(
        'PDF',
      );
      expect(
        getAttachmentExtensionLabel({
          fileName: 'noext',
          contentType: 'application/pdf',
        }),
      ).toBe('PDF');
      expect(
        getAttachmentExtensionLabel({ fileName: 'noext', contentType: '' }),
      ).toBeNull();
    });
  });

  describe('decodeTextPreviewBytes', () => {
    it('decodes UTF-8 text accurately', () => {
      const bytes = new TextEncoder().encode('Olá, revisão técnica — 100%');
      const result = decodeTextPreviewBytes(bytes);
      expect(result).toEqual({
        text: 'Olá, revisão técnica — 100%',
        truncated: false,
        encoding: 'utf-8',
      });
    });

    it('falls back to windows-1252 when bytes are invalid UTF-8', () => {
      // "ação" in windows-1252: a (0x61), ç (0xe7), ã (0xe3), o (0x6f)
      const bytes = new Uint8Array([0x61, 0xe7, 0xe3, 0x6f]);
      const result = decodeTextPreviewBytes(bytes);
      expect(result).toEqual({
        text: 'ação',
        truncated: false,
        encoding: 'windows-1252',
      });
    });

    it('truncates payloads above 512 KB without breaking trailing multi-byte UTF-8', () => {
      const bytes = new Uint8Array(MAX_TEXT_PREVIEW_BYTES + 10);
      bytes.fill(0x61); // 'a'
      // Put a 2-byte UTF-8 char 'é' (0xc3 0xa9) straddling the 512 KB boundary
      bytes[MAX_TEXT_PREVIEW_BYTES - 1] = 0xc3;
      bytes[MAX_TEXT_PREVIEW_BYTES] = 0xa9;

      const result = decodeTextPreviewBytes(bytes);
      expect(result.truncated).toBe(true);
      expect(result.encoding).toBe('utf-8');
      expect(result.text.length).toBe(MAX_TEXT_PREVIEW_BYTES - 1);
    });
  });
});
