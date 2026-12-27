import { tokenizeMentions } from "@shared/mentions";

export function MentionText({ text }: { text: string }) {
  const tokens = tokenizeMentions(text);
  return (
    <>
      {tokens.map((t, i) =>
        t.kind === "mention" ? (
          <strong key={i} className="mention">
            @{t.value}
          </strong>
        ) : (
          <span key={i}>{t.value}</span>
        ),
      )}
    </>
  );
}
