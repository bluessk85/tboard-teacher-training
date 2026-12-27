import type { BoardSettings, ReactionStyle } from "./types";

export const REACTION_STYLES = ["emoji", "like", "star", "vote", "off"] as const;

export const EMOJI_REACTIONS = ["❤️", "👍", "🔥", "😂", "🎉", "⭐"] as const;

/** Undefined commentsEnabled keeps comments on for existing boards. */
export function isCommentsEnabled(settings: Pick<BoardSettings, "commentsEnabled">): boolean {
  return settings.commentsEnabled !== false;
}

export function parseReactionStyle(value: unknown): ReactionStyle {
  for (const style of REACTION_STYLES) {
    if (value === style) return style;
  }
  return "emoji";
}

export function reactionEmojis(style: ReactionStyle): readonly string[] {
  switch (style) {
    case "off":
      return [];
    case "like":
      return ["❤️"];
    case "star":
      return ["⭐"];
    case "vote":
      return ["👍", "👎"];
    case "emoji":
      return EMOJI_REACTIONS;
    default: {
      const _exhaustive: never = style;
      return _exhaustive;
    }
  }
}

export function isAllowedReaction(style: ReactionStyle, emoji: string): boolean {
  return reactionEmojis(style).includes(emoji);
}

/** Hide the 댓글 toggle only when comments are off and the thread is empty. */
export function showCommentThreadToggle(opts: {
  readonly commentsEnabled: boolean;
  readonly commentCount: number;
}): boolean {
  return opts.commentsEnabled || opts.commentCount > 0;
}
