import { OfficeFileEditor } from "./OfficeFileEditor";
import { prepareXlsx } from "./structuredEditing";
import { openXlsx } from "./xlsx";
import { XlsxSurface } from "./XlsxSurface";

export function XlsxEditorPage() {
  return <OfficeFileEditor format="xlsx" title="스프레드시트 편집기"
    description="시트를 골라 기존 표의 텍스트·숫자 셀을 편집하고, XLSX 사본으로 받습니다. 수식과 복합 셀은 편집하지 않습니다."
    open={openXlsx} Surface={XlsxSurface} prepare={prepareXlsx} />;
}
