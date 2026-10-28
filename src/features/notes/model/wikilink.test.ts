import { describe, expect, it } from 'vitest';
import {
  extractLinks,
  isLinkableTitle,
  normalizeLinkKey,
  rewriteLinks
} from './wikilink';
import vectorsJson from '../../../../docs/contracts/wikilink-vectors.json';

interface ExtractCase {
  name: string;
  content: string;
  links: { raw: string; target: string; alias: string | null }[];
}

interface RewriteCase {
  name: string;
  content: string;
  oldTitle: string;
  newTitle: string;
  expected: string;
}

interface Vectors {
  extract: ExtractCase[];
  normalize: { input: string; key: string }[];
  rewrite: RewriteCase[];
}

/** Same file the Rust core and the MCP server are tested against. */
const vectors: Vectors = vectorsJson;

describe('wiki-link grammar (shared vectors)', () => {
  it.each(vectors.extract.map(item => [item.name, item] as const))(
    'extract: %s',
    (_name, item) => {
      expect(
        extractLinks(item.content).map(link => ({
          raw: item.content.slice(link.from, link.to),
          target: link.target,
          alias: link.alias
        }))
      ).toEqual(item.links);
    }
  );

  it('normalizes keys like the core', () => {
    for (const item of vectors.normalize) {
      expect(normalizeLinkKey(item.input)).toBe(item.key);
    }
  });

  it.each(vectors.rewrite.map(item => [item.name, item] as const))(
    'rewrite: %s',
    (_name, item) => {
      expect(rewriteLinks(item.content, item.oldTitle, item.newTitle)).toBe(
        item.expected
      );
    }
  );

  it('reports UTF-16 offsets usable as editor positions', () => {
    const content = '🦀 [[ Old |a]]';
    const [link] = extractLinks(content);
    expect(link?.from).toBe(3);
    expect(content.slice(link?.targetFrom, link?.targetTo)).toBe(' Old ');
  });

  it('knows which titles can be link targets', () => {
    expect(isLinkableTitle('Plan #2')).toBe(true);
    expect(isLinkableTitle('A|B')).toBe(false);
  });
});
