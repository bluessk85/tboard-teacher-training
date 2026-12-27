import { useMemo } from "react";
import { api } from "../lib/api";
import type { BoardPage, CanvasObject } from "@shared/types";

type Options = {
  slug: string;
  canWrite: boolean;
  isOwner: boolean;
  pageCount: number;
};

export function useSandboxBoardActions({ slug, canWrite, isOwner, pageCount }: Options) {
  return useMemo(
    () => ({
      onCreatePage: canWrite
        ? async () => {
            const { page } = await api.createBoardPage(slug, String(pageCount + 1).padStart(2, "0"));
            return page;
          }
        : undefined,
      onDeletePage: isOwner
        ? async (pageId: string) => {
            await api.deleteBoardPage(pageId);
          }
        : undefined,
      onRenamePage: isOwner
        ? async (pageId: string, title: string) => {
            await api.updateBoardPage(pageId, { title });
          }
        : undefined,
      onReorderPages: isOwner
        ? async (ids: string[]) => {
            await Promise.all(ids.map((id, position) => api.updateBoardPage(id, { position })));
          }
        : undefined,
      onCreateCanvasObject: canWrite
        ? async (input: {
            pageId: string;
            type: CanvasObject["type"];
            x: number;
            y: number;
            w?: number | null;
            h?: number | null;
            style?: CanvasObject["style"];
            content?: CanvasObject["content"];
          }) => {
            const { object } = await api.createCanvasObject(slug, input);
            return object;
          }
        : undefined,
      onUpdateCanvasObject: canWrite
        ? async (
            id: string,
            patch: Partial<{
              x: number;
              y: number;
              w: number | null;
              h: number | null;
              z: number;
              style: CanvasObject["style"];
              content: CanvasObject["content"];
            }>,
          ) => {
            await api.updateCanvasObject(id, patch);
          }
        : undefined,
      onDeleteCanvasObject: canWrite
        ? async (id: string) => {
            await api.deleteCanvasObject(id);
          }
        : undefined,
      onBatchCanvasObjects: canWrite
        ? async (
            pageId: string,
            objects: {
              type: CanvasObject["type"];
              x: number;
              y: number;
              w?: number | null;
              h?: number | null;
              z?: number;
              style?: CanvasObject["style"];
              content?: CanvasObject["content"];
            }[],
          ) => {
            const { objects: created } = await api.batchCreateCanvasObjects(slug, pageId, objects);
            return created;
          }
        : undefined,
    }),
    [slug, canWrite, isOwner, pageCount],
  );
}

export type SandboxBoardActions = ReturnType<typeof useSandboxBoardActions>;
