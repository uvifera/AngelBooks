import JSZip from 'jszip';
import type { BookBlock, BookFormat, TocEntry } from '../types';
import {
  buildVirtualToc,
  deriveTocFromHeadings,
  isLikelyHeading,
} from '../utils/bookContent';

export interface ParsedBook {
  format: BookFormat;
  blocks: BookBlock[];
  toc: TocEntry[];
  cover?: string;
}

function dirname(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

function resolvePath(base: string, reference: string): string {
  const clean = reference.split('#')[0].split('?')[0];
  if (!clean) return base;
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
const HEADING_TAG = /^h([1-6])$/;

interface ParsedXhtml {
  blocks: BookBlock[];
  /** Element id -> block index inside this document. */
  anchors: Map<string, number>;
}

async function parseXhtml(html: string, path: string, zip: JSZip): Promise<ParsedXhtml> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = dirname(path);
  const blocks: BookBlock[] = [];
  const anchors = new Map<string, number>();

  const walk = async (node: Node): Promise<void> => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent?.replace(/\s+/g, ' ').trim();
      if (text) blocks.push({ type: 'text', text });
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const element = node as Element;
    const tag = element.tagName.toLowerCase();
    const id = element.getAttribute('id');
    if (id) anchors.set(id, blocks.length);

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

    const headingMatch = HEADING_TAG.exec(tag);
    if (headingMatch && !element.querySelector('img')) {
      const text = element.textContent?.replace(/\s+/g, ' ').trim();
      if (text) {
        blocks.push({
          type: 'heading',
          text,
          level: Number(headingMatch[1]),
        });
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
  return { blocks, anchors };
}

interface ManifestItem {
  id: string;
  href: string;
  mediaType: string;
  properties: string;
}

function cleanTitle(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function resolveTocTarget(
  href: string,
  basePath: string,
  anchors: Map<string, number>,
  fileStarts: Map<string, number>
): number | undefined {
  const hashIndex = href.indexOf('#');
  const rawPath = hashIndex === -1 ? href : href.slice(0, hashIndex);
  const rawFragment = hashIndex === -1 ? '' : href.slice(hashIndex + 1);
  const path = rawPath ? resolvePath(basePath, rawPath) : basePath;

  if (rawFragment) {
    let fragment = rawFragment;
    try {
      fragment = decodeURIComponent(rawFragment);
    } catch {
      // Keep the raw fragment if it is not valid URI encoding.
    }
    const anchored = anchors.get(`${path}#${fragment}`) ?? anchors.get(`${path}#${rawFragment}`);
    if (anchored !== undefined) return anchored;
  }

  return fileStarts.get(path);
}

async function parseNavToc(
  zip: JSZip,
  navPath: string,
  anchors: Map<string, number>,
  fileStarts: Map<string, number>
): Promise<TocEntry[]> {
  const file = zip.file(navPath);
  if (!file) return [];

  const html = await file.async('text');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const navs = Array.from(doc.querySelectorAll('nav'));
  const nav =
    navs.find((item) => {
      const type = item.getAttribute('epub:type') ?? item.getAttribute('type') ?? '';
      const role = item.getAttribute('role') ?? '';
      return /(^|\s)toc(\s|$)/i.test(type) || role.toLowerCase() === 'doc-toc';
    }) ?? navs.find((item) => item.querySelector('a[href]'));

  if (!nav) return [];

  const base = dirname(navPath);
  const entries: TocEntry[] = [];

  for (const anchor of Array.from(nav.querySelectorAll('a[href]'))) {
    const title = cleanTitle(anchor.textContent);
    const href = anchor.getAttribute('href');
    if (!title || !href) continue;

    const blockIndex = resolveTocTarget(href, base, anchors, fileStarts);
    if (blockIndex === undefined) continue;

    let depth = 0;
    let parent = anchor.parentElement;
    while (parent && parent !== nav) {
      const tag = parent.tagName.toLowerCase();
      if (tag === 'ol' || tag === 'ul') depth += 1;
      parent = parent.parentElement;
    }

    entries.push({ title, blockIndex, level: Math.max(1, depth) });
  }

  return entries;
}

async function parseNcxToc(
  zip: JSZip,
  ncxPath: string,
  anchors: Map<string, number>,
  fileStarts: Map<string, number>
): Promise<TocEntry[]> {
  const file = zip.file(ncxPath);
  if (!file) return [];

  const xml = await file.async('text');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const base = dirname(ncxPath);
  const elements = Array.from(doc.getElementsByTagName('*'));
  const navPoints = elements.filter((element) => element.localName.toLowerCase() === 'navpoint');
  const entries: TocEntry[] = [];

  for (const point of navPoints) {
    const children = Array.from(point.children);
    const label = children.find((child) => child.localName.toLowerCase() === 'navlabel');
    const content = children.find((child) => child.localName.toLowerCase() === 'content');
    const textElement = label
      ? Array.from(label.getElementsByTagName('*')).find(
          (element) => element.localName.toLowerCase() === 'text'
        )
      : undefined;
    const title = cleanTitle(textElement?.textContent ?? label?.textContent);
    const src = content?.getAttribute('src');
    if (!title || !src) continue;

    const blockIndex = resolveTocTarget(src, base, anchors, fileStarts);
    if (blockIndex === undefined) continue;

    let level = 1;
    let parent = point.parentElement;
    while (parent) {
      if (parent.localName.toLowerCase() === 'navpoint') level += 1;
      parent = parent.parentElement;
    }

    entries.push({ title, blockIndex, level });
  }

  return entries;
}

function cleanToc(entries: TocEntry[], blockCount: number): TocEntry[] {
  const seen = new Set<string>();
  return entries
    .filter(
      (entry) =>
        Boolean(entry.title.trim()) &&
        Number.isInteger(entry.blockIndex) &&
        entry.blockIndex >= 0 &&
        entry.blockIndex < blockCount
    )
    .filter((entry) => {
      const key = `${entry.blockIndex}|${entry.title.trim().toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((entry) => ({
      title: cleanTitle(entry.title),
      blockIndex: entry.blockIndex,
      level: Math.min(Math.max(entry.level ?? 1, 1), 4),
    }))
    .sort((a, b) => a.blockIndex - b.blockIndex);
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

  const manifest = new Map<string, ManifestItem>();
  const manifestItems: ManifestItem[] = [];
  opf.querySelectorAll('manifest > item').forEach((item) => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    if (!id || !href) return;
    const entry: ManifestItem = {
      id,
      href,
      mediaType: item.getAttribute('media-type') ?? '',
      properties: item.getAttribute('properties') ?? '',
    };
    manifest.set(id, entry);
    manifestItems.push(entry);
  });

  const spineElement = opf.querySelector('spine');
  const spine = Array.from(opf.querySelectorAll('spine > itemref'))
    .map((item) => item.getAttribute('idref'))
    .filter((value): value is string => Boolean(value));

  const documents =
    spine.length > 0
      ? spine.map((id) => manifest.get(id)?.href).filter((value): value is string => Boolean(value))
      : Object.keys(zip.files).filter((name) => /\.x?html?$/i.test(name));

  const blocks: BookBlock[] = [];
  const anchors = new Map<string, number>();
  const fileStarts = new Map<string, number>();

  for (const href of documents) {
    const path = resolvePath(opfDirectory, href);
    const fileEntry = zip.file(path);
    if (!fileEntry) continue;
    const html = await fileEntry.async('text');
    const documentStart = blocks.length;
    fileStarts.set(path, documentStart);
    const parsed = await parseXhtml(html, path, zip);
    blocks.push(...parsed.blocks);
    for (const [id, index] of parsed.anchors) {
      anchors.set(`${path}#${id}`, documentStart + index);
    }
  }

  if (blocks.length === 0) throw new Error('No readable text found in this EPUB.');

  let toc: TocEntry[] = [];

  const navItem = manifestItems.find((item) =>
    item.properties.split(/\s+/).includes('nav')
  );
  if (navItem) {
    const navPath = resolvePath(opfDirectory, navItem.href);
    toc = await parseNavToc(zip, navPath, anchors, fileStarts);
  }

  if (toc.length === 0) {
    const tocId = spineElement?.getAttribute('toc') ?? '';
    const ncxItem =
      (tocId ? manifest.get(tocId) : undefined) ??
      manifestItems.find(
        (item) =>
          /dtbncx/i.test(item.mediaType) || item.href.toLowerCase().endsWith('.ncx')
      );
    if (ncxItem) {
      const ncxPath = resolvePath(opfDirectory, ncxItem.href);
      toc = await parseNcxToc(zip, ncxPath, anchors, fileStarts);
    }
  }

  toc = cleanToc(toc, blocks.length);
  if (toc.length === 0) {
    const headingToc = deriveTocFromHeadings(blocks);
    toc = headingToc.length > 0 ? headingToc : buildVirtualToc(blocks);
  }

  const cover = blocks.find((block) => block.type === 'image')?.image;
  return { format: 'epub', blocks, toc, cover };
}

export async function parseTxt(file: File): Promise<ParsedBook> {
  const text = await file.text();
  const blocks: BookBlock[] = [];
  const toc: TocEntry[] = [];

  const paragraphs = text
    .split(/\n{2,}|\r?\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  for (const paragraph of paragraphs) {
    if (isLikelyHeading(paragraph)) {
      toc.push({ title: paragraph, blockIndex: blocks.length, level: 1 });
      blocks.push({ type: 'heading', text: paragraph, level: 1 });
    } else {
      blocks.push({ type: 'text', text: paragraph });
    }
  }

  if (blocks.length === 0) throw new Error('This text file is empty.');

  const finalToc = toc.length > 0 ? cleanToc(toc, blocks.length) : buildVirtualToc(blocks);
  return { format: 'txt', blocks, toc: finalToc };
}

export async function parseBookFile(file: File): Promise<ParsedBook> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'epub') return parseEpub(file);
  if (extension === 'txt') return parseTxt(file);
  throw new Error('Only .epub and .txt files are supported.');
}
