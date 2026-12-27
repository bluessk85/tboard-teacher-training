import { useState } from "react";

type Props = {
  readonly src: string;
  readonly className?: string;
};

/**
 * OG / remote thumbs often 403 (e.g. Google Docs googleusercontent).
 * Drop the img on error so :has(img) layouts collapse cleanly.
 */
export function SafeOgImage({ src, className }: Props) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;
  return (
    <img
      className={className}
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}
