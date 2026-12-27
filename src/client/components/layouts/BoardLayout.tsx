import type { Board, BoardSettings, Connection, Post, Section, BoardPage, CanvasObject } from "@shared/types";
import { WallLayout } from "./WallLayout";
import { ColumnsLayout } from "./ColumnsLayout";
import { RowsLayout, TimelineLayout } from "./RowsLayout";
import { GridLayout, StreamLayout } from "./GridLayout";
import { MapLayout } from "./MapLayout";
import { TableLayout } from "./TableLayout";
import { SandboxLayout } from "./SandboxLayout";
import { sectionsEnabledForFormat } from "@shared/boardAccess";
import type { LayoutProps } from "./layoutProps";

export type { BaseLayoutProps, LayoutProps, SandboxLayoutProps } from "./layoutProps";

export function BoardLayout(props: LayoutProps) {
  const sectionsEnabled = sectionsEnabledForFormat(
    props.board.format,
    props.board.settings.sectionsEnabled,
  );

  const common = { ...props, sectionsEnabled };

  switch (props.board.format) {
    case "columns":
      return <ColumnsLayout {...common} />;
    case "grid":
      return <GridLayout {...common} />;
    case "stream":
      return <StreamLayout {...common} />;
    case "rows":
      return <RowsLayout {...common} />;
    case "timeline":
      return <TimelineLayout {...common} />;
    case "map":
      return <MapLayout {...common} />;
    case "table":
      return <TableLayout {...common} />;
    case "sandbox":
      return (
        <SandboxLayout
          {...common}
          pages={props.pages || []}
          canvasObjects={props.canvasObjects || []}
          onCreatePage={props.onCreatePage}
          onDeletePage={props.onDeletePage}
          onRenamePage={props.onRenamePage}
          onReorderPages={props.onReorderPages}
          onCreateCanvasObject={props.onCreateCanvasObject ?? (async () => undefined)}
          onUpdateCanvasObject={props.onUpdateCanvasObject ?? (async () => undefined)}
          onDeleteCanvasObject={props.onDeleteCanvasObject ?? (async () => undefined)}
          onBatchCanvasObjects={props.onBatchCanvasObjects ?? (async () => undefined)}
        />
      );
    case "wall":
    default:
      return <WallLayout {...common} />;
  }
}
