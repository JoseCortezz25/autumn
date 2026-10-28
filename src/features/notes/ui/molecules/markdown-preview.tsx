import Markdown, { defaultUrlTransform } from 'react-markdown';
import type { Components, UrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import './markdown-preview.css';

export interface MarkdownPreviewProps {
  content: string;
  /** Maps an image `src` to a loadable URL, or `null` to block it. */
  resolveImageSource: (src: string) => string | null;
  blockedImageLabel: (alt: string) => string;
  onOpenLink: (href: string) => void;
}

/**
 * Renders untrusted Markdown (GFM). Raw HTML is never rendered: react-markdown
 * escapes it unless a raw-HTML plugin is added, and none is.
 */
export function MarkdownPreview({
  content,
  resolveImageSource,
  blockedImageLabel,
  onOpenLink
}: MarkdownPreviewProps) {
  const urlTransform: UrlTransform = (url, key, node) => {
    if (key === 'src' && node.tagName === 'img') {
      return resolveImageSource(url) ?? '';
    }
    return defaultUrlTransform(url);
  };

  const components: Components = {
    a: ({ node: _node, href, children, ...rest }) => (
      <a
        {...rest}
        href={href}
        onClick={event => {
          event.preventDefault();
          if (href && !href.startsWith('#')) {
            onOpenLink(href);
          }
        }}
      >
        {children}
      </a>
    ),
    img: ({ node: _node, src, alt }) => {
      const altText = alt ?? '';
      if (typeof src !== 'string' || src.length === 0) {
        return (
          <span className="md-blocked-image">{blockedImageLabel(altText)}</span>
        );
      }
      return <img src={src} alt={altText} loading="lazy" decoding="async" />;
    }
  };

  return (
    <article className="markdown-preview">
      <Markdown
        remarkPlugins={[remarkGfm]}
        urlTransform={urlTransform}
        components={components}
        skipHtml
      >
        {content}
      </Markdown>
    </article>
  );
}
