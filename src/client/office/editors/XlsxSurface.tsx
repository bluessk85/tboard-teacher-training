import { useState, type FormEvent } from "react";
import { xlsxAddress, xlsxColumnName, XLSX_LAST_COLUMN, XLSX_LAST_ROW, type XlsxCellKind, type XlsxModel } from "./xlsx";
import "./xlsxSurface.css";

const ROWS = 16;
const COLUMNS = 8;

export function XlsxSurface({ model, onChange, remoteRevision }: { model: XlsxModel; onChange(): void; remoteRevision: number }) {
  const [sheet, setSheet] = useState(0);
  const [top, setTop] = useState(1);
  const [left, setLeft] = useState(1);
  const [address, setAddress] = useState("A1");
  const [emptyKind, setEmptyKind] = useState<XlsxCellKind>("text");
  const [error, setError] = useState("");
  const [, update] = useState(0);
  const rows = Array.from({ length: ROWS }, (_, i) => top + i).filter((i) => i <= XLSX_LAST_ROW);
  const columns = Array.from({ length: COLUMNS }, (_, i) => left + i).filter((i) => i <= XLSX_LAST_COLUMN);

  function move(row: number, column: number) {
    const nextTop = Math.min(XLSX_LAST_ROW, Math.max(1, row));
    const nextLeft = Math.min(XLSX_LAST_COLUMN, Math.max(1, column));
    setTop(nextTop); setLeft(nextLeft); setAddress(xlsxColumnName(nextLeft) + nextTop);
    setError("");
  }
  function jump(event: FormEvent) {
    event.preventDefault();
    const target = xlsxAddress(address.trim());
    if (target) move(target.row, target.column);
    else setError("A1처럼 셀 주소를 입력하세요. 마지막 주소는 XFD1048576입니다.");
  }

  return <section className="office-xlsx" aria-label="XLSX 편집 표">
    <div className="office-xlsx-controls">
      <label>시트 선택 <select value={sheet} onChange={(event) => { setSheet(Number(event.target.value)); move(1, 1); }}>
        {model.sheets.map((name, i) => <option key={i} value={i}>{name}</option>)}
      </select></label>
      <label>빈 셀 입력 <select value={emptyKind} onChange={(event) => setEmptyKind(event.target.value as XlsxCellKind)}>
        <option value="text">텍스트</option><option value="number">숫자</option>
      </select></label>
      <form onSubmit={jump} className="office-xlsx-jump">
        <label>셀 주소 <input value={address} onChange={(event) => setAddress(event.target.value)} size={10} maxLength={10} /></label>
        <button type="submit">이동</button>
      </form>
      <div className="office-xlsx-paging" role="group" aria-label="보이는 범위 이동">
        <button type="button" aria-label="이전 행 범위" disabled={top === 1} onClick={() => move(top - ROWS, left)}>↑</button>
        <button type="button" aria-label="다음 행 범위" disabled={top + ROWS > XLSX_LAST_ROW} onClick={() => move(top + ROWS, left)}>↓</button>
        <button type="button" aria-label="이전 열 범위" disabled={left === 1} onClick={() => move(top, left - COLUMNS)}>←</button>
        <button type="button" aria-label="다음 열 범위" disabled={left + COLUMNS > XLSX_LAST_COLUMN} onClick={() => move(top, left + COLUMNS)}>→</button>
      </div>
      <output aria-label="표시 범위">{xlsxColumnName(left)}{top}:{xlsxColumnName(columns.at(-1)!)}{rows.at(-1)}</output>
    </div>
    {error && <p className="office-xlsx-error" role="alert">{error}</p>}
    <div className="office-xlsx-scroll" role="region" aria-label="현재 시트 그리드" tabIndex={0}>
      <table>
        <caption className="office-visually-hidden">{model.sheets[sheet]} 셀 편집</caption>
        <thead><tr><th scope="col">행</th>{columns.map((column) => <th key={column} scope="col">{xlsxColumnName(column)}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row}>
          <th scope="row">{row}</th>
          {columns.map((column) => {
            const ref = xlsxColumnName(column) + row;
            const cell = model.cell(sheet, row, column);
            const displayed = cell.locked ? cell.value.replace(/\r\n?|\n/g, " ↵ ").replace(/\t/g, " ⇥ ") : cell.value;
            return <td key={column} className={cell.locked ? "office-xlsx-locked" : undefined}>
              <input key={sheet + ":" + ref + ":" + remoteRevision} type="text" aria-label={ref} defaultValue={displayed} readOnly={cell.locked}
                title={cell.locked ? "원본을 보존하는 읽기 전용 셀" : undefined}
                spellCheck={false} inputMode={!cell.locked && (cell.kind ?? emptyKind) === "number" ? "decimal" : "text"}
                data-kind={cell.kind ?? emptyKind} maxLength={cell.locked ? undefined : 4096}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                  else if (event.key === "Escape") { event.currentTarget.value = displayed; event.currentTarget.blur(); }
                }}
                onInput={() => { if (!cell.locked) onChange(); }}
                onBlur={(event) => {
                  if (cell.locked || event.currentTarget.value === cell.value) return;
                  try {
                    const changed = model.setCell(sheet, row, column, event.currentTarget.value, emptyKind);
                    event.currentTarget.value = model.cell(sheet, row, column).value;
                    if (changed) { onChange(); update((n) => n + 1); }
                    setError("");
                  } catch (cause) {
                    event.currentTarget.value = cell.value;
                    setError(`${ref}: ${(cause as Error).message}`);
                  }
                }} />
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="office-xlsx-note">텍스트와 숫자만 수정합니다. 날짜·백분율 등은 서식을 살린 원시 숫자로 표시합니다. 흐린 셀은 읽기 전용이며 수식은 여기서 계산하지 않습니다.</p>
  </section>;
}
