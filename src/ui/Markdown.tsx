/* Minimal Markdown renderer for snapshots: headings, bullets, numbered lists,
 * checkboxes, code fences, paragraphs, **bold**, _italic_ and `code`.
 * Builds React elements (no innerHTML), so model output can't inject markup. */

import type { ReactNode } from 'react';

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|(?<![\w*])_[^_]+_(?![\w*])|(?<![\w*])\*[^*]+\*(?![\w*]))/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${key}-${i++}`;
    if (tok.startsWith('**')) out.push(<strong key={k} className="font-semibold text-ink">{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith('`')) out.push(<code key={k} className="rounded bg-line/10 px-1 text-[0.92em]">{tok.slice(1, -1)}</code>);
    else out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    last = m.index! + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: ReactNode[] } | null = null;
  let para: string[] = [];
  let code: string[] | null = null;
  let n = 0;

  const flushPara = () => {
    if (para.length) blocks.push(<p key={n++} className="text-xs leading-5 text-ink-2">{inline(para.join(' '), `p${n}`)}</p>);
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const cls = 'space-y-0.5 pl-4 text-xs leading-5 text-ink-2';
    blocks.push(list.ordered ? <ol key={n++} className={`list-decimal ${cls}`}>{list.items}</ol> : <ul key={n++} className={`list-disc ${cls}`}>{list.items}</ul>);
    list = null;
  };

  for (const raw of lines) {
    if (code) {
      if (raw.trim().startsWith('```')) {
        blocks.push(<pre key={n++} className="cu-scroll overflow-x-auto rounded-lg bg-line/5 p-2 text-2xs leading-4 text-ink-2">{code.join('\n')}</pre>);
        code = null;
      } else code.push(raw);
      continue;
    }
    const line = raw.trimEnd();
    if (line.trim().startsWith('```')) {
      flushPara();
      flushList();
      code = [];
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flushPara();
      flushList();
      const lvl = h[1].length;
      blocks.push(
        lvl === 1 ? (
          <h2 key={n++} className="text-base font-semibold text-ink">{inline(h[2], `h${n}`)}</h2>
        ) : (
          <h3 key={n++} className="pt-1 text-sm font-semibold text-ink">{inline(h[2], `h${n}`)}</h3>
        ),
      );
      continue;
    }
    const li = /^\s*(?:([-*+])|(\d+)[.)])\s+(?:\[( |x|X)\]\s+)?(.*)$/.exec(line);
    if (li) {
      flushPara();
      const ordered = Boolean(li[2]);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      const box = li[3] !== undefined ? (li[3] === ' ' ? '☐ ' : '☑ ') : '';
      list.items.push(<li key={list.items.length}>{box}{inline(li[4], `li${n}-${list.items.length}`)}</li>);
      continue;
    }
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    if (/^-{3,}$/.test(line.trim())) {
      flushPara();
      flushList();
      blocks.push(<hr key={n++} className="border-t border-line/10" />);
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();
  if (code) blocks.push(<pre key={n++} className="rounded-lg bg-line/5 p-2 text-2xs">{(code as string[]).join('\n')}</pre>);
  return <div className="space-y-2">{blocks}</div>;
}
