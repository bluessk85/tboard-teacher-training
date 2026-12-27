import { useEffect, useReducer, useState } from "react";
import { PPTX_RUN_LIMIT, type PptxModel, type PptxSlide } from "./pptx";
import "./pptxSurface.css";

export function PptxSurface({ model, onChange }: { model: PptxModel; onChange(): void }) {
  const [index, setIndex] = useState(0);
  const [active, setActive] = useState<{ index: number; slide: PptxSlide } | null>(null);
  const [shapeId, setShapeId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [, rerender] = useReducer((value: number) => value + 1, 0);
  const slide = active?.index === index ? active.slide : null;
  const selected = slide?.shapes.find((shape) => shape.id === shapeId);

  useEffect(() => {
    let alive = true;
    void model.readSlide(index).then((data) => {
      if (!alive) return;
      setActive({ index, slide: data });
      setShapeId(data.shapes[0]?.id ?? null);
    }).catch((cause: unknown) => {
      if (alive) setError(cause instanceof Error ? cause.message : "슬라이드를 읽지 못했습니다.");
    });
    return () => { alive = false; };
  }, [model, index]);

  function edit(paragraph: number, run: number, text: string) {
    if (!selected || selected.paragraphs[paragraph][run].text === text) return;
    try {
      model.setText(index, selected.id, paragraph, run, text);
      setError("");
      rerender();
      onChange();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "텍스트를 적용하지 못했습니다."); }
  }

  const visible = slide?.shapes.filter(({ frame }) => frame && frame.x < model.width && frame.y < model.height &&
    frame.x + frame.width > 0 && frame.y + frame.height > 0);
  return <section className="office-pptx-surface" aria-label="PPTX 슬라이드 편집기">
    <nav className="office-pptx-nav" aria-label="슬라이드 탐색">
      <label><span>슬라이드</span>
        <select aria-label="슬라이드 선택" value={index} onChange={(event) => {
          setError(""); setShapeId(null); setIndex(Number(event.target.value));
        }}>
          {Array.from({ length: model.slideCount }, (_, i) => <option key={i} value={i}>{i + 1} / {model.slideCount}</option>)}
        </select>
      </label>
      <small>텍스트 상자의 글을 바꾸고 PPTX 사본으로 저장합니다.</small>
    </nav>
    {error && <p className="office-pptx-error" role="alert">{error}</p>}
    {!slide ? (!error && <p role="status">슬라이드를 여는 중입니다.</p>) :
      <div className="office-pptx-layout">
        <figure className="office-pptx-figure">
          <div className="office-pptx-canvas" role="group" aria-label={`${index + 1}번 슬라이드 배치`}
            style={{ aspectRatio: model.width / model.height }}>
            {visible?.map((shape) => {
              const frame = shape.frame!;
              return <button type="button" key={shape.id} className="office-pptx-shape"
                aria-label={`텍스트 상자 ${shape.id} 편집`} aria-pressed={shape.id === shapeId}
                onClick={() => setShapeId(shape.id)}
                style={{ left: `${frame.x / model.width * 100}%`, top: `${frame.y / model.height * 100}%`,
                  width: `${frame.width / model.width * 100}%`, height: `${frame.height / model.height * 100}%` }}>
                {shape.paragraphs.map((paragraph, line) => <span key={line}>
                  {paragraph.map(({ text }) => text).join("") || " "}
                </span>)}
              </button>;
            })}
            {!visible?.length && <span className="office-pptx-no-placement">배치에 표시할 편집 가능한 텍스트 상자가 없습니다.</span>}
          </div>
          <figcaption>배치는 근사 표시입니다. 그림·표 등 다른 요소는 화면에 표시하지 않고 사본에 보존합니다.
            {slide.preserved > 0 && ` · 미표시 개체 ${slide.preserved}개`}
          </figcaption>
        </figure>
        <aside className="office-pptx-text-editor" aria-label="슬라이드 텍스트 수정">
          <h2>텍스트 편집</h2>
          {selected ? <>
            <label><span>텍스트 상자</span>
              <select aria-label="텍스트 상자 선택" value={selected.id} onChange={(event) => {
                setError(""); setShapeId(Number(event.target.value));
              }}>
                {slide.shapes.map((shape) => <option key={shape.id} value={shape.id}>
                  텍스트 상자 {shape.id}{shape.frame ? "" : " (배치 미표시)"}
                </option>)}
              </select>
            </label>
            <p>원본 서식을 유지하기 위해 글자 묶음마다 편집합니다.</p>
            {selected.paragraphs.map((paragraph, p) => paragraph.map((run, r) => <label key={`${p}:${r}`}>
              <span>{`문단 ${p + 1} · 텍스트 ${r + 1}`}</span>
              <input type="text" maxLength={PPTX_RUN_LIMIT} value={run.text}
                onChange={(event) => edit(p, r, event.target.value)} />
            </label>))}
          </> : <p>이 슬라이드에는 이 편집기에서 수정할 수 있는 간단한 텍스트 상자가 없습니다.</p>}
        </aside>
      </div>}
  </section>;
}
