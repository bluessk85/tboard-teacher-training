import { useState } from "react";
import type { Attachment } from "@shared/types";
import {
  isDirectImageUrl,
  isFailedPreviewDescription,
  linkCardTitle,
  urlHostname,
} from "@shared/urlMedia";
import { youtubeIdFromUrl } from "../lib/media";
import { spotifyEmbedUrl } from "@shared/urlMedia";

type Props = {
  readonly attachment: Attachment;
};

function CompactCard({
  href,
  label,
  host,
}: {
  readonly href: string;
  readonly label: string;
  readonly host: string;
}) {
  return (
    <a
      className="og-card og-compact"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      <span className="og-body">
        <strong>{label}</strong>
        {host && host !== label ? <small>{host}</small> : null}
      </span>
    </a>
  );
}

function PhotoCard({
  href,
  src,
  fallbackLabel,
}: {
  readonly href: string;
  readonly src: string;
  readonly fallbackLabel: string;
}) {
  const [failed, setFailed] = useState(false);
  const host = urlHostname(href);
  if (failed) return <CompactCard href={href} label={fallbackLabel} host={host} />;
  return (
    <a
      className="og-card og-photo"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      <img src={src} alt="" onError={() => setFailed(true)} />
    </a>
  );
}

function PreviewCard({
  href,
  title,
  description,
  siteName,
  image,
  host,
}: {
  readonly href: string;
  readonly title: string;
  readonly description?: string;
  readonly siteName?: string;
  readonly image?: string;
  readonly host: string;
}) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const showThumb = Boolean(image) && !thumbFailed;

  return (
    <a
      className={`og-card${showThumb ? " og-has-thumb" : " og-compact"}`}
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      {showThumb ? (
        <img src={image} alt="" onError={() => setThumbFailed(true)} />
      ) : null}
      <span className="og-body">
        <strong>{title}</strong>
        {description ? <em>{description}</em> : null}
        <small>{siteName || host}</small>
      </span>
    </a>
  );
}

export function OgLinkCard({ attachment }: Props) {
  const preview = attachment.preview;
  const href = (preview?.url || attachment.url || "").trim();
  if (!href) return null;

  const spotify = spotifyEmbedUrl(href);
  if (spotify) {
    return (
      <div
        className="og-card og-youtube"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <iframe src={spotify} title="" loading="lazy" height={152} allow="encrypted-media" />
      </div>
    );
  }

  const youtubeId = youtubeIdFromUrl(href);
  if (youtubeId) {
    return (
      <div
        className="og-card og-youtube"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(youtubeId)}`}
          title=""
          loading="lazy"
          allow="fullscreen"
        />
      </div>
    );
  }

  const host = urlHostname(href);
  const photoSrc = isDirectImageUrl(href) ? href : preview?.image === href ? href : "";
  if (photoSrc) {
    return <PhotoCard href={href} src={photoSrc} fallbackLabel="이미지" />;
  }

  if (isFailedPreviewDescription(preview?.description) || !preview) {
    return <CompactCard href={href} label={linkCardTitle(href, preview)} host={host} />;
  }

  return (
    <PreviewCard
      href={href}
      title={linkCardTitle(href, preview)}
      description={preview.description}
      siteName={preview.siteName}
      image={preview.image}
      host={host}
    />
  );
}
