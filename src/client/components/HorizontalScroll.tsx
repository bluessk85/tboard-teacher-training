import { useRef, type ReactNode } from "react";
import { useHorizontalWheelScroll } from "../hooks/useHorizontalWheelScroll";

/** Horizontal scroller with a visible bottom scrollbar. Plain wheel stays vertical. */
export function HorizontalScroll({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useHorizontalWheelScroll(ref);
  return (
    <div ref={ref} className={`h-scroll ${className || ""}`.trim()}>
      {children}
    </div>
  );
}
