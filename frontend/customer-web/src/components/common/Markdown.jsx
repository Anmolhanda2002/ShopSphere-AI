import { Fragment } from 'react';
import { Link } from 'react-router-dom';

/**
 * Minimal, safe Markdown renderer for CMS pages and assistant replies. It never injects HTML:
 * text is rendered as React nodes. Supports headings, paragraphs, lists, bold, italics, inline code
 * and links (internal links use the router; external links open in a new tab with rel=noopener).
 */
function inline(text, keyBase = 'i') {
  const nodes = [];
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/g;
  let last = 0;
  let m;
  let k = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const key = `${keyBase}-${k += 1}`;
    if (m[2]) nodes.push(<strong key={key} className="font-semibold text-slate-900">{m[2]}</strong>);
    else if (m[3]) nodes.push(<em key={key}>{m[3]}</em>);
    else if (m[4]) nodes.push(<code key={key} className="rounded bg-slate-100 px-1 py-0.5 text-[0.9em]">{m[4]}</code>);
    else if (m[5]) {
      const href = m[6];
      if (href.startsWith('/') && !href.startsWith('//')) nodes.push(<Link key={key} to={href} className="font-medium text-brand-600 underline-offset-2 hover:underline">{m[5]}</Link>);
      else if (/^(https?:|mailto:|tel:)/i.test(href)) nodes.push(<a key={key} href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-600 hover:underline">{m[5]}</a>);
      else nodes.push(m[5]);
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export default function Markdown({ source = '', compact = false }) {
  const lines = String(source).replace(/\r/g, '').split('\n');
  const blocks = [];
  let list = null;
  let para = [];
  const flushPara = () => { if (para.length) { blocks.push({ t: 'p', text: para.join(' ') }); para = []; } };
  const flushList = () => { if (list) { blocks.push(list); list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const li = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if (h) { flushPara(); flushList(); blocks.push({ t: `h${h[1].length}`, text: h[2] }); continue; }
    if (li) {
      flushPara();
      const ordered = /^\s*\d+\./.test(line);
      if (!list || list.ordered !== ordered) { flushList(); list = { t: 'list', ordered, items: [] }; }
      list.items.push(li[1]);
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara(); flushList();

  const gap = compact ? 'space-y-2' : 'space-y-4';
  return (
    <div className={`${gap} text-sm leading-relaxed text-slate-700`}>
      {blocks.map((b, i) => {
        const key = `b${i}`;
        if (b.t === 'h1') return <h1 key={key} className="text-2xl font-bold text-slate-900 sm:text-3xl">{inline(b.text, key)}</h1>;
        if (b.t === 'h2') return <h2 key={key} className={`${compact ? 'text-sm' : 'pt-2 text-lg'} font-semibold text-slate-900`}>{inline(b.text, key)}</h2>;
        if (b.t === 'h3' || b.t === 'h4') return <h3 key={key} className="font-semibold text-slate-900">{inline(b.text, key)}</h3>;
        if (b.t === 'list') {
          const Tag = b.ordered ? 'ol' : 'ul';
          return (
            <Tag key={key} className={`${b.ordered ? 'list-decimal' : 'list-disc'} space-y-1 pl-5`}>
              {b.items.map((it, j) => <li key={`${key}-${j}`}>{inline(it, `${key}-${j}`)}</li>)}
            </Tag>
          );
        }
        return <p key={key}>{inline(b.text, key).map((n, j) => <Fragment key={`${key}-f${j}`}>{n}</Fragment>)}</p>;
      })}
    </div>
  );
}
