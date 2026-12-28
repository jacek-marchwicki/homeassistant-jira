import React, { useState, useRef, useCallback, useId, useLayoutEffect } from 'react';
import {
  Bold,
  Italic,
  Heading,
  List,
  ListOrdered,
  Code,
  Quote,
  Link as LinkIcon,
  Eye,
  Pencil,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { t as translateImperative, useTranslation } from '../i18n/index.ts';

interface RichTextEditorProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  disabled?: boolean;
  className?: string;
  defaultTab?: 'write' | 'preview';
}

/**
 * Splits trailing prose punctuation and unmatched closing brackets from a raw URL
 * while preserving balanced parentheses/brackets inside the URL itself.
 */
function splitTrailingUrlPunctuation(rawUrl: string): { url: string; trailing: string } {
  let url = rawUrl;
  let trailing = '';

  while (url.length > 0) {
    const lastChar = url[url.length - 1];
    if (/[.,;:!?"']/.test(lastChar)) {
      trailing = lastChar + trailing;
      url = url.slice(0, -1);
      continue;
    }
    if (lastChar === ')') {
      const openCount = (url.match(/\(/g) || []).length;
      const closeCount = (url.match(/\)/g) || []).length;
      if (closeCount > openCount) {
        trailing = lastChar + trailing;
        url = url.slice(0, -1);
        continue;
      }
    }
    if (lastChar === ']') {
      const openCount = (url.match(/\[/g) || []).length;
      const closeCount = (url.match(/\]/g) || []).length;
      if (closeCount > openCount) {
        trailing = lastChar + trailing;
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }

  return { url, trailing };
}

/**
 * Renders a safe external or relative link element for rich text previews.
 */
function renderSafeLink(href: string, label: React.ReactNode, key: string): React.ReactNode {
  const trimmedHref = href.trim();
  const isSafe = /^https?:\/\//i.test(trimmedHref) || trimmedHref.startsWith('/');
  return (
    <a
      key={key}
      href={isSafe ? trimmedHref : '#'}
      target="_blank"
      rel="noopener noreferrer"
      className="text-[var(--jira-primary)] underline hover:opacity-80 break-words"
    >
      {label}
    </a>
  );
}

/**
 * Parses markdown text into formatted React elements safely without external dependencies.
 */
export function renderRichText(markdown: string): React.ReactNode {
  if (!markdown || !markdown.trim()) {
    return (
      <span className="text-[var(--jira-text-muted)] italic text-xs">
        {translateImperative('editor.emptyPreview')}
      </span>
    );
  }

  const lines = markdown.split('\n');
  const elements: React.ReactNode[] = [];
  let inCodeBlock = false;
  let codeBlockBuffer: string[] = [];
  let currentListItems: React.ReactNode[] = [];
  let listType: 'ul' | 'ol' | null = null;

  const flushList = () => {
    if (currentListItems.length > 0 && listType) {
      if (listType === 'ul') {
        elements.push(
          <ul key={`list-${elements.length}`} className="list-disc list-inside space-y-1 my-2 text-xs">
            {currentListItems}
          </ul>
        );
      } else {
        elements.push(
          <ol key={`list-${elements.length}`} className="list-decimal list-inside space-y-1 my-2 text-xs">
            {currentListItems}
          </ol>
        );
      }
      currentListItems = [];
      listType = null;
    }
  };

  const parseInline = (text: string, keyPrefix: string = 'inline'): React.ReactNode[] => {
    // Basic inline markdown: links, code, bold, italic, strikethrough, and plain autolinked URLs
    const parts: React.ReactNode[] = [];
    const tokenRegex =
      /(\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|~~([^~]+)~~|<(https?:\/\/[^\s<>"]+)>|(https?:\/\/[^\s<>"]+)|(www\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+[^\s<>"]*))/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = tokenRegex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push(text.slice(lastIndex, match.index));
      }

      const key = `${keyPrefix}-${match.index}`;

      if (match[2] && match[3]) {
        // Link [text](url)
        parts.push(renderSafeLink(match[3], match[2], key));
      } else if (match[4]) {
        // Inline code `code`
        parts.push(
          <code
            key={key}
            className="px-1.5 py-0.5 rounded font-mono text-2xs bg-[var(--jira-surface)] border border-[var(--jira-border)] text-pink-400"
          >
            {match[4]}
          </code>
        );
      } else if (match[5]) {
        // Bold **text**
        parts.push(
          <strong key={key} className="font-bold text-[var(--jira-text-primary)]">
            {parseInline(match[5], key)}
          </strong>
        );
      } else if (match[6]) {
        // Italic *text*
        parts.push(
          <em key={key} className="italic text-[var(--jira-text-primary)]">
            {parseInline(match[6], key)}
          </em>
        );
      } else if (match[7]) {
        // Strikethrough ~~text~~
        parts.push(
          <del key={key} className="line-through text-[var(--jira-text-secondary)]">
            {parseInline(match[7], key)}
          </del>
        );
      } else if (match[8] || match[9]) {
        // Angle-bracketed <https://...> or plain http(s):// URL
        const { url, trailing } = match[8]
          ? { url: match[8], trailing: '' }
          : splitTrailingUrlPunctuation(match[9]);
        if (/^https?:\/\/[a-zA-Z0-9\[]/i.test(url)) {
          parts.push(renderSafeLink(url, url, key));
          if (trailing) {
            parts.push(trailing);
          }
        } else {
          parts.push(match[0]);
        }
      } else if (match[10]) {
        // Plain www. URL (only when not preceded by identifier/domain/path characters)
        const precededByWordChar =
          match.index > 0 && /[a-zA-Z0-9._/-]/.test(text[match.index - 1]);
        if (precededByWordChar) {
          parts.push(match[0]);
        } else {
          const { url, trailing } = splitTrailingUrlPunctuation(match[10]);
          if (/^www\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+/i.test(url)) {
            parts.push(renderSafeLink(`https://${url}`, url, key));
            if (trailing) {
              parts.push(trailing);
            }
          } else {
            parts.push(match[0]);
          }
        }
      }

      lastIndex = tokenRegex.lastIndex;
    }

    if (lastIndex < text.length) {
      parts.push(text.slice(lastIndex));
    }

    return parts.length > 0 ? parts : [text];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Code block toggle (```)
    if (line.trim().startsWith('```')) {
      if (inCodeBlock) {
        elements.push(
          <pre
            key={`code-${i}`}
            className="p-3 my-2 rounded-lg bg-[var(--jira-surface)] border border-[var(--jira-border)] font-mono text-xs overflow-x-auto text-[var(--jira-text-primary)]"
          >
            <code>{codeBlockBuffer.join('\n')}</code>
          </pre>
        );
        codeBlockBuffer = [];
        inCodeBlock = false;
      } else {
        flushList();
        inCodeBlock = true;
      }
      continue;
    }

    if (inCodeBlock) {
      codeBlockBuffer.push(line);
      continue;
    }

    // Headings
    if (line.startsWith('### ')) {
      flushList();
      elements.push(
        <h4 key={`h3-${i}`} className="text-xs font-bold text-[var(--jira-text-primary)] mt-3 mb-1">
          {parseInline(line.slice(4))}
        </h4>
      );
      continue;
    }
    if (line.startsWith('## ')) {
      flushList();
      elements.push(
        <h3 key={`h2-${i}`} className="text-sm font-bold text-[var(--jira-text-primary)] mt-3 mb-1">
          {parseInline(line.slice(3))}
        </h3>
      );
      continue;
    }
    if (line.startsWith('# ')) {
      flushList();
      elements.push(
        <h2 key={`h1-${i}`} className="text-base font-bold text-[var(--jira-text-primary)] mt-3 mb-1">
          {parseInline(line.slice(2))}
        </h2>
      );
      continue;
    }

    // Horizontal Rule (--- or ***)
    if (line.trim() === '---' || line.trim() === '***' || line.trim() === '___') {
      flushList();
      elements.push(
        <hr key={`hr-${i}`} className="my-2.5 border-[var(--jira-border)]" />
      );
      continue;
    }

    // Blockquote
    if (line.startsWith('> ')) {
      flushList();
      elements.push(
        <blockquote
          key={`quote-${i}`}
          className="pl-3 my-2 border-l-2 border-[var(--jira-primary)] text-xs italic text-[var(--jira-text-secondary)]"
        >
          {parseInline(line.slice(2))}
        </blockquote>
      );
      continue;
    }

    // Unordered List (- or *)
    const ulMatch = /^(\s*)[-*]\s+(.+)$/.exec(line);
    if (ulMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      const itemText = ulMatch[2];
      const taskMatch = /^\[([ xX])\]\s*(.*)$/.exec(itemText);
      if (taskMatch) {
        const isChecked = taskMatch[1].toLowerCase() === 'x';
        currentListItems.push(
          <li key={`li-${i}`} className="list-none flex items-start gap-2 text-[var(--jira-text-primary)]">
            <input
              type="checkbox"
              readOnly
              checked={isChecked}
              className="mt-0.5 rounded border-[var(--jira-border)] accent-[var(--jira-primary)] cursor-default"
            />
            <span className={isChecked ? 'line-through text-[var(--jira-text-secondary)]' : ''}>
              {parseInline(taskMatch[2])}
            </span>
          </li>
        );
      } else {
        currentListItems.push(
          <li key={`li-${i}`} className="text-[var(--jira-text-primary)]">
            {parseInline(itemText)}
          </li>
        );
      }
      continue;
    }

    // Ordered List (1.)
    const olMatch = /^(\s*)\d+\.\s+(.+)$/.exec(line);
    if (olMatch) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      currentListItems.push(
        <li key={`li-${i}`} className="text-[var(--jira-text-primary)]">
          {parseInline(olMatch[2])}
        </li>
      );
      continue;
    }

    flushList();

    // Regular paragraph or empty line
    if (line.trim() === '') {
      elements.push(<div key={`empty-${i}`} className="h-2" />);
    } else {
      elements.push(
        <p key={`p-${i}`} className="text-xs text-[var(--jira-text-primary)] leading-relaxed">
          {parseInline(line)}
        </p>
      );
    }
  }

  flushList();

  if (inCodeBlock && codeBlockBuffer.length > 0) {
    elements.push(
      <pre
        key="code-final"
        className="p-3 my-2 rounded-lg bg-[var(--jira-surface)] border border-[var(--jira-border)] font-mono text-xs overflow-x-auto text-[var(--jira-text-primary)]"
      >
        <code>{codeBlockBuffer.join('\n')}</code>
      </pre>
    );
  }

  return <div className="space-y-1">{elements}</div>;
}

export function RichTextEditor({
  id,
  value,
  onChange,
  placeholder,
  rows = 3,
  disabled = false,
  className = '',
  defaultTab = 'write',
}: RichTextEditorProps) {
  const { t } = useTranslation();
  const resolvedPlaceholder = placeholder ?? t('editor.defaultPlaceholder');
  const generatedId = useId();
  const editorId = id || generatedId;
  const [activeTab, setActiveTab] = useState<'write' | 'preview'>(defaultTab);
  const [isExpanded, setIsExpanded] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || activeTab !== 'write') return;

    if (isExpanded) {
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.max(textarea.scrollHeight, 80)}px`;
    } else {
      textarea.style.height = '';
    }
  }, [isExpanded, activeTab, value]);

  const applyFormatting = useCallback(
    (prefix: string, suffix: string = '', defaultText: string = 'text') => {
      const textarea = textareaRef.current;
      if (!textarea) return;

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const text = textarea.value;
      const selected = text.substring(start, end);

      const replacement = selected ? `${prefix}${selected}${suffix}` : `${prefix}${defaultText}${suffix}`;
      const nextValue = text.substring(0, start) + replacement + text.substring(end);

      onChange(nextValue);

      // Restore cursor position after change
      setTimeout(() => {
        textarea.focus();
        const cursorStart = start + prefix.length;
        const cursorEnd = cursorStart + (selected ? selected.length : defaultText.length);
        textarea.setSelectionRange(cursorStart, cursorEnd);
      }, 0);
    },
    [onChange]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyFormatting('**', '**', t('editor.boldSample'));
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyFormatting('*', '*', t('editor.italicSample'));
    }
  };

  return (
    <div
      className={`w-full rounded-lg bg-[var(--jira-canvas)] border border-[var(--jira-border)] overflow-hidden focus-within:border-[var(--jira-primary)] transition-all ${className}`}
      data-testid="rich-text-editor"
    >
      {/* Editor Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1 px-2.5 py-1.5 border-b border-[var(--jira-border)] bg-[var(--jira-surface)]/50">
        {/* Write / Preview Tab Switcher */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('write')}
            className={`flex items-center gap-1 px-2 py-1 text-2xs font-semibold rounded transition-colors cursor-pointer ${
              activeTab === 'write'
                ? 'bg-[var(--jira-surface)] text-[var(--jira-primary)] shadow-2xs border border-[var(--jira-border)]'
                : 'text-[var(--jira-text-muted)] hover:text-[var(--jira-text-primary)]'
            }`}
            aria-label={t('editor.writeTabAria')}
          >
            <Pencil className="w-3 h-3" />
            <span>{t('editor.writeTab')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`flex items-center gap-1 px-2 py-1 text-2xs font-semibold rounded transition-colors cursor-pointer ${
              activeTab === 'preview'
                ? 'bg-[var(--jira-surface)] text-[var(--jira-primary)] shadow-2xs border border-[var(--jira-border)]'
                : 'text-[var(--jira-text-muted)] hover:text-[var(--jira-text-primary)]'
            }`}
            aria-label={t('editor.previewTabAria')}
          >
            <Eye className="w-3 h-3" />
            <span>{t('editor.previewTab')}</span>
          </button>
        </div>

        {/* Formatting Toolbar (Active only in Write mode) + Expand Toggle */}
        <div className="flex items-center gap-0.5 text-[var(--jira-text-muted)]">
          {activeTab === 'write' && (
            <>
              <button
                type="button"
                onClick={() => applyFormatting('**', '**', t('editor.boldSample'))}
                disabled={disabled}
                className="p-1 rounded hover:bg-[var(--jira-surface-hover)] hover:text-[var(--jira-text-primary)] transition-colors cursor-pointer disabled:opacity-40"
                title={t('editor.boldTitle')}
                aria-label={t('editor.boldAria')}
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyFormatting('*', '*', t('editor.italicSample'))}
                disabled={disabled}
                className="p-1 rounded hover:bg-[var(--jira-surface-hover)] hover:text-[var(--jira-text-primary)] transition-colors cursor-pointer disabled:opacity-40"
                title={t('editor.italicTitle')}
                aria-label={t('editor.italicAria')}
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyFormatting('### ', '', t('editor.headingSample'))}
                disabled={disabled}
                className="p-1 rounded hover:bg-[var(--jira-surface-hover)] hover:text-[var(--jira-text-primary)] transition-colors cursor-pointer disabled:opacity-40"
                title={t('editor.headingTitle')}
                aria-label={t('editor.headingAria')}
              >
                <Heading className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyFormatting('- ', '', t('editor.bulletListSample'))}
                disabled={disabled}
                className="p-1 rounded hover:bg-[var(--jira-surface-hover)] hover:text-[var(--jira-text-primary)] transition-colors cursor-pointer disabled:opacity-40"
                title={t('editor.bulletListTitle')}
                aria-label={t('editor.bulletListAria')}
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyFormatting('1. ', '', t('editor.numberedListSample'))}
                disabled={disabled}
                className="p-1 rounded hover:bg-[var(--jira-surface-hover)] hover:text-[var(--jira-text-primary)] transition-colors cursor-pointer disabled:opacity-40"
                title={t('editor.numberedListTitle')}
                aria-label={t('editor.numberedListAria')}
              >
                <ListOrdered className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyFormatting('`', '`', t('editor.codeSample'))}
                disabled={disabled}
                className="p-1 rounded hover:bg-[var(--jira-surface-hover)] hover:text-[var(--jira-text-primary)] transition-colors cursor-pointer disabled:opacity-40"
                title={t('editor.codeTitle')}
                aria-label={t('editor.codeAria')}
              >
                <Code className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyFormatting('> ', '', t('editor.quoteSample'))}
                disabled={disabled}
                className="p-1 rounded hover:bg-[var(--jira-surface-hover)] hover:text-[var(--jira-text-primary)] transition-colors cursor-pointer disabled:opacity-40"
                title={t('editor.quoteTitle')}
                aria-label={t('editor.quoteAria')}
              >
                <Quote className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => applyFormatting('[', '](https://example.com)', t('editor.linkSample'))}
                disabled={disabled}
                className="p-1 rounded hover:bg-[var(--jira-surface-hover)] hover:text-[var(--jira-text-primary)] transition-colors cursor-pointer disabled:opacity-40"
                title={t('editor.linkTitle')}
                aria-label={t('editor.linkAria')}
              >
                <LinkIcon className="w-3.5 h-3.5" />
              </button>
              <span className="w-px h-4 bg-[var(--jira-border)] mx-1" aria-hidden="true" />
            </>
          )}
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            data-testid="rich-text-expand-toggle"
            aria-pressed={isExpanded}
            aria-label={isExpanded ? t('editor.collapseAria') : t('editor.expandAria')}
            title={isExpanded ? t('editor.collapseTitle') : t('editor.expandTitle')}
            className={`p-1 rounded transition-colors cursor-pointer ${
              isExpanded
                ? 'bg-[var(--jira-surface)] text-[var(--jira-primary)] shadow-2xs border border-[var(--jira-border)]'
                : 'text-[var(--jira-text-muted)] hover:bg-[var(--jira-surface-hover)] hover:text-[var(--jira-text-primary)]'
            }`}
          >
            {isExpanded ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Editor Content Area */}
      {activeTab === 'write' ? (
        <textarea
          ref={textareaRef}
          id={editorId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={resolvedPlaceholder}
          rows={rows}
          disabled={disabled}
          className={`w-full px-3 py-2 text-sm leading-5 bg-transparent text-[var(--jira-text-primary)] placeholder-[var(--jira-text-muted)] focus:outline-none min-h-[80px] ${
            isExpanded ? 'resize-none overflow-hidden' : 'resize-y'
          }`}
        />
      ) : (
        <div
          className={`w-full p-3 text-sm min-h-[80px] bg-[var(--jira-canvas)] ${
            isExpanded ? '' : 'overflow-y-auto max-h-56'
          }`}
          data-testid="rich-text-preview"
        >
          {renderRichText(value)}
        </div>
      )}
    </div>
  );
}
