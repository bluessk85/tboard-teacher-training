import type { MediaEmbed } from "@shared/mediaEmbed";

type Props = {
  readonly embed: MediaEmbed;
};

export function MediaEmbedFrame({ embed }: Props) {
  const title =
    embed.provider === "youtube"
      ? "YouTube"
      : embed.provider === "vimeo"
        ? "Vimeo"
        : "Spotify";
  return (
    <div
      className={`media-embed media-embed-${embed.provider}`}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <iframe
        src={embed.embedSrc}
        title={title}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}
