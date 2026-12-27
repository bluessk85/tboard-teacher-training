import { useMemo, useState } from "react";
import type { SandboxTemplate, SandboxTemplateObject } from "@shared/sandbox-templates";
import {
  SANDBOX_TEMPLATES,
  TEMPLATE_CATEGORY_LABEL,
  featuredTemplates,
  templateBounds,
} from "@shared/sandbox-templates";

type Props = {
  readonly compact: boolean;
  readonly catalogOpen: boolean;
  readonly onOpenCatalog: () => void;
  readonly onCloseCatalog: () => void;
  readonly onPick: (tpl: SandboxTemplate) => void;
};

function ThumbShape({ o }: { readonly o: SandboxTemplateObject }) {
  const w = o.w ?? 120;
  const h = o.h ?? 48;
  const fill = o.style?.fill || "#fff8e7";
  const stroke = o.style?.stroke || "#0f766e";
  const kind = o.content?.shape || (o.type === "text" ? "text" : "rect");
  if (kind === "ellipse") {
    return (
      <ellipse
        cx={o.x + w / 2}
        cy={o.y + h / 2}
        rx={w / 2}
        ry={h / 2}
        fill={fill}
        stroke={stroke}
        strokeWidth={3}
      />
    );
  }
  if (kind === "arrow") {
    const mid = o.y + h / 2;
    return (
      <polygon
        points={`${o.x},${mid} ${o.x + w - 18},${o.y + 4} ${o.x + w - 18},${o.y + h - 4}`}
        fill={stroke}
      />
    );
  }
  if (kind === "text") {
    return (
      <text x={o.x + 8} y={o.y + h * 0.7} fontSize={Math.max(18, (o.style?.fontSize || 16) + 4)} fill="#1c1917">
        {o.content?.text || ""}
      </text>
    );
  }
  return (
    <rect x={o.x} y={o.y} width={w} height={h} rx={14} fill={fill} stroke={stroke} strokeWidth={3} />
  );
}

export function TemplateThumb({ tpl }: { readonly tpl: SandboxTemplate }) {
  const b = templateBounds(tpl.objects);
  const pad = 28;
  return (
    <svg
      className="sandbox-template-svg"
      viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`}
      aria-hidden
    >
      {tpl.objects.map((o, i) => (
        <ThumbShape key={i} o={o} />
      ))}
    </svg>
  );
}

function TemplateCard({
  tpl,
  onPick,
}: {
  readonly tpl: SandboxTemplate;
  readonly onPick: (tpl: SandboxTemplate) => void;
}) {
  return (
    <button type="button" className="sandbox-template-card" onClick={() => onPick(tpl)}>
      <TemplateThumb tpl={tpl} />
      <span>{tpl.label}</span>
    </button>
  );
}

export function SandboxTemplatePicker({
  compact,
  catalogOpen,
  onOpenCatalog,
  onCloseCatalog,
  onPick,
}: Props) {
  const [query, setQuery] = useState("");
  const featured = useMemo(() => featuredTemplates(), []);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SANDBOX_TEMPLATES;
    return SANDBOX_TEMPLATES.filter(
      (t) => t.label.toLowerCase().includes(q) || t.id.includes(q),
    );
  }, [query]);

  return (
    <>
      {compact && !catalogOpen ? (
        <div className="sandbox-templates sandbox-templates-compact">
          <button type="button" className="sandbox-templates-toggle" onClick={onOpenCatalog}>
            템플릿으로 시작
          </button>
        </div>
      ) : null}

      {!compact && !catalogOpen ? (
        <div
          className="sandbox-templates-strip"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <p className="sandbox-templates-hint">템플릿으로 시작하거나 캔버스를 클릭해 빈 화면으로</p>
          <div className="sandbox-templates-scroller">
            {featured.map((tpl) => (
              <TemplateCard key={tpl.id} tpl={tpl} onPick={onPick} />
            ))}
            <button type="button" className="sandbox-template-card all" onClick={onOpenCatalog}>
              <span className="sandbox-template-all-mark">+</span>
              <span>모두 보기</span>
            </button>
          </div>
        </div>
      ) : null}

      {catalogOpen ? (
        <aside
          className="sandbox-template-catalog"
          role="dialog"
          aria-label="카드 템플릿"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <header className="sandbox-template-catalog-head">
            <strong>카드 템플릿</strong>
            <button type="button" className="btn ghost" onClick={onCloseCatalog}>
              닫기
            </button>
          </header>
          <input
            className="sandbox-template-search"
            type="search"
            placeholder="템플릿 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          {(["organizer", "activity", "slide"] as const).map((cat) => {
            const items = filtered.filter((t) => t.category === cat);
            if (!items.length) return null;
            return (
              <section key={cat} className="sandbox-template-cat">
                <h3>{TEMPLATE_CATEGORY_LABEL[cat]}</h3>
                <div className="sandbox-template-grid">
                  {items.map((tpl) => (
                    <TemplateCard key={tpl.id} tpl={tpl} onPick={onPick} />
                  ))}
                </div>
              </section>
            );
          })}
          {!filtered.length ? <p className="sandbox-template-miss">맞는 템플릿이 없습니다.</p> : null}
        </aside>
      ) : null}
    </>
  );
}
