import { useState } from "react";
import type { ClassifiedBody } from "@shared/urlMedia";
import { urlHostname } from "@shared/urlMedia";

type Props = {
  readonly classified: ClassifiedBody;
  readonly collapsed: boolean;
};

function BodyImage({ src }: { readonly src: string }) {
  const [failed, setFailed] = useState(false);
  const host = urlHostname(src);
  if (failed) {
    return (
      <a
        className="body-link"
        href={src}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
      >
        이미지{host ? ` · ${host}` : ""}
      </a>
    );
  }
  return (
    <a
      className="body-img"
      href={src}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
    >
      <img src={src} alt="" onError={() => setFailed(true)} />
    </a>
  );
}

export function PostBody({ classified, collapsed }: Props) {
  return (
    <>
      {classified.text ? (
        <p className={`body ${collapsed ? "clamped" : ""}`}>{classified.text}</p>
      ) : null}
      {classified.imageUrls.map((src) => (
        <BodyImage key={src} src={src} />
      ))}
      {classified.linkUrls.map((href) => {
        const host = urlHostname(href);
        return (
          <a
            key={href}
            className="body-link"
            href={href}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
          >
            {host || "링크"}
          </a>
        );
      })}
    </>
  );
}
