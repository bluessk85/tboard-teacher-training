import type { BoardFormat } from "@shared/types";

type Props = {
  readonly format: BoardFormat;
};

function Paper({
  x,
  y,
  w,
  h,
  rotate = 0,
}: {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rotate?: number;
}) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      rx={5}
      fill="#fff"
      stroke="rgba(28,25,23,0.16)"
      strokeWidth={1.2}
      transform={rotate ? `rotate(${rotate} ${cx} ${cy})` : undefined}
    />
  );
}

function WallThumb() {
  return (
    <>
      <Paper x={28} y={22} w={72} h={58} rotate={-8} />
      <Paper x={78} y={18} w={70} h={62} rotate={4} />
      <Paper x={52} y={38} w={76} h={56} />
    </>
  );
}

function ColumnsThumb() {
  return (
    <>
      <Paper x={18} y={16} w={50} h={80} />
      <Paper x={75} y={16} w={50} h={80} />
      <Paper x={132} y={16} w={50} h={80} />
      <rect x={26} y={26} width={34} height={14} rx={3} fill="rgba(15,118,110,0.18)" />
      <rect x={83} y={26} width={34} height={14} rx={3} fill="rgba(15,118,110,0.18)" />
      <rect x={140} y={26} width={34} height={14} rx={3} fill="rgba(15,118,110,0.18)" />
      <Paper x={24} y={46} w={38} h={20} />
      <Paper x={24} y={70} w={38} h={18} />
      <Paper x={81} y={46} w={38} h={18} />
      <Paper x={138} y={46} w={38} h={22} />
    </>
  );
}

function GridThumb() {
  return (
    <>
      <Paper x={22} y={16} w={72} h={38} />
      <Paper x={106} y={16} w={72} h={38} />
      <Paper x={22} y={60} w={72} h={38} />
      <Paper x={106} y={60} w={72} h={38} />
    </>
  );
}

function StreamThumb() {
  return (
    <>
      <Paper x={28} y={14} w={144} h={26} />
      <Paper x={28} y={44} w={144} h={26} />
      <Paper x={28} y={74} w={144} h={26} />
    </>
  );
}

function RowsThumb() {
  return (
    <>
      <Paper x={16} y={18} w={52} h={34} />
      <Paper x={74} y={18} w={52} h={34} />
      <Paper x={132} y={18} w={52} h={34} />
      <Paper x={16} y={62} w={52} h={34} />
      <Paper x={74} y={62} w={52} h={34} />
      <Paper x={132} y={62} w={52} h={34} />
    </>
  );
}

function TimelineThumb() {
  return (
    <>
      <line x1={100} y1={10} x2={100} y2={102} stroke="#0f766e" strokeWidth={2} />
      <circle cx={100} cy={28} r={4} fill="#0f766e" />
      <circle cx={100} cy={56} r={4} fill="#0f766e" />
      <circle cx={100} cy={84} r={4} fill="#0f766e" />
      <Paper x={18} y={16} w={70} h={24} />
      <Paper x={112} y={44} w={70} h={24} />
      <Paper x={18} y={72} w={70} h={24} />
    </>
  );
}

function MapThumb() {
  return (
    <>
      <ellipse cx={100} cy={58} rx={62} ry={38} fill="rgba(15,118,110,0.12)" stroke="rgba(15,118,110,0.35)" strokeWidth={1.4} />
      <path
        d="M100 28c-11 0-20 9-20 20 0 16 20 36 20 36s20-20 20-36c0-11-9-20-20-20z"
        fill="#0f766e"
      />
      <circle cx={100} cy={48} r={6} fill="#fff" />
    </>
  );
}

function TableThumb() {
  return (
    <>
      <Paper x={24} y={16} w={152} h={80} />
      <rect x={24} y={16} width={152} height={16} rx={5} fill="rgba(15,118,110,0.22)" />
      <line x1={24} y1={48} x2={176} y2={48} stroke="rgba(28,25,23,0.12)" />
      <line x1={24} y1={64} x2={176} y2={64} stroke="rgba(28,25,23,0.12)" />
      <line x1={24} y1={80} x2={176} y2={80} stroke="rgba(28,25,23,0.12)" />
      <line x1={74} y1={16} x2={74} y2={96} stroke="rgba(28,25,23,0.1)" />
      <line x1={124} y1={16} x2={124} y2={96} stroke="rgba(28,25,23,0.1)" />
    </>
  );
}

function SandboxThumb() {
  return (
    <>
      <Paper x={22} y={22} w={58} h={36} rotate={-6} />
      <Paper x={108} y={18} w={64} h={28} rotate={8} />
      <ellipse cx={70} cy={78} rx={22} ry={16} fill="#fff" stroke="rgba(28,25,23,0.16)" strokeWidth={1.2} />
      <Paper x={108} y={58} w={54} h={36} />
    </>
  );
}

function schematic(format: BoardFormat) {
  switch (format) {
    case "wall":
      return <WallThumb />;
    case "columns":
      return <ColumnsThumb />;
    case "grid":
      return <GridThumb />;
    case "stream":
      return <StreamThumb />;
    case "rows":
      return <RowsThumb />;
    case "timeline":
      return <TimelineThumb />;
    case "map":
      return <MapThumb />;
    case "table":
      return <TableThumb />;
    case "sandbox":
      return <SandboxThumb />;
  }
}

export function FormatThumb({ format }: Props) {
  return (
    <svg
      className="format-thumb"
      viewBox="0 0 200 112"
      aria-hidden="true"
      focusable="false"
    >
      {schematic(format)}
    </svg>
  );
}
