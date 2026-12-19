import React from 'react';

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={key} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={key} className="px-1 py-0.5 bg-slate-100 text-slate-800 font-mono text-[0.9em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

export const SafeMarkdown: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listType: 'ul' | 'ol' | null = null;

  const flushList = (keyIdx: number) => {
    if (!listType || listItems.length === 0) return;
    const Tag = listType;
    blocks.push(
      <Tag
        key={`list-${keyIdx}`}
        className={`space-y-1 pl-4 my-1.5 ${listType === 'ul' ? 'list-disc' : 'list-decimal'}`}
      >
        {listItems.map((item, i) => (
          <li key={i} className="leading-relaxed">
            {renderInline(item, `li-${keyIdx}-${i}`)}
          </li>
        ))}
      </Tag>,
    );
    listItems = [];
    listType = null;
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }
    const ulMatch = line.match(/^[-*]\s+(.+)/);
    const olMatch = line.match(/^\d+\.\s+(.+)/);
    if (ulMatch) {
      if (listType !== 'ul') flushList(idx);
      listType = 'ul';
      listItems.push(ulMatch[1]);
      return;
    }
    if (olMatch) {
      if (listType !== 'ol') flushList(idx);
      listType = 'ol';
      listItems.push(olMatch[1]);
      return;
    }
    flushList(idx);
    if (line.startsWith('### ')) {
      blocks.push(
        <h4 key={`h4-${idx}`} className="font-semibold text-slate-900 mt-2.5 mb-1">
          {renderInline(line.slice(4), `h4i-${idx}`)}
        </h4>,
      );
    } else if (line.startsWith('## ')) {
      blocks.push(
        <h3 key={`h3-${idx}`} className="font-semibold text-slate-900 text-sm mt-3 mb-1">
          {renderInline(line.slice(3), `h3i-${idx}`)}
        </h3>,
      );
    } else {
      blocks.push(
        <p key={`p-${idx}`} className="leading-relaxed my-1.5">
          {renderInline(line, `pi-${idx}`)}
        </p>,
      );
    }
  });

  flushList(lines.length);

  return <div className={className ?? 'text-xs text-slate-700'}>{blocks}</div>;
};
