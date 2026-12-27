import { useState } from "react";
import { MediaViewer } from "../MediaViewer";
import type { Attachment } from "@shared/types";
import { POLL_ATTACHMENT_TYPE } from "@shared/types";
import { linkCardTitle } from "@shared/urlMedia";
import {
  fileIcon,
  isAudio,
  isImage,
  isLinkAttachment,
  isPdf,
  isVideo,
  mediaSrc,
} from "../../lib/media";

function attachmentLabel(a: Attachment): string {
  if (isLinkAttachment(a)) {
    const href = a.url || a.preview?.url || "";
    return linkCardTitle(href, a.preview);
  }
  return a.name || "파일";
}

export function TableAttachmentCell({ attachments }: { attachments: Attachment[] | undefined }) {
  const [selected,setSelected] = useState<number|null>(null);
  const items = (attachments || []).filter((a) => a.type !== POLL_ATTACHMENT_TYPE);
  const files = items.filter(a=>!isLinkAttachment(a));
  if (!items.length) return <td>—</td>;

  return (
    <td className="att-cell">
      <ul className="att-list">
        {items.map((a) => {
          const label = attachmentLabel(a);
          if (isLinkAttachment(a)) {
            const href = a.url || a.preview?.url || "";
            if (!href) {
              return (
                <li key={a.key}>
                  <span className="att-muted">🔗 {label}</span>
                </li>
              );
            }
            return (
              <li key={a.key}>
                <a className="att-link" href={href} target="_blank" rel="noreferrer">
                  🔗 {label}
                </a>
              </li>
            );
          }
          const native = /\.(hwp|hwpx|docx|xlsx|pptx|odt)$/i.test(a.name);
          const previewHref = isImage(a) || isPdf(a) || isVideo(a) || isAudio(a) ? mediaSrc(a) : null;
          const openHref = previewHref || mediaSrc(a, true);
          const downloadHref = mediaSrc(a, true);
          return (
            <li key={a.key}>
              <a className="att-link" href={openHref} target="_blank" rel="noreferrer" title="열기" onClick={native ? e=>{e.preventDefault();e.stopPropagation();setSelected(files.indexOf(a));}:undefined}>
                {fileIcon(a)} {label}
              </a>
              <a className="att-dl" href={downloadHref} download={a.name} title="다운로드">
                ↓
              </a>
            </li>
          );
        })}
      </ul>
      {selected !== null && <MediaViewer items={files} index={selected} onClose={()=>setSelected(null)} onIndexChange={setSelected}/>}
    </td>
  );
}
