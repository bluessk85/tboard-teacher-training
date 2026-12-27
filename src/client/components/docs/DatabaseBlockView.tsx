import { createContext, useContext } from "react";
import { NodeViewWrapper } from "@tiptap/react";
import type { DocDatabase } from "@shared/docDatabase";
import { DocDatabaseTable } from "../DocDatabaseTable";

type DbCtx = {
  disabled: boolean;
  shared: boolean;
  byId: Map<string, DocDatabase>;
};

export const DocsDbContext = createContext<DbCtx>({
  disabled: false,
  shared: false,
  byId: new Map(),
});

export function DatabaseBlockView({ node }: { node: { attrs: { databaseId?: string } } }) {
  const ctx = useContext(DocsDbContext);
  const databaseId = node.attrs.databaseId || "";
  const snapshot = ctx.shared ? (ctx.byId.get(databaseId) ?? null) : undefined;
  return (
    <NodeViewWrapper className="docs-db-node">
      {databaseId ? (
        <DocDatabaseTable databaseId={databaseId} disabled={ctx.disabled} snapshot={snapshot} />
      ) : (
        <p className="docs-save">데이터베이스</p>
      )}
    </NodeViewWrapper>
  );
}
