import { useEffect, useState } from "react";
import {
  evalDocFormula,
  filterSortRows,
  type DocCellValue,
  type DocDatabase,
  type DocDbViewType,
  type DocPropDef,
  type DocPropType,
} from "@shared/docDatabase";
import { uid } from "@shared/utils";
import { api } from "../lib/api";

type Props = {
  databaseId: string;
  disabled?: boolean;
  /** undefined = load from API. null = shared payload missed this database. */
  snapshot?: DocDatabase | null;
};

const ADDABLE: { type: DocPropType; label: string }[] = [
  { type: "text", label: "텍스트" },
  { type: "number", label: "숫자" },
  { type: "select", label: "선택" },
  { type: "multi_select", label: "다중 선택" },
  { type: "checkbox", label: "체크" },
  { type: "date", label: "날짜" },
  { type: "url", label: "URL" },
  { type: "person", label: "사람" },
  { type: "formula", label: "수식" },
];

export function DocDatabaseTable({ databaseId, disabled, snapshot }: Props) {
  const [database, setDatabase] = useState<DocDatabase | null>(snapshot ?? null);
  const [error, setError] = useState(snapshot === null ? "표를 찾을 수 없습니다" : "");
  const [view, setView] = useState<DocDbViewType>(() => {
    const saved = localStorage.getItem(`docdb-view:${databaseId}`);
    return saved === "board" || saved === "calendar" || saved === "list" ? saved : "table";
  });
  const [filter, setFilter] = useState("");
  const [propName, setPropName] = useState("");
  const [propType, setPropType] = useState<DocPropType>("text");

  useEffect(() => {
    if (snapshot !== undefined) {
      setDatabase(snapshot);
      setError(snapshot ? "" : "표를 찾을 수 없습니다");
      return;
    }
    let stop = false;
    void api
      .getDocDatabase(databaseId)
      .then(({ database: next }) => {
        if (!stop) setDatabase(next);
      })
      .catch((err: Error) => {
        if (!stop) setError(err.message);
      });
    return () => {
      stop = true;
    };
  }, [databaseId, snapshot]);

  useEffect(() => {
    localStorage.setItem(`docdb-view:${databaseId}`, view);
  }, [databaseId, view]);

  if (error) return <p className="docs-error">{error}</p>;
  if (!database) return <p className="docs-save">표 불러오는 중…</p>;

  const selectProp = database.properties.find((prop) => prop.type === "select");
  const titleProp = database.properties.find((prop) => prop.type === "title");
  const dateProp = database.properties.find((prop) => prop.type === "date");
  const activeView = database.views?.find((v) => v.type === view) ?? database.views?.[0];
  const viewConfig = {
    ...(activeView ?? { id: "local", name: view, type: view }),
    filterPropId: filter && selectProp ? selectProp.id : activeView?.filterPropId,
    filterValue: filter || activeView?.filterValue,
  };
  const rows = filterSortRows(database.rows, viewConfig);
  const boardView = view === "board" && selectProp;

  async function patchTitle(title: string) {
    const { database: next } = await api.updateDocDatabase(databaseId, { title });
    setDatabase(next);
  }

  async function patchCell(rowId: string, propId: string, value: DocCellValue) {
    if (!database) return;
    const row = database.rows.find((item) => item.id === rowId);
    if (!row) return;
    const { row: next } = await api.updateDocDatabaseRow(databaseId, rowId, {
      ...row.cells,
      [propId]: value,
    });
    setDatabase({
      ...database,
      rows: database.rows.map((item) => (item.id === rowId ? next : item)),
    });
  }

  async function addRow() {
    const { row } = await api.addDocDatabaseRow(databaseId);
    setDatabase((prev) => (prev ? { ...prev, rows: [...prev.rows, row] } : prev));
  }

  async function removeRow(rowId: string) {
    await api.deleteDocDatabaseRow(databaseId, rowId);
    setDatabase((prev) =>
      prev ? { ...prev, rows: prev.rows.filter((row) => row.id !== rowId) } : prev,
    );
  }

  async function saveProperties(properties: DocPropDef[]) {
    const { database: next } = await api.updateDocDatabase(databaseId, { properties });
    setDatabase(next);
  }

  async function addProperty() {
    if (!database) return;
    const name = propName.trim() || "속성";
    const prop: DocPropDef = { id: uid("prop"), name, type: propType };
    if (propType === "select" || propType === "multi_select") {
      prop.options = [
        { id: uid("opt"), label: "옵션 1" },
        { id: uid("opt"), label: "옵션 2" },
      ];
    }
    if (propType === "formula") {
      prop.formula = window.prompt("수식 (예: prop_a + prop_b)", "") || "";
    }
    await saveProperties([...database.properties, prop]);
    setPropName("");
    setPropType("text");
  }

  function renameOption(propId: string, optionId: string, label: string) {
    if (!database) return;
    const properties = database.properties.map((prop) => {
      if (prop.id !== propId || !prop.options) return prop;
      return {
        ...prop,
        options: prop.options.map((opt) =>
          opt.id === optionId ? { ...opt, label: label.trim() || opt.label } : opt,
        ),
      };
    });
    void saveProperties(properties);
  }

  const columns = selectProp
    ? [
        ...(selectProp.options ?? []).map((opt) => ({ id: opt.id, label: opt.label })),
        { id: "", label: "비어 있음" },
      ]
    : [];

  return (
    <div className="docs-db">
      <input
        className="docs-db-title"
        aria-label="데이터베이스 제목"
        value={database.title}
        disabled={disabled}
        onChange={(event) => setDatabase({ ...database, title: event.target.value })}
        onBlur={(event) => void patchTitle(event.target.value)}
      />
      <div className="docs-db-tools">
        {(
          [
            ["table", "표"],
            ["board", "보드"],
            ["list", "리스트"],
            ["calendar", "캘린더"],
          ] as const
        ).map(([key, label]) =>
          key === "board" && !selectProp ? null : key === "calendar" && !dateProp ? null : (
            <button
              key={key}
              type="button"
              className={view === key ? "on" : ""}
              onClick={() => setView(key)}
            >
              {label}
            </button>
          ),
        )}
        {selectProp
          ? [
              <button
                key="all"
                type="button"
                className={filter === "" ? "docs-chip on" : "docs-chip"}
                onClick={() => setFilter("")}
              >
                전체
              </button>,
              ...(selectProp.options ?? []).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={filter === opt.id ? "docs-chip on" : "docs-chip"}
                  onClick={() => setFilter(opt.id)}
                >
                  {opt.label}
                </button>
              )),
            ]
          : null}
        {disabled ? null : (
          <details className="docs-db-add">
            <summary>속성</summary>
            <input
              aria-label="새 속성 이름"
              placeholder="속성 이름"
              value={propName}
              onChange={(event) => setPropName(event.target.value)}
            />
            <select
              aria-label="새 속성 유형"
              value={propType}
              onChange={(event) => setPropType(event.target.value as DocPropType)}
            >
              {ADDABLE.map((item) => (
                <option key={item.type} value={item.type}>
                  {item.label}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => void addProperty()}>
              추가
            </button>
          </details>
        )}
      </div>
      {view === "list" ? (
        <ul className="docs-db-list">
          {rows.map((row) => {
            const titleValue = titleProp ? row.cells[titleProp.id] : "";
            return (
              <li key={row.id}>
                <input
                  aria-label="이름"
                  defaultValue={typeof titleValue === "string" ? titleValue : ""}
                  disabled={disabled}
                  onBlur={(event) => {
                    if (titleProp) void patchCell(row.id, titleProp.id, event.target.value);
                  }}
                />
              </li>
            );
          })}
        </ul>
      ) : view === "calendar" && dateProp ? (
        <ul className="docs-db-cal">
          {rows
            .slice()
            .sort((a, b) => String(a.cells[dateProp.id] ?? "").localeCompare(String(b.cells[dateProp.id] ?? "")))
            .map((row) => (
              <li key={row.id}>
                <time>{String(row.cells[dateProp.id] || "날짜 없음")}</time>
                <span>{titleProp ? String(row.cells[titleProp.id] ?? "") : row.id}</span>
              </li>
            ))}
        </ul>
      ) : boardView && selectProp ? (
        <div className="docs-db-board">
          {columns.map((col) => (
            <section className="docs-db-col" key={col.id || "empty"}>
              <h3>{col.label}</h3>
              {rows
                .filter((row) => (row.cells[selectProp.id] || "") === col.id)
                .map((row) => {
                  const titleValue = titleProp ? row.cells[titleProp.id] : "";
                  const statusValue = row.cells[selectProp.id];
                  return (
                  <article className="docs-db-card" key={row.id}>
                    <input
                      aria-label="이름"
                      defaultValue={typeof titleValue === "string" ? titleValue : ""}
                      disabled={disabled}
                      onBlur={(event) => {
                        if (titleProp) void patchCell(row.id, titleProp.id, event.target.value);
                      }}
                    />
                    <select
                      aria-label={selectProp.name}
                      value={typeof statusValue === "string" ? statusValue : ""}
                      disabled={disabled}
                      onChange={(event) => void patchCell(row.id, selectProp.id, event.target.value)}
                    >
                      <option value="">—</option>
                      {(selectProp.options ?? []).map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </article>
                  );
                })}
            </section>
          ))}
        </div>
      ) : (
        <>
          <div className="docs-db-scroll">
            <table>
              <thead>
                <tr>
                  {database.properties.map((prop) => (
                    <th key={prop.id}>
                      {prop.name}
                      {prop.type === "select" && !disabled ? (
                        <span className="docs-opt-row">
                          {(prop.options ?? []).map((opt) => (
                            <input
                              key={opt.id}
                              className="docs-opt-inline"
                              aria-label={`${prop.name} 옵션`}
                              defaultValue={opt.label}
                              onBlur={(event) => renameOption(prop.id, opt.id, event.target.value)}
                            />
                          ))}
                        </span>
                      ) : null}
                    </th>
                  ))}
                  <th aria-label="행 도구" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    {database.properties.map((prop) => (
                      <td key={prop.id}>
                        {prop.type === "formula" ? (
                          <span className="docs-formula">
                            {evalDocFormula(prop.formula || "", row.cells) ?? "—"}
                          </span>
                        ) : (
                          <CellInput
                            prop={prop}
                            value={row.cells[prop.id] ?? null}
                            disabled={disabled}
                            onChange={(value) => void patchCell(row.id, prop.id, value)}
                          />
                        )}
                      </td>
                    ))}
                    <td>
                      <button
                        type="button"
                        className="docs-db-x"
                        disabled={disabled || database.rows.length <= 1}
                        aria-label="행 삭제"
                        onClick={() => void removeRow(row.id)}
                      >
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="docs-db-add" disabled={disabled} onClick={() => void addRow()}>
            + 새 행
          </button>
        </>
      )}
    </div>
  );
}

function CellInput({
  prop,
  value,
  disabled,
  onChange,
}: {
  prop: DocPropDef;
  value: DocCellValue;
  disabled?: boolean;
  onChange: (value: DocCellValue) => void;
}) {
  if (prop.type === "checkbox") {
    return (
      <input
        type="checkbox"
        checked={value === true}
        disabled={disabled}
        aria-label={prop.name}
        onChange={(event) => onChange(event.target.checked)}
      />
    );
  }
  if (prop.type === "select") {
    return (
      <select
        value={typeof value === "string" ? value : ""}
        disabled={disabled}
        aria-label={prop.name}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">—</option>
        {(prop.options ?? []).map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }
  if (prop.type === "number") {
    return (
      <input
        type="number"
        key={`n-${prop.id}-${String(value)}`}
        defaultValue={typeof value === "number" ? value : ""}
        disabled={disabled}
        aria-label={prop.name}
        onBlur={(event) => {
          const raw = event.target.value;
          onChange(raw === "" ? null : Number(raw));
        }}
      />
    );
  }
  if (prop.type === "url") {
    return (
      <input
        type="url"
        key={`u-${prop.id}-${String(value)}`}
        defaultValue={typeof value === "string" ? value : ""}
        disabled={disabled}
        aria-label={prop.name}
        placeholder="https://"
        onBlur={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <input
      type={prop.type === "date" ? "date" : "text"}
      key={`t-${prop.id}-${String(value)}`}
      defaultValue={typeof value === "string" ? value : ""}
      disabled={disabled}
      aria-label={prop.name}
      onBlur={(event) => onChange(event.target.value)}
    />
  );
}
