import { memo, useState } from "react";
import { parseInline, parseMarkdown, safeHref, type Inline } from "../core/markdown";

/** Dựng markdown thành phần tử React (không dùng innerHTML). Liên kết đi qua main, chỉ http(s). */
function Inl({ nodes }: { nodes: Inline[] }) {
  return <>{nodes.map((n, i) => {
    switch (n.t) {
      case "text": return <span key={i}>{n.v}</span>;
      case "bold": return <strong key={i}><Inl nodes={n.c} /></strong>;
      case "italic": return <em key={i}><Inl nodes={n.c} /></em>;
      case "code": return <code key={i} className="md-ic">{n.v}</code>;
      case "link": {
        const href = safeHref(n.href);
        if (!href) return <span key={i}><Inl nodes={n.c} /></span>;
        return <a key={i} href={href} title={href} onClick={(e) => { e.preventDefault(); void window.island.invoke("chat:link", href); }}><Inl nodes={n.c} /></a>;
      }
    }
  })}</>;
}

function CodeBlock({ lang, v, copyLabel, copiedLabel }: { lang: string; v: string; copyLabel: string; copiedLabel: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="md-code">
      <div className="md-code-bar"><span>{lang || "code"}</span>
        <button onClick={() => { void navigator.clipboard.writeText(v); setDone(true); setTimeout(() => setDone(false), 1500); }}>{done ? copiedLabel : copyLabel}</button>
      </div>
      <pre><code>{v}</code></pre>
    </div>
  );
}

export const Markdown = memo(function Markdown({ text, copyLabel, copiedLabel }: { text: string; copyLabel: string; copiedLabel: string }) {
  const blocks = parseMarkdown(text);
  return (
    <div className="md">
      {blocks.map((b, i) => {
        switch (b.t) {
          case "p": return <p key={i}><Inl nodes={b.c} /></p>;
          case "h": { const H = (`h${b.level + 2}`) as "h3" | "h4" | "h5"; return <H key={i}><Inl nodes={b.c} /></H>; }
          case "code": return <CodeBlock key={i} lang={b.lang} v={b.v} copyLabel={copyLabel} copiedLabel={copiedLabel} />;
          case "ul": return <ul key={i}>{b.items.map((it, j) => <li key={j}><Inl nodes={it} /></li>)}</ul>;
          case "ol": return <ol key={i} start={b.start}>{b.items.map((it, j) => <li key={j}><Inl nodes={it} /></li>)}</ol>;
          case "quote": return <blockquote key={i}><Inl nodes={b.c} /></blockquote>;
          case "hr": return <hr key={i} />;
        }
      })}
    </div>
  );
});
export { parseInline };
