export const ICON_NAMES = [
  "more",
  "grip",
  "star",
  "starFill",
  "back",
  "close",
  "plus",
  "chevronLeft",
  "chevronRight",
  "search",
  "share",
  "play",
  "comment",
  "emojiPlus",
  "link",
  "qr",
  "code",
  "print",
  "photo",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

type Props = {
  readonly name: IconName;
  readonly size?: number;
  readonly className?: string;
};

function Glyph({ name }: { readonly name: IconName }) {
  switch (name) {
    case "more":
      return (
        <>
          <circle cx="6" cy="12" r="1.7" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" />
          <circle cx="18" cy="12" r="1.7" fill="currentColor" stroke="none" />
        </>
      );
    case "grip":
      return (
        <>
          <circle cx="9" cy="7" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="15" cy="7" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="9" cy="12" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="15" cy="12" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="9" cy="17" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="15" cy="17" r="1.35" fill="currentColor" stroke="none" />
        </>
      );
    case "star":
      return (
        <polygon points="12 3.2 14.7 9.1 21.2 9.6 16.3 13.8 17.9 20.3 12 16.8 6.1 20.3 7.7 13.8 2.8 9.6 9.3 9.1" />
      );
    case "starFill":
      return (
        <polygon
          points="12 3.2 14.7 9.1 21.2 9.6 16.3 13.8 17.9 20.3 12 16.8 6.1 20.3 7.7 13.8 2.8 9.6 9.3 9.1"
          fill="currentColor"
          stroke="none"
        />
      );
    case "back":
      return <polyline points="15 5 8 12 15 19" />;
    case "close":
      return (
        <>
          <line x1="6" y1="6" x2="18" y2="18" />
          <line x1="18" y1="6" x2="6" y2="18" />
        </>
      );
    case "plus":
      return (
        <>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </>
      );
    case "chevronLeft":
      return <polyline points="15 5 8 12 15 19" />;
    case "search":
      return <><circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 5 5" /></>;
    case "share":
      return <path d="M14 4v5C7 9 4 13 3 20c3-4 6-6 11-6v5l7-8-7-7Z" />;
    case "play":
      return <path d="M7 4.5v15l12-7.5-12-7.5Z" />;
    case "comment":
      return <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.6-3A7.5 7.5 0 1 1 20 11.5Z" />;
    case "emojiPlus":
      return <><path d="M20 12.2a8 8 0 1 1-8.2-8.2M8 14c2 2 4 2 6 0M8.5 10h.01M13.5 10h.01M18 3v6m-3-3h6" /></>;
    case "link":
      return <path d="m10 14 4-4m-.5-3.5 2-2a3.5 3.5 0 0 1 5 5l-3 3a3.5 3.5 0 0 1-5 0m-2-1a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l2-2" />;
    case "qr":
      return <path d="M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zm12 0h3v3h3v3h-6zM21 15h.01" />;
    case "code":
      return <path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-11-2 12" />;
    case "photo":
      return <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8" cy="9" r="1.5" /><path d="m4 17 5-4 3 2 4-5 4 5" /></>;
    case "print":
      return <path d="M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7zM7 11.5h.01" />;
    case "chevronRight":
      return <polyline points="9 5 16 12 9 19" />;
  }
}

export function Icon({ name, size = 16, className = "" }: Props) {
  return (
    <svg
      className={`icon icon-${name}${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <Glyph name={name} />
    </svg>
  );
}
