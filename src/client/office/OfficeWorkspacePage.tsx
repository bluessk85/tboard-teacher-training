import { Link, useLocation } from "react-router-dom";
import "./office.css";

import { officeBoardQuery } from "./officeNavigation";

export function OfficeWorkspacePage() {
  const query = officeBoardQuery(useLocation().search);
  const slug = new URLSearchParams(query).get("board");
  const tools = [
    { id: "read", title: "문서 미리보기", description: "HWP·HWPX·DOCX·XLSX·PPTX·ODT 등의 내용을 확인합니다." },
    { id: "pdf", title: "PDF 페이지 편집", description: "PDF를 합치고 쪽을 이동·회전·제거해 사본을 받습니다." },
    { id: "check", title: "공문 표기 검수", description: "날짜·요일, 금액, 시각·붙임 표기를 확인합니다." },
  ];
  const editors = [
    { path: "hwp", mark: "한", title: "한글", format: "HWP · HWPX", status: "AI 연결", color: "hwp", description: "새 문서 작성 · 본문/표/그림 편집", label: "한글 편집기 열기" },
    { path: "word", mark: "W", title: "워드", format: "DOCX", status: "AI 연결", color: "docx", description: "실제 워드 리본 · 문서/표/서식 편집", label: "DOCX 편집기 열기" },
    { path: "xlsx/official", mark: "X", title: "스프레드시트", format: "XLSX", status: "AI 연결", color: "xlsx", description: "실제 시트 리본 · 셀·수식·시트 편집", label: "XLSX 편집기 열기" },
    { path: "pptx/official", mark: "P", title: "프레젠테이션", format: "PPTX", status: "AI 연결", color: "pptx", description: "공식 리본 · 슬라이드·텍스트·도형 편집", label: "PPTX 편집기 열기" },
    { path: "pdf/official", mark: "PDF", title: "PDF", format: "PDF", status: "AI 연결", color: "pdf", description: "공식 PDF 리본 · 주석·쪽 편집 · 사본 저장", label: "PDF 편집기 열기" },
    { path: "mindmap", mark: "맵", title: "마인드맵", format: "XMIND", status: "AI 연결", color: "mindmap", description: "생각의 흐름 · 노드·관계·테마·시트", label: "공식 마인드맵 편집기 열기" },
    { path: "markdown", mark: "MD", title: "마크다운", format: "MD", status: "AI 연결", color: "markdown", description: "원문 작성 · 서식 미리보기 · 사본 저장", label: "마크다운 편집기 열기" },
    { path: "whiteboard", mark: "▧", title: "화이트보드", format: "WHITEBOARD", status: "공동편집", color: "whiteboard", description: "펜·포스트잇·도형 · 새 보드 만들기", label: "새 화이트보드 만들기" },
  ];
  return <main className="office-shell office-workspace office-launcher">
    <header className="office-launcher-header">
      <Link to={slug ? `/b/${encodeURIComponent(slug)}` : "/dashboard"} className="office-launcher-back" aria-label={slug ? "보드로 돌아가기" : "내 보드로 돌아가기"}>←</Link>
      <div><small>TBOARD OFFICE</small><h1>오피스 작업실</h1></div>
      <span className="office-local-label">문서 편집 · 공동 작업</span>
    </header>
    <section aria-labelledby="office-editors">
      <div className="office-launcher-section"><h2 id="office-editors">문서 편집기</h2><span>파일을 열거나 새 문서·화이트보드를 작성하세요.</span></div>
      <div className="office-launch-grid">
        {editors.map((editor) => <Link key={editor.path} className={`office-launch-card ${editor.color}`} to={editor.path === "whiteboard" ? "/dashboard?create=whiteboard" : `/office/${editor.path}${query}`} aria-label={editor.label}>
          <div className="office-launch-card-top"><span className="office-launch-icon" aria-hidden="true">{editor.mark}</span><span className="office-launch-badge">{editor.status}</span></div>
          <h3>{editor.title}</h3><small>{editor.format}</small><p>{editor.description}</p><span className="office-launch-open">열기 <span aria-hidden="true">↗</span></span>
        </Link>)}
      </div>
      <p className="office-connection-note">AI 연결 표시가 있는 편집기에서 연결을 켜면 기존 MCP가 현재 문서를 찾습니다. 연결하지 않은 문서는 표시되지 않습니다.</p>
    </section>
    <footer className="office-launcher-footer">
      <details className="office-utility-links"><summary>기타 문서 도구</summary><div><Link to={`/office/web${query}`}>간편 DOCX 편집</Link>{tools.map(tool=><Link key={tool.id} to={`/office/tools${query ? query + "&" : "?"}tool=${tool.id}`} title={tool.description}>{tool.title}</Link>)}</div></details>
      <small><a href="/licenses/office/README.txt">오픈소스 출처·라이선스</a> · <a href="/licenses/office/IEUM-NOTICE.txt">NOTICE</a></small>
    </footer>
  </main>;
}
