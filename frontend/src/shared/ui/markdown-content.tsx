import type { Components } from 'react-markdown';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/utils';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export function sanitizeMarkdownUrl(rawUrl?: string): string | null {
  if (!rawUrl) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

interface MarkdownContentProps {
  content: string;
  className?: string;
}

export function MarkdownContent({ content, className }: MarkdownContentProps) {
  const { t } = useTranslation();

  const components: Components = {
    h1: ({ children }) => (
      <p className="text-foreground mt-3 mb-1.5 text-sm font-semibold tracking-tight first:mt-0">
        {children}
      </p>
    ),
    h2: ({ children }) => (
      <p className="text-foreground mt-3 mb-1.5 text-sm font-semibold first:mt-0">
        {children}
      </p>
    ),
    h3: ({ children }) => (
      <p className="text-foreground mt-2.5 mb-1 text-xs font-semibold tracking-wide uppercase first:mt-0">
        {children}
      </p>
    ),
    h4: ({ children }) => (
      <p className="text-foreground mt-2 mb-1 text-xs font-semibold first:mt-0">
        {children}
      </p>
    ),
    h5: ({ children }) => (
      <p className="text-foreground mt-2 mb-1 text-xs font-medium first:mt-0">
        {children}
      </p>
    ),
    h6: ({ children }) => (
      <p className="text-muted-foreground mt-2 mb-1 text-xs font-medium first:mt-0">
        {children}
      </p>
    ),
    p: ({ children }) => (
      <p className="my-1.5 leading-relaxed first:mt-0 last:mb-0">{children}</p>
    ),
    ul: ({ children }) => (
      <ul className="my-1.5 list-disc space-y-1 pl-5 first:mt-0 last:mb-0">{children}</ul>
    ),
    ol: ({ children }) => (
      <ol className="my-1.5 list-decimal space-y-1 pl-5 first:mt-0 last:mb-0">
        {children}
      </ol>
    ),
    li: ({ children }) => <li className="leading-relaxed">{children}</li>,
    blockquote: ({ children }) => (
      <blockquote className="border-border text-muted-foreground my-2 border-l-2 pl-3 italic first:mt-0 last:mb-0">
        {children}
      </blockquote>
    ),
    hr: () => <hr className="border-border my-3" />,
    pre: ({ children }) => (
      <pre className="border-border bg-muted/60 my-2 overflow-x-auto rounded-md border p-3 font-mono text-xs leading-relaxed first:mt-0 last:mb-0">
        {children}
      </pre>
    ),
    code: ({ className: codeClassName, children }) => {
      const isBlock = Boolean(codeClassName?.startsWith('language-'));
      if (isBlock) {
        return <code className={cn('font-mono text-xs', codeClassName)}>{children}</code>;
      }
      return (
        <code className="bg-muted text-foreground rounded px-1 py-0.5 font-mono text-xs">
          {children}
        </code>
      );
    },
    table: ({ children }) => (
      <div className="my-2 w-full overflow-x-auto first:mt-0 last:mb-0">
        <table className="border-border w-full border-collapse text-xs">{children}</table>
      </div>
    ),
    thead: ({ children }) => <thead className="bg-muted/50">{children}</thead>,
    th: ({ children }) => (
      <th className="border-border text-foreground border px-2.5 py-1.5 text-left font-medium">
        {children}
      </th>
    ),
    td: ({ children }) => (
      <td className="border-border border px-2.5 py-1.5 align-top">{children}</td>
    ),
    a: ({ href, children }) => {
      const safeHref = sanitizeMarkdownUrl(href);
      if (!safeHref) {
        return <span>{children}</span>;
      }
      return (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="text-primary hover:text-primary/80 focus-visible:ring-ring rounded-xs underline underline-offset-2 focus-visible:ring-2 focus-visible:outline-none"
        >
          {children}
        </a>
      );
    },
    img: ({ src, alt }) => {
      const safeSrc = sanitizeMarkdownUrl(src);
      const label = alt?.trim() || safeSrc || t('markdown.imageFallback');
      if (!safeSrc) {
        return <span>{label}</span>;
      }
      return (
        <a
          href={safeSrc}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="text-primary hover:text-primary/80 focus-visible:ring-ring rounded-xs underline underline-offset-2 focus-visible:ring-2 focus-visible:outline-none"
        >
          {label}
        </a>
      );
    },
    input: ({ type, checked }) => {
      if (type === 'checkbox') {
        return (
          <input
            type="checkbox"
            checked={Boolean(checked)}
            disabled
            readOnly
            tabIndex={-1}
            aria-label={checked ? t('markdown.taskChecked') : t('markdown.taskUnchecked')}
            className="border-input accent-primary mr-1.5 align-middle"
          />
        );
      }
      return null;
    },
  };

  return (
    <div
      className={cn(
        'text-foreground text-sm leading-relaxed break-words [&_pre_code]:bg-transparent [&_pre_code]:p-0',
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => sanitizeMarkdownUrl(url) ?? ''}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
