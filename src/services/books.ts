import JSZip from 'jszip';
import type { BookBlock, BookFormat } from '../types';

export interface ParsedBook {
  format: BookFormat;
  blocks: BookBlock[];
  cover?: string;
}

function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

function resolvePath(base: string, reference: string): string {
  const clean = reference.split('#')[0].split('?')[0];
  if (clean.startsWith('/')) return clean.slice(1);

  const parts = base ? base.split('/') : [];
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function mimeFor(path: string): string {
  const extension = path.split('.').pop()?.toLowerCase() ?? 'jpeg';
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'png') return 'image/png';
  if (extension === 'gif') return 'image/gif';
  if (extension === 'svg') return 'image/svg+xml';
  if (extension === 'webp') return 'image/webp';
  return 'image/jpeg';
}

const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre']);

async function parseXhtml(html: string, path: string, zip: JSZip): Promise<BookBlock[]> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = dirname(path);
  const blocks: BookBlock[] = [];

  const walk = async (node: Node): Promise<void> => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ type: 'text', text });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const element = node as Element;
    const tag = element.tagName.toLowerCase();

    if (tag === 'img') {
      const src = element.getAttribute('src');
      if (src) {
        const imagePath = resolvePath(base, src);
        const imageFile = zip.file(imagePath);
        if (imageFile) {
          const base64 = await imageFile.async('base64');
          blocks.push({ type: 'image', image: `data:${mimeFor(imagePath)};base64,${base64}` });
        }
      }
      return;
    }

    if (BLOCK_TAGS.has(tag) && !element.querySelector('img')) {
      const text = element.textContent?.replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ type: 'text', text });
      return;
    }

    for (const child of Array.from(element.childNodes)) {
      await walk(child);
    }
  };

  await walk(doc.body);
  return blocks;
}

export async function parseEpub(file: File): Promise<ParsedBook> {
  const zip = await JSZip.loadAsync(file);

  let opfPath = '';
  const container = zip.file('META-INF/container.xml');
  if (container) {
    const xml = await container.async('text');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    opfPath = doc.querySelector('rootfile')?.getAttribute('full-path') ?? '';
  }

  if (!opfPath) {
    const candidate = Object.keys(zip.files).find((name) => name.endsWith('.opf'));
    opfPath = candidate ?? '';
  }
  if (!opfPath) throw new Error('EPUB is missing its OPF package file.');

  const opfFile = zip.file(opfPath);
  if (!opfFile) throw new Error('Could not read the EPUB package file.');

  const opfXml = await opfFile.async('text');
  const opf = new DOMParser().parseFromString(opfXml, 'application/xml');
  const opfDirectory = dirname(opfPath);

  const manifest = new Map<string, string>();
  opf.querySelectorAll('manifest > item').forEach((item) => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    if (id && href) manifest.set(id, href);
  });

  const spine = Array.from(opf.querySelectorAll('spine > itemref'))
    .map((item) => item.getAttribute('idref'))
    .filter((value): value is string => Boolean(value));

  const documents =
    spine.length > 0
      ? spine.map((id) => manifest.get(id)).filter((value): value is string => Boolean(value))
      : Object.keys(zip.files).filter((name) => /\.x?html?$/i.test(name));

  const blocks: BookBlock[] = [];
  for (const href of documents) {
    const path = resolvePath(opfDirectory, href);
    const fileEntry = zip.file(path);
    if (!fileEntry) continue;
    const html = await fileEntry.async('text');
    blocks.push(...(await parseXhtml(html, path, zip)));
  }

  if (blocks.length === 0) throw new Error('No readable text found in this EPUB.');

  const cover = blocks.find((block) => block.type === 'image')?.image;
  return { format: 'epub', blocks, cover };
}

export async function parseTxt(file: File): Promise<ParsedBook> {
  const text = await file.text();
  const blocks: BookBlock[] = text
    .split(/\n{2,}|\r?\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((paragraph) => ({ type: 'text' as const, text: paragraph }));

  if (blocks.length === 0) throw new Error('This text file is empty.');

  return { format: 'txt', blocks };
}

export async function parseBookFile(file: File): Promise<ParsedBook> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'epub') return parseEpub(file);
  if (extension === 'txt') return parseTxt(file);
  throw new Error('Only .epub and .txt files are supported.');
}
