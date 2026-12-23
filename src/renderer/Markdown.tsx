import { memo, useEffect, useMemo, useRef, useState } from "react";
import { parseInline, parseMarkdown, safeHref, type Align, type Block, type Inline } from "../core/markdown";
import { shareStructure } from "../core/share-structure";
import { tokenize } from "./assistant/highlight";

/**
 * Dựng markdown thành phần tử React — KHÔNG dùng innerHTML: mọi chữ của mô hình đi qua text node nên thẻ/script trong
 * nội dung chỉ hiện ra như chữ. Liên kết chỉ http(s) và mở qua main (chat:link), không bao giờ điều hướng cửa sổ.
 */
function Inl({ nodes }: { nodes: Inline[] }) {
  return <>{nodes.map((n, i) => {
    switch (n.t) {
      case "text": return <span key={i}>{n.v}</span>;
      case "bold": return <strong key={i}><Inl nodes={n.c} /></strong>;
      case "italic": return <em key={i}><Inl nodes={n.c} /></em>;
      case "br": return <br key={i} />;
      case "code": return <code key={i} className="md-ic">{n.v}</code>;
      case "link": {
        const href = safeHref(n.href);
        if (!href || !/^https?:\/\//i.test(href)) return <span key={i}><Inl nodes={n.c} /></span>;
        return <a key={i} href={href} title={href} rel="noreferrer noopener" onClick={(e) => { e.preventDefault(); void window.island.invoke("chat:link", href); }}><Inl nodes={n.c} /></a>;
      }
    }
  })}</>;
}

/** Khối code: tô màu bằng tokenizer tự viết; nút Sao chép cả khối (phản hồi "Đã chép" qua aria-live). */
const CodeBlock = memo(function CodeBlock({ lang, v, open, copyLabel, copiedLabel }: { lang: string; v: string; open: boolean; copyLabel: string; copiedLabel: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Khối đang stream dở đổi mỗi khung hình: tokenizer tuyến tính và có trần MAX_HIGHLIGHT nên vẫn tô màu được.
  const toks = useMemo(() => tokenize(v, lang), [v, lang]);
  const copy = () => {
    void navigator.clipboard.writeText(v).then(() => { setDone(true); clearTimeout(timer.current); timer.current = setTimeout(() => setDone(false), 1500); }, () => undefined);
  };
  return (
    <div className={`md-code ${open ? "open" : ""}`}>
      <div className="md-code-bar"><span>{lang || "code"}</span>
        <button type="button" onClick={copy} aria-live="polite">{done ? copiedLabel : copyLabel}</button>
      </div>
      <pre><code>{toks.map((t, i) => (t.k === "txt" ? t.v : <span key={i} className={`tk-${t.k}`}>{t.v}</span>))}</code></pre>
    </div>
  );
});

const alignStyle = (a: Align | undefined) => (a ? { textAlign: a } : undefined);

const BlockView = memo(function BlockView({ b, copyLabel, copiedLabel }: { b: Block; copyLabel: string; copiedLabel: string }) {
  switch (b.t) {
    case "p": return <p><Inl nodes={b.c} /></p>;
    case "h": { const H = (`h${Math.min(6, b.level + 2)}`) as "h3" | "h4" | "h5" | "h6"; return <H><Inl nodes={b.c} /></H>; }
    case "code": return <CodeBlock lang={b.lang} v={b.v} open={b.open} copyLabel={copyLabel} copiedLabel={copiedLabel} />;
    case "ul": return <ul>{b.items.map((it, j) => <li key={j}><Inl nodes={it} /></li>)}</ul>;
    case "ol": return <ol start={b.start}>{b.items.map((it, j) => <li key={j}><Inl nodes={it} /></li>)}</ol>;
    case "quote": return <blockquote><Inl nodes={b.c} /></blockquote>;
    case "hr": return <hr />;
    case "table": return (
      <div className="md-table" tabIndex={0}>
        <table>
          <thead><tr>{b.head.map((c, j) => <th key={j} style={alignStyle(b.align[j])}><Inl nodes={c} /></th>)}</tr></thead>
          <tbody>{b.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} style={alignStyle(b.align[j])}><Inl nodes={c} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
});

export const Markdown = memo(function Markdown({ text, copyLabel, copiedLabel }: { text: string; copyLabel: string; copiedLabel: string }) {
  // Tin đang tuôn chữ được phân tích lại ~25 lần/giây: khối không đổi giữ nguyên tham chiếu nên chỉ khối cuối vẽ lại, không vẽ lại cả tin dài.
  const last = useRef<Block[]>([]);
  const blocks = useMemo(() => shareStructure(last.current, parseMarkdown(text)), [text]);
  last.current = blocks;
  return <div className="md">{blocks.map((b, i) => <BlockView key={i} b={b} copyLabel={copyLabel} copiedLabel={copiedLabel} />)}</div>;
});
export { parseInline };
