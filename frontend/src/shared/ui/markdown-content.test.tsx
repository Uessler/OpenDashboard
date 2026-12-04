import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import i18n from '@/locales/i18n';
import { MarkdownContent, sanitizeMarkdownUrl } from './markdown-content';

describe('MarkdownContent', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('pt-BR');
  });

  it('renders bold, GFM lists, code, blockquotes, and safe external links', () => {
    const md = [
      'Texto com **negrito importante** e `codigo`.',
      '',
      '- item um',
      '- item dois',
      '',
      '> citação curta',
      '',
      'Veja [documentação](https://example.com/doc) ou [suporte](mailto:suporte@example.com).',
    ].join('\n');

    const { container } = render(<MarkdownContent content={md} />);

    const strong = container.querySelector('strong');
    expect(strong).toHaveTextContent('negrito importante');
    expect(screen.getByText('codigo').tagName).toBe('CODE');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(container.querySelector('blockquote')).toHaveTextContent('citação curta');

    const docLink = screen.getByRole('link', { name: 'documentação' });
    expect(docLink).toHaveAttribute('href', 'https://example.com/doc');
    expect(docLink).toHaveAttribute('target', '_blank');
    expect(docLink).toHaveAttribute('rel', 'noopener noreferrer nofollow');

    const mailLink = screen.getByRole('link', { name: 'suporte' });
    expect(mailLink).toHaveAttribute('href', 'mailto:suporte@example.com');
    expect(mailLink).toHaveAttribute('target', '_blank');
    expect(mailLink).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it('renders raw HTML such as <script> and <img> as plain text without executing', () => {
    const md = '<script>alert(1)</script>\n\n<img src="x" onerror="window.__xss=1">';
    const { container } = render(<MarkdownContent content={md} />);

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    expect(
      screen.getByText(/<img src="x" onerror="window\.__xss=1">/),
    ).toBeInTheDocument();
  });

  it('prevents javascript: and data: protocols from becoming clickable links', () => {
    const md = [
      '[link perigoso](javascript:alert(1))',
      '',
      '[dados](data:text/html,<script>alert(1)</script>)',
    ].join('\n');

    render(<MarkdownContent content={md} />);

    expect(screen.queryByRole('link', { name: 'link perigoso' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'dados' })).toBeNull();
    expect(screen.getByText('link perigoso')).toBeInTheDocument();
    expect(screen.getByText('dados')).toBeInTheDocument();

    expect(sanitizeMarkdownUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeMarkdownUrl('  JAVASCRIPT:alert(1)')).toBeNull();
    expect(sanitizeMarkdownUrl('data:image/png;base64,abc')).toBeNull();
    expect(sanitizeMarkdownUrl('http://example.com')).toBe('http://example.com/');
    expect(sanitizeMarkdownUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(sanitizeMarkdownUrl('mailto:a@b.com')).toBe('mailto:a@b.com');
  });

  it('turns markdown images into safe links with alt text without rendering <img>', () => {
    const md = [
      '![diagrama de fluxo](https://example.com/pixel.png)',
      '',
      '![imagem bloqueada](javascript:alert(1))',
    ].join('\n');

    const { container } = render(<MarkdownContent content={md} />);

    expect(container.querySelector('img')).toBeNull();

    const imageLink = screen.getByRole('link', { name: 'diagrama de fluxo' });
    expect(imageLink).toHaveAttribute('href', 'https://example.com/pixel.png');
    expect(imageLink).toHaveAttribute('target', '_blank');
    expect(imageLink).toHaveAttribute('rel', 'noopener noreferrer nofollow');

    expect(screen.queryByRole('link', { name: 'imagem bloqueada' })).toBeNull();
    expect(screen.getByText('imagem bloqueada')).toBeInTheDocument();
  });
});
