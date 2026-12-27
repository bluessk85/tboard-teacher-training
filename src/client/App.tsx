import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { ConfirmProvider } from "./lib/confirm";
import { PromptProvider } from "./lib/prompt";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { BoardPage } from "./pages/BoardPage";
import { EmbedPage } from "./pages/EmbedPage";
import { DocsPage, DocsSharePage } from "./pages/DocsPage";

const HwpEditorPage = lazy(() => import("./office/HwpEditorPage").then(m => ({default:m.HwpEditorPage})));
const OfficialPdfPage = lazy(() => import("./office/official/OfficialPdfPage").then(m => ({default:m.OfficialPdfPage})));
const OfficeWorkspacePage = lazy(() => import("./office/OfficeWorkspacePage").then(m => ({default:m.OfficeWorkspacePage})));
const OfficeToolsPage = lazy(() => import("./office/OfficeToolsPage").then(m => ({default:m.OfficeToolsPage})));

const OfficialSheetsPage = lazy(() => import("./office/official/OfficialSheetsPage").then(m => ({default:m.OfficialSheetsPage})));
const XlsxEditorPage = lazy(() => import("./office/editors/XlsxEditorPage").then(m => ({default:m.XlsxEditorPage})));
const OfficialMindmapPage = lazy(() => import("./office/official/OfficialMindmapPage").then(m => ({default:m.OfficialMindmapPage})));
const OfficialSlidesPage = lazy(() => import("./office/official/OfficialSlidesPage").then(m => ({default:m.OfficialSlidesPage})));
const PptxEditorPage = lazy(() => import("./office/editors/PptxEditorPage").then(m => ({default:m.PptxEditorPage})));
const MarkdownEditorPage = lazy(() => import("./office/markdown/MarkdownEditorPage").then(m => ({default:m.MarkdownEditorPage})));
const NativeWordPage = lazy(() => import("./office/NativeWordPage").then(m => ({default:m.NativeWordPage})));
const OfficeWebPage = lazy(() => import("./office/web/OfficeWebPage").then((m) => ({ default: m.OfficeWebPage })));

function Protected({ children }: { children: React.ReactNode }) {
  const { isOwner, loading } = useAuth();
  if (loading) {
    return (
      <div className="app-shell center" aria-busy="true" aria-label="로딩 중">
        <div className="board-skel" style={{ width: "min(40rem, 100%)" }}>
          <div className="skeleton skeleton-bar" />
          <div className="board-skel-grid">
            <div className="skeleton skeleton-post" />
            <div className="skeleton skeleton-post" />
            <div className="skeleton skeleton-post" />
          </div>
        </div>
      </div>
    );
  }
  if (!isOwner) return <Navigate to="/login" replace />;
  return children;
}

export function App() {
  return (
    <AuthProvider>
      <ConfirmProvider>
        <PromptProvider>
          <a href="#main" className="skip-link">
            본문으로 건너뛰기
          </a>
          <div id="main">
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/"
                element={
                  <Protected>
                    <DashboardPage />
                  </Protected>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <Protected>
                    <DashboardPage />
                  </Protected>
                }
              />
              <Route
                path="/docs"
                element={
                  <Protected>
                    <DocsPage />
                  </Protected>
                }
              />
              <Route
                path="/docs/:id"
                element={
                  <Protected>
                    <DocsPage />
                  </Protected>
                }
              />
              <Route path="/office/hwp" element={<Protected><Suspense fallback={<p>한글 편집기 불러오는 중…</p>}><HwpEditorPage/></Suspense></Protected>} />
              <Route path="/office" element={<Protected><Suspense fallback={<p>오피스 작업실 불러오는 중…</p>}><OfficeWorkspacePage /></Suspense></Protected>} />
              <Route path="/office/tools" element={<Protected><Suspense fallback={<p>보조 도구 불러오는 중…</p>}><OfficeToolsPage /></Suspense></Protected>} />
              <Route path="/office/xlsx/official" element={<Protected><Suspense fallback={<p>공식 스프레드시트 편집기 불러오는 중…</p>}><OfficialSheetsPage /></Suspense></Protected>} />
              <Route path="/office/xlsx" element={<Protected><Suspense fallback={<p>스프레드시트 편집기 불러오는 중…</p>}><XlsxEditorPage /></Suspense></Protected>} />
              <Route path="/office/pdf/official" element={<Protected><Suspense fallback={<p>PDF 편집기 불러오는 중…</p>}><OfficialPdfPage /></Suspense></Protected>} />
              <Route path="/office/mindmap" element={<Protected><Suspense fallback={<p>공식 마인드맵 편집기 불러오는 중…</p>}><OfficialMindmapPage /></Suspense></Protected>} />
              <Route path="/office/pptx/official" element={<Protected><Suspense fallback={<p>공식 프레젠테이션 편집기 불러오는 중…</p>}><OfficialSlidesPage /></Suspense></Protected>} />
              <Route path="/office/pptx" element={<Protected><Suspense fallback={<p>프레젠테이션 편집기 불러오는 중…</p>}><PptxEditorPage /></Suspense></Protected>} />
              <Route path="/office/markdown" element={<Protected><Suspense fallback={<p>마크다운 편집기 불러오는 중…</p>}><MarkdownEditorPage /></Suspense></Protected>} />
              <Route path="/office/word" element={<Protected><Suspense fallback={<p>실제 워드 편집기 불러오는 중…</p>}><NativeWordPage /></Suspense></Protected>} />
              <Route path="/office/web" element={<Protected><Suspense fallback={<p>웹 오피스 불러오는 중…</p>}><OfficeWebPage /></Suspense></Protected>} />
              <Route path="/d/:token" element={<DocsSharePage />} />
              <Route path="/b/:slug" element={<BoardPage />} />
              <Route path="/embed/:slug" element={<EmbedPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
        </PromptProvider>
      </ConfirmProvider>
    </AuthProvider>
  );
}
