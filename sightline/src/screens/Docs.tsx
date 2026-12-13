import type { ReactNode } from 'react';
import overview from '../../../docs/api/overview.md?raw';

type Block =
  | { kind: 'h'; level: 2 | 3; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'table'; headers: string[]; rows: string[][] };

function cells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

function isRule(line: string): boolean {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line.trim());
}

function parse(markdown: string): { title: string; lede: string; blocks: Block[] } {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let title = 'API overview';
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (line.startsWith('```')) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').startsWith('```')) {
        body.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      blocks.push({ kind: 'code', text: body.join('\n') });
      continue;
    }
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    if (heading) {
      const level = heading[1]?.length ?? 1;
      const text = heading[2] ?? '';
      if (level === 1) title = text;
      else blocks.push({ kind: 'h', level: level === 2 ? 2 : 3, text });
      i += 1;
      continue;
    }
    if (line.trim().startsWith('|') && isRule(lines[i + 1] ?? '')) {
      const headers = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        rows.push(cells(lines[i] ?? ''));
        i += 1;
      }
      blocks.push({ kind: 'table', headers, rows });
      continue;
    }
    if (/^[-*] /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*] /.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^[-*] /, ''));
        i += 1;
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }
    if (/^\d+\. /.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\. /.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\d+\. /, ''));
        i += 1;
      }
      blocks.push({ kind: 'ol', items });
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && (lines[i] ?? '').trim() && !/^(#{1,3} |```|\|)/.test(lines[i] ?? '') && !/^[-*] /.test(lines[i] ?? '') && !/^\d+\. /.test(lines[i] ?? '')) {
      paragraph.push((lines[i] ?? '').trim());
      i += 1;
    }
    blocks.push({ kind: 'p', text: paragraph.join(' ') });
  }
  const lede = blocks[0]?.kind === 'p' ? blocks[0].text : '';
  return { title, lede, blocks: lede ? blocks.slice(1) : blocks };
}

function hrefFor(href: string): string {
  if (/^https?:\/\//.test(href) || href.startsWith('#')) return href;
  const parts = ['docs', 'api'];
  for (const bit of href.split('/')) {
    if (!bit || bit === '.') continue;
    if (bit === '..') parts.pop();
    else parts.push(bit);
  }
  return `https://github.com/avihhan/sightline/blob/main/${parts.join('/')}`;
}

function inline(text: string): ReactNode[] {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  const nodes: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('**')) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('`')) nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    else {
      const linked = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      const label = linked?.[1] ?? token;
      const href = hrefFor(linked?.[2] ?? '');
      const anchor = href.startsWith('#') ? href.slice(1) : '';
      nodes.push(
        <a
          key={key}
          href={anchor ? `#/docs${href}` : href}
          {...(href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}
          onClick={anchor ? (event) => {
            event.preventDefault();
            document.getElementById(anchor)?.scrollIntoView();
          } : undefined}
        >
          {inline(label)}
        </a>,
      );
    }
    key += 1;
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const page = parse(overview);

export function Docs() {
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Docs</p>
          <h1>{page.title}</h1>
          {page.lede ? <p>{inline(page.lede)}</p> : null}
        </div>
      </header>
      <article className="docs-body">
        {page.blocks.map((block, index) => {
          if (block.kind === 'h') {
            const id = slug(block.text);
            return block.level === 2 ? <h2 key={index} id={id}>{inline(block.text)}</h2> : <h3 key={index} id={id}>{inline(block.text)}</h3>;
          }
          if (block.kind === 'p') return <p key={index}>{inline(block.text)}</p>;
          if (block.kind === 'code') return <pre key={index}><code>{block.text}</code></pre>;
          if (block.kind === 'ul') return <ul key={index}>{block.items.map((item) => <li key={item}>{inline(item)}</li>)}</ul>;
          if (block.kind === 'ol') return <ol key={index}>{block.items.map((item) => <li key={item}>{inline(item)}</li>)}</ol>;
          return (
            <div key={index} className="docs-table">
              <table>
                <thead>
                  <tr>{block.headers.map((header) => <th key={header}>{inline(header)}</th>)}</tr>
                </thead>
                <tbody>
                  {block.rows.map((row) => (
                    <tr key={row.join('|')}>
                      {row.map((cell, cellIndex) => <td key={cellIndex}>{inline(cell)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </article>
    </div>
  );
}
