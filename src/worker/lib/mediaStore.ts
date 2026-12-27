import { WHITEBOARD_STORAGE_PREFIX } from "@shared/whiteboardArchive";
export type StoredMedia = {
  readonly bytes: ArrayBuffer;
  readonly contentType: string;
  readonly name: string;
};

export type PutMediaInput = {
  readonly key: string;
  readonly bytes: ArrayBuffer;
  readonly contentType: string;
  readonly name: string;
};

export function hasMediaStore(env: Env): boolean {
  return Boolean(env.MEDIA || env.MEDIA_KV);
}

export async function putMedia(env: Env, input: PutMediaInput): Promise<"r2" | "kv"> {
  if (env.MEDIA) {
    await env.MEDIA.put(input.key, input.bytes, {
      httpMetadata: { contentType: input.contentType },
      customMetadata: { name: input.name },
    });
    return "r2";
  }
  if (env.MEDIA_KV) {
    await env.MEDIA_KV.put(input.key, input.bytes, {
      metadata: { name: input.name, type: input.contentType },
    });
    return "kv";
  }
  throw new Error("Media storage is not configured");
}

export class MediaReadLimitError extends Error {}

export async function getMedia(
  env: Pick<Env, "MEDIA" | "MEDIA_KV">,
  key: string,
  maxBytes = Number.POSITIVE_INFINITY,
): Promise<StoredMedia | null> {
  // Board-bound archives are available ONLY through dedicated permission-gated routes.
  if (key.startsWith(WHITEBOARD_STORAGE_PREFIX)) return null;
  if (env.MEDIA) {
    const obj = await env.MEDIA.get(key);
    if (obj) {
      if (obj.size > maxBytes) throw new MediaReadLimitError();
      const bytes = await obj.arrayBuffer();
      return {
        bytes,
        contentType: obj.httpMetadata?.contentType || "application/octet-stream",
        name: obj.customMetadata?.name || key,
      };
    }
    // Fall through: files uploaded before R2 was bound still live in MEDIA_KV.
  }
  if (env.MEDIA_KV) {
    const got = await env.MEDIA_KV.getWithMetadata<{ name?: string; type?: string }>(
      key,
      "arrayBuffer",
    );
    if (!got.value) return null;
    if (got.value.byteLength > maxBytes) throw new MediaReadLimitError();
    return {
      bytes: got.value,
      contentType: got.metadata?.type || "application/octet-stream",
      name: got.metadata?.name || key,
    };
  }
  return null;
}
