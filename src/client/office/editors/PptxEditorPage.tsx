import { OfficeFileEditor } from "./OfficeFileEditor";
import { preparePptx } from "./structuredEditing";
import { openPptx } from "./pptx";
import { PptxSurface } from "./PptxSurface";

export function PptxEditorPage() {
  return <OfficeFileEditor format="pptx" title="프레젠테이션 편집기"
    description="슬라이드를 골라 지원하는 기존 텍스트를 수정하고, PPTX 사본으로 받습니다. 복합 개체의 편집과 전체 시각 재현은 지원하지 않습니다."
    open={openPptx} Surface={PptxSurface} prepare={preparePptx} />;
}
