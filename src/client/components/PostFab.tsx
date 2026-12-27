import { Icon } from "./Icon";

type Props = {
  onClick: () => void;
  className?: string;
  label?: string;
};

export function PostFab({ onClick, className = "", label = "글 쓰기" }: Props) {
  return (
    <button
      type="button"
      className={`fab ${className}`.trim()}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <Icon name="plus" size={22} />
      <span className="fab-label">{label}</span>
    </button>
  );
}
