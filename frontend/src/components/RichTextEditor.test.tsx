import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { RichTextEditor, renderRichText } from './RichTextEditor.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('RichTextEditor component', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('renders textarea with value in write mode by default', async () => {
    const handleChange = vi.fn();
    await act(async () => {
      root.render(<RichTextEditor id="test-editor" value="Initial text" onChange={handleChange} />);
    });

    const textarea = container.querySelector('#test-editor') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();
    expect(textarea.value).toBe('Initial text');
  });

  it('switches between write and preview tabs', async () => {
    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <RichTextEditor
          id="test-editor"
          value="# Heading 1&#10;**Bold text**"
          onChange={handleChange}
        />
      );
    });

    // Initially in write mode
    expect(container.querySelector('#test-editor')).not.toBeNull();
    expect(container.querySelector('[data-testid="rich-text-preview"]')).toBeNull();

    // Click preview tab
    const previewBtn = container.querySelector('button[aria-label="Preview tab"]') as HTMLButtonElement;
    await act(async () => {
      previewBtn.click();
    });

    // Preview mode active
    expect(container.querySelector('#test-editor')).toBeNull();
    const preview = container.querySelector('[data-testid="rich-text-preview"]');
    expect(preview).not.toBeNull();
    expect(preview?.querySelector('h2')?.textContent).toBe('Heading 1');
    expect(preview?.querySelector('strong')?.textContent).toBe('Bold text');

    // Switch back to write mode
    const writeBtn = container.querySelector('button[aria-label="Write tab"]') as HTMLButtonElement;
    await act(async () => {
      writeBtn.click();
    });
    expect(container.querySelector('#test-editor')).not.toBeNull();
  });

  it('applies bold formatting via toolbar button', async () => {
    let currentValue = 'Selected text';
    const handleChange = vi.fn((val: string) => {
      currentValue = val;
    });

    await act(async () => {
      root.render(<RichTextEditor id="test-editor" value={currentValue} onChange={handleChange} />);
    });

    const textarea = container.querySelector('#test-editor') as HTMLTextAreaElement;
    textarea.selectionStart = 0;
    textarea.selectionEnd = 8; // select 'Selected'

    const boldBtn = container.querySelector('button[aria-label="Format Bold"]') as HTMLButtonElement;
    await act(async () => {
      boldBtn.click();
    });

    expect(handleChange).toHaveBeenCalledWith('**Selected** text');
  });

  it('applies formatting via keyboard shortcut Ctrl+B', async () => {
    const handleChange = vi.fn();
    await act(async () => {
      root.render(<RichTextEditor id="test-editor" value="sample" onChange={handleChange} />);
    });

    const textarea = container.querySelector('#test-editor') as HTMLTextAreaElement;
    textarea.selectionStart = 0;
    textarea.selectionEnd = 6;

    await act(async () => {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true })
      );
    });

    expect(handleChange).toHaveBeenCalledWith('**sample**');
  });

  it('renders markdown elements correctly via renderRichText helper', async () => {
    // Empty text
    const emptyResult = renderRichText('');
    expect(emptyResult).toBeDefined();

    // Markdown text
    const markdown = `# H1 Title
## H2 Subtitle
### H3 Subheader
> Blockquote text
- Bullet item 1
- Bullet item 2
1. Numbered item
\`\`\`
const x = 1;
\`\`\`
Visit [Google](https://google.com) and check \`inline code\` and *italic* and ~~struck~~!
---
- [ ] Task incomplete
- [x] Task complete`;

    await act(async () => {
      root.render(<div>{renderRichText(markdown)}</div>);
    });

    expect(container.querySelector('h2')?.textContent).toBe('H1 Title');
    expect(container.querySelector('h3')?.textContent).toBe('H2 Subtitle');
    expect(container.querySelector('h4')?.textContent).toBe('H3 Subheader');
    expect(container.querySelector('blockquote')?.textContent).toBe('Blockquote text');
    expect(container.querySelector('code')?.textContent).toBe('const x = 1;');
    expect(container.querySelector('del')?.textContent).toBe('struck');
    expect(container.querySelector('hr')).not.toBeNull();

    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBe(2);
    expect((checkboxes[0] as HTMLInputElement).checked).toBe(false);
    expect((checkboxes[1] as HTMLInputElement).checked).toBe(true);
  });

  it('generates unique id attribute when id is omitted across multiple instances', async () => {
    await act(async () => {
      root.render(
        <div>
          <RichTextEditor value="Doc 1" onChange={vi.fn()} />
          <RichTextEditor value="Doc 2" onChange={vi.fn()} />
        </div>
      );
    });

    const textareas = container.querySelectorAll('textarea');
    expect(textareas.length).toBe(2);
    const id1 = textareas[0].getAttribute('id');
    const id2 = textareas[1].getAttribute('id');
    expect(id1).toBeTruthy();
    expect(id2).toBeTruthy();
    expect(id1).not.toBe(id2);
  });

  it('renders plain http and https URLs as clickable links in preview', async () => {
    await act(async () => {
      root.render(
        <RichTextEditor
          id="test-editor"
          value="Check https://example.com/docs?a=1&b=2#top and http://localhost:8000/status"
          onChange={vi.fn()}
          defaultTab="preview"
        />
      );
    });

    const preview = container.querySelector('[data-testid="rich-text-preview"]');
    expect(preview).not.toBeNull();
    const links = Array.from(preview!.querySelectorAll('a'));
    expect(links.length).toBe(2);
    expect(links[0].getAttribute('href')).toBe('https://example.com/docs?a=1&b=2#top');
    expect(links[0].textContent).toBe('https://example.com/docs?a=1&b=2#top');
    expect(links[0].getAttribute('target')).toBe('_blank');
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');

    expect(links[1].getAttribute('href')).toBe('http://localhost:8000/status');
    expect(links[1].textContent).toBe('http://localhost:8000/status');
  });

  it('strips trailing punctuation and unmatched parentheses from plain URLs while preserving balanced parentheses', async () => {
    const markdown = [
      'Visit https://example.com.',
      'See (https://example.org/guide), or <https://example.net/autolink>!',
      'Wiki: (https://en.wikipedia.org/wiki/Home_Assistant_(software)).',
      'Also www.example.com/path and not foo.www.bar.',
    ].join('\n');

    await act(async () => {
      root.render(<div>{renderRichText(markdown)}</div>);
    });

    const links = Array.from(container.querySelectorAll('a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      'https://example.com',
      'https://example.org/guide',
      'https://example.net/autolink',
      'https://en.wikipedia.org/wiki/Home_Assistant_(software)',
      'https://www.example.com/path',
    ]);
    expect(container.textContent).toContain('Visit https://example.com.');
    expect(container.textContent).toContain('See (https://example.org/guide), or https://example.net/autolink!');
    expect(container.textContent).toContain('Wiki: (https://en.wikipedia.org/wiki/Home_Assistant_(software)).');
    expect(container.textContent).toContain('not foo.www.bar.');
  });

  it('linkifies plain URLs inside bold, italic, strikethrough, headings, quotes, and lists', async () => {
    const markdown = [
      '## https://heading.example.com',
      '> https://quote.example.com',
      '- **https://bold.example.com**',
      '- *https://italic.example.com*',
      '- ~~https://strike.example.com~~',
    ].join('\n');

    await act(async () => {
      root.render(<div>{renderRichText(markdown)}</div>);
    });

    const links = Array.from(container.querySelectorAll('a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      'https://heading.example.com',
      'https://quote.example.com',
      'https://bold.example.com',
      'https://italic.example.com',
      'https://strike.example.com',
    ]);
    expect(container.querySelector('h3 a')?.getAttribute('href')).toBe('https://heading.example.com');
    expect(container.querySelector('blockquote a')?.getAttribute('href')).toBe('https://quote.example.com');
    expect(container.querySelector('strong a')?.getAttribute('href')).toBe('https://bold.example.com');
    expect(container.querySelector('em a')?.getAttribute('href')).toBe('https://italic.example.com');
    expect(container.querySelector('del a')?.getAttribute('href')).toBe('https://strike.example.com');
  });

  it('does not linkify URLs inside inline code, code blocks, or incomplete schemes, and avoids nested links', async () => {
    const markdown = [
      'Inline `https://inline-code.example.com` stays code.',
      '```',
      'https://code-block.example.com',
      '```',
      'Markdown [https://label.example.com](https://target.example.com) has single anchor.',
      'Incomplete https://... is plain text.',
    ].join('\n');

    await act(async () => {
      root.render(<div>{renderRichText(markdown)}</div>);
    });

    const links = Array.from(container.querySelectorAll('a'));
    expect(links.length).toBe(1);
    expect(links[0].getAttribute('href')).toBe('https://target.example.com');
    expect(links[0].textContent).toBe('https://label.example.com');
    expect(links[0].querySelectorAll('a').length).toBe(0);
    expect(container.querySelectorAll('code')[0].textContent).toBe('https://inline-code.example.com');
    expect(container.querySelectorAll('code')[1].textContent).toBe('https://code-block.example.com');
  });
});
