import { paginatePrintLines, type PrintGroup, type PrintLine } from "../lib/boardPrint";

export type PrintPage = PrintLine[][];

export function preparePrintPages(probe: HTMLElement, groups: PrintGroup[], columns: 1 | 2): PrintPage[] {
  const heading = probe.querySelector(".board-print-page-header");
  const box = document.createElement("article");
  box.className = "board-print-card";
  const column = document.createElement("div");
  column.className = "board-print-column";
  const row = document.createElement("div");
  row.className = "board-print-line";
  column.appendChild(row);
  probe.appendChild(box);
  probe.appendChild(column);
  try {
    const capacity = probe.clientHeight - Math.ceil(heading?.getBoundingClientRect().height ?? 0);
    const boxSpace = box.getBoundingClientRect().height + (Number.parseFloat(getComputedStyle(box).marginBottom) || 0);
    const measure = (line: PrintLine) => {
      row.dataset.kind = line.kind;
      if (line.postId) row.dataset.postId = line.postId;
      else delete row.dataset.postId;
      row.textContent = line.text;
      return row.getBoundingClientRect().height;
    };
    const lines = groups.flatMap(({ title, entries }): PrintLine[] =>
      title ? [{ kind: "section", text: title }, ...entries.flat()] : entries.flat());
    return paginatePrintLines(lines, columns, capacity, measure, boxSpace);
  } finally {
    box.remove();
    column.remove();
  }
}

export function BoardPrintHeader({ title, slug, page }: { title: string; slug: string; page?: string }) {
  return (
    <header className="board-print-page-header">
      <div className="board-print-page-key">
        <span>보드 ID · {slug}</span>
        <span>{page ?? "000 / 000쪽"}</span>
      </div>
      <h1 className="board-print-page-title">{title}</h1>
    </header>
  );
}

function PrintRows({ lines }: { lines: PrintLine[] }) {
  return lines.map((line, i) => {
    const Tag = line.kind === "section" ? "h2" : line.kind === "title" ? "h3" : "div";
    return <Tag className="board-print-line" data-kind={line.kind} data-post-id={line.postId} key={i}>{line.text}</Tag>;
  });
}

function PrintColumn({ lines }: { lines: PrintLine[] }) {
  const fragments: { postId?: string; lines: PrintLine[] }[] = [];
  for (const line of lines) {
    const last = fragments.at(-1);
    if (last && last.postId === line.postId) last.lines.push(line);
    else fragments.push({ postId: line.postId, lines: [line] });
  }
  return fragments.map((fragment, i) => fragment.postId ? (
    <article className="board-print-card" data-continued={fragment.lines[0]?.kind !== "title" || undefined} key={i}>
      <PrintRows lines={fragment.lines} />
    </article>
  ) : <PrintRows lines={fragment.lines} key={i} />);
}

export function BoardPrintPages({ title, slug, pages, columns }: {
  title: string;
  slug: string;
  pages: PrintPage[];
  columns: 1 | 2;
}) {
  return (
    <section className="board-print-sheet board-print-paginated" data-columns={columns}>
      {pages.map((page, pageIndex) => (
        <section className="board-print-page" key={pageIndex}>
          <BoardPrintHeader title={title} slug={slug} page={`${pageIndex + 1} / ${pages.length}쪽`} />
          <div className="board-print-page-columns">
            {page.map((lines, index) => <div className="board-print-column" key={index}><PrintColumn lines={lines} /></div>)}
          </div>
        </section>
      ))}
    </section>
  );
}
