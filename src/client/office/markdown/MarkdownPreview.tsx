import { useMemo, type ReactNode } from "react";

const MAX_PREVIEW = 80_000;
const MAX_BLOCKS = 1_000;
const MAX_LINES = 1_500;

function inline(text: string): ReactNode {
  // Explicitly omit images, links, and raw HTML. React escapes each string child.
  return text.split(/(`[^`\r\n]+`|\*\*[^*\r\n]+\*\*|\*[^*\r\n]+\*)/).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.startsWith("`")) return <code key={index}>{part.slice(1,-1)}</code>;
    if (part.startsWith("**")) return <strong key={index}>{part.slice(2,-2)}</strong>;
    return <em key={index}>{part.slice(1,-1)}</em>;
  });
}

export function MarkdownPreview({ text }: { text: string }) {
  const result = useMemo(() => {
    const windowLines = text.slice(0, MAX_PREVIEW).split("\n");
    const lines = windowLines.slice(0, MAX_LINES);
    const blocks: ReactNode[] = [];
    let i = 0;
    while (i < lines.length && blocks.length < MAX_BLOCKS) {
      const line = lines[i];
      const heading = /^\s{0,3}(#{1,6})\s+(.+)$/.exec(line);
      const fence = /^\s{0,3}(`{3,}|~{3,})[^\r\n]*$/.exec(line);
      const bulletPattern = /^\s{0,3}[-+*]\s+(.+)$/;
      const numberPattern = /^\s{0,3}\d{1,9}[.)]\s+(.+)$/;
      const quotePattern = /^\s{0,3}>\s?(.*)$/;
      if (!line.trim()) { i++; continue; }
      if (fence) {
        const start = i++;
        const contents: string[] = [];
        const delimiter = fence[1][0];
        const count = fence[1].length;
        const close = new RegExp("^ {0,3}" + delimiter + "{" + count + ",}[ \\t]*$");
        while (i < lines.length) {
          if (close.test(lines[i])) { i++; break; }
          contents.push(lines[i++]);
        }
        blocks.push(<pre key={start}><code>{contents.join("\n")}</code></pre>);
      } else if (heading) {
        const level = Math.min(Number(heading[1].length)+1,6);
        const Head = (["h2","h3","h4","h5","h6"] as const)[level-2];
        blocks.push(<Head key={i++}>{inline(heading[2])}</Head>);
      } else if (/^\s{0,3}(?:-\s*){3,}$/.test(line)) {
        blocks.push(<hr key={i++}/>);
      } else if (bulletPattern.test(line) || numberPattern.test(line)) {
        const ordered = numberPattern.test(line);
        const pattern = ordered ? numberPattern : bulletPattern;
        const List = ordered ? "ol" : "ul";
        const start = i;
        const items: ReactNode[] = [];
        while (i < lines.length) {
          const item = pattern.exec(lines[i]);
          if (!item) break;
          items.push(<li key={i++}>{inline(item[1])}</li>);
        }
        blocks.push(<List key={start}>{items}</List>);
      } else if (quotePattern.test(line)) {
        const start = i;
        const contents: string[] = [];
        while (i < lines.length) {
          const item = quotePattern.exec(lines[i]);
          if (!item) break;
          i++; contents.push(item[1]);
        }
        blocks.push(<blockquote key={start}>{inline(contents.join("\n"))}</blockquote>);
      } else {
        blocks.push(<p key={i++}>{inline(line)}</p>);
      }
    }
    return { blocks, clipped: text.length > MAX_PREVIEW || windowLines.length > MAX_LINES || i < lines.length };
  }, [text]);
  return <section className="office-md-preview" aria-label="마크다운 미리보기">
    {!result.blocks.length && <p>본문을 입력하면 여기에 기본 서식이 표시됩니다.</p>}
    {result.blocks}
    {result.clipped && <p className="office-md-preview-note">긴 문서의 미리보기만 잘랐습니다. 사본에는 전체 원문이 저장됩니다.</p>}
  </section>;
}
