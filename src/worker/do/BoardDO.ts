import type { Attachment, PollView, Post, RealtimeEvent } from "@shared/types";
import { POLL_ATTACHMENT_TYPE } from "@shared/types";
import { PublicGeocodeGate } from "../lib/publicGeocode";

type ShareModeName = "view" | "edit" | "submit";

type SocketView = {
  owner: boolean;
  authorKey: string;
  shareMode: ShareModeName | null;
  breakoutSectionId: string | null;
};

export class BoardDurableObject {
  private sessions = new Set<WebSocket>();
  private geocode?: PublicGeocodeGate;
  private whiteboardWrites:number[]=[];

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    this.ctx.getWebSockets().forEach((ws) => this.sessions.add(ws));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/geocode" && request.method === "GET") {
      if (this.ctx.id.toString() !== this.env.BOARD_DO.idFromName("system:map-geocode").toString()) return new Response("Not found", { status: 404 });
      return (this.geocode ??= new PublicGeocodeGate()).lookup(url.searchParams.get("q") || "");
    }

    if(url.pathname==="/whiteboard-write-slot"&&request.method==="POST"){
      const now=Date.now();
      this.whiteboardWrites=this.whiteboardWrites.filter(t=>t>now-600000);
      const recent=this.whiteboardWrites.filter(t=>t>now-1000);
      if(recent.length>=2||this.whiteboardWrites.length>=300){
        const retry=Math.max(1,Math.ceil(((recent.length>=2?recent[0]+1000:this.whiteboardWrites[0]+600000)-now)/1000));
        return new Response(null,{status:429,headers:{"retry-after":String(retry)}});
      }
      this.whiteboardWrites.push(now);
      return new Response(null,{status:204});
    }
    if (request.headers.get("Upgrade") === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment(socketViewFromUrl(url));
      this.sessions.add(server);
      server.send(JSON.stringify({ type: "hello", boardId: url.searchParams.get("boardId") }));
      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === "POST" && url.pathname.endsWith("/broadcast")) {
      const event = (await request.json()) as RealtimeEvent;
      this.broadcast(event);
      return Response.json({ ok: true });
    }

    return new Response("Not found", { status: 404 });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    // Clients can ping; ignore application messages (mutations go through HTTP API)
    if (typeof message === "string" && message === "ping") {
      ws.send("pong");
    }
  }

  webSocketClose(ws: WebSocket) {
    this.sessions.delete(ws);
  }

  webSocketError(ws: WebSocket) {
    this.sessions.delete(ws);
  }

  private broadcast(event: RealtimeEvent) {
    for (const ws of this.ctx.getWebSockets()) {
      const view = readSocketView(ws);
      if (!socketMayReceive(view, event)) continue;
      try {
        ws.send(
          JSON.stringify(
            frameForSocket(event, {
              owner: view?.owner === true,
              authorKey: view?.authorKey ?? "",
            }),
          ),
        );
      } catch {
        // ignore closed sockets
      }
    }
  }
}

export async function broadcastToBoard(
  env: Env,
  boardId: string,
  event: RealtimeEvent,
): Promise<void> {
  try {
    const id = env.BOARD_DO.idFromName(boardId);
    const stub = env.BOARD_DO.get(id);
    await stub.fetch("https://do/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
    });
  } catch (err) {
    console.error("broadcast failed", err);
  }
}

function socketViewFromUrl(url: URL): SocketView {
  const owner = url.searchParams.get("owner") === "1";
  const share = url.searchParams.get("shareMode");
  const shareMode: ShareModeName | null =
    share === "view" || share === "edit" || share === "submit" ? share : null;
  const breakout = url.searchParams.get("breakoutSectionId");
  return {
    owner,
    authorKey: url.searchParams.get("authorKey") || "",
    shareMode: owner ? null : shareMode,
    breakoutSectionId: owner || !breakout ? null : breakout,
  };
}

function readSocketView(ws: WebSocket): SocketView | null {
  const raw = ws.deserializeAttachment() as Partial<SocketView> | null;
  if (!raw || typeof raw !== "object") return null;
  const share = raw.shareMode;
  const shareMode: ShareModeName | null =
    share === "view" || share === "edit" || share === "submit" ? share : null;
  const breakout =
    typeof raw.breakoutSectionId === "string" && raw.breakoutSectionId
      ? raw.breakoutSectionId
      : null;
  return {
    owner: raw.owner === true,
    authorKey: typeof raw.authorKey === "string" ? raw.authorKey : "",
    shareMode: raw.owner === true ? null : shareMode,
    breakoutSectionId: raw.owner === true ? null : breakout,
  };
}

function socketMayReceive(view: SocketView | null, event: RealtimeEvent): boolean {
  if (!view || view.owner) return true;
  if (event.type === "whiteboard.changed" && (view.breakoutSectionId || view.shareMode === "submit")) return false;
  if (view.breakoutSectionId && !breakoutAllows(event, view.breakoutSectionId)) return false;
  if (view.shareMode === "submit" && !submitAllows(event, view.authorKey)) return false;
  return true;
}

function breakoutAllows(event: RealtimeEvent, sectionId: string): boolean {
  switch (event.type) {
    case "post.created":
    case "post.updated":
    case "post.moved":
      return event.post.sectionId === sectionId;
    case "post.deleted":
    case "comment.created":
    case "comment.deleted":
    case "reaction.updated":
    case "poll.updated":
      return event.sectionId === sectionId;
    case "section.created":
    case "section.updated":
      return event.section.id === sectionId;
    case "section.deleted":
      return event.sectionId === sectionId;
    default:
      return true;
  }
}

function submitAllows(event: RealtimeEvent, authorKey: string): boolean {
  switch (event.type) {
    case "post.created":
    case "post.updated":
    case "post.moved":
      return Boolean(event.post.authorKey) && event.post.authorKey === authorKey;
    case "post.deleted":
      return Boolean(event.authorKey) && event.authorKey === authorKey;
    case "comment.created":
    case "comment.deleted":
    case "reaction.updated":
    case "poll.updated":
      return Boolean(event.postAuthorKey) && event.postAuthorKey === authorKey;
    default:
      return true;
  }
}

/** Class sees tallies only after close, or after an author_reveal publish. */
function classMaySeePoll(poll: {
  closed?: boolean;
  resultVisibility?: string;
  resultsVisible?: boolean;
}): boolean {
  if (poll.closed === true) return true;
  return poll.resultVisibility === "author_reveal" && poll.resultsVisible === true;
}

function attachmentMayReveal(attachments: Attachment[]): boolean {
  for (const attachment of attachments) {
    if (attachment.type !== POLL_ATTACHMENT_TYPE || !attachment.poll) continue;
    if (classMaySeePoll(attachment.poll)) return true;
  }
  return false;
}

function stripCorrectOptionId(attachments: Attachment[]): Attachment[] {
  return attachments.map((attachment) => {
    if (attachment.type !== POLL_ATTACHMENT_TYPE || !attachment.poll?.correctOptionId) {
      return attachment;
    }
    const poll = { ...attachment.poll };
    delete poll.correctOptionId;
    return { ...attachment, poll };
  });
}

function quizAnswer(poll: PollView, attachments: Attachment[]): string | undefined {
  if (poll.correctOptionId) return poll.correctOptionId;
  for (const attachment of attachments) {
    if (attachment.type === POLL_ATTACHMENT_TYPE && attachment.poll?.correctOptionId) {
      return attachment.poll.correctOptionId;
    }
  }
  return undefined;
}

function toClassPoll(poll: PollView, attachments: Attachment[]): PollView {
  const see = classMaySeePoll(poll);
  const answer = see ? quizAnswer(poll, attachments) : undefined;
  return {
    mode: poll.mode,
    options: poll.options.map((option) => ({
      id: option.id,
      label: option.label,
      ...(see ? { count: option.count ?? 0 } : {}),
    })),
    hasVoted: false,
    myOptionIds: [],
    showResults: see,
    canRevealResults: false,
    resultsVisible: poll.resultsVisible,
    resultVisibility: poll.resultVisibility,
    closed: poll.closed,
    canClose: false,
    canVote: !poll.closed,
    peeking: false,
    ...(poll.question ? { question: poll.question } : {}),
    ...(see
      ? {
          totalVoters: poll.totalVoters ?? 0,
          leadingOptionIds: poll.leadingOptionIds ?? [],
          ...(answer ? { correctOptionId: answer } : {}),
        }
      : {}),
  };
}

function classPost(post: Post, viewerKey: string): Post {
  const see = post.poll ? classMaySeePoll(post.poll) : attachmentMayReveal(post.attachments);
  const mine = Boolean(post.authorKey) && post.authorKey === viewerKey;
  const next: Post = {
    ...post,
    mine,
    attachments: see ? post.attachments : stripCorrectOptionId(post.attachments),
    ...(post.poll ? { poll: toClassPoll(post.poll, post.attachments) } : {}),
    ...(post.reactions
      ? { reactions: post.reactions.map((row) => ({ emoji: row.emoji, count: row.count, reacted: false })) }
      : {}),
  };
  delete next.authorKey;
  return next;
}

type SocketIdentity = { owner: boolean; authorKey: string };

/** Owner and the post author keep the caller poll and reaction bits. */
function framePost(post: Post, socket: SocketIdentity): Post {
  const mine = Boolean(post.authorKey) && post.authorKey === socket.authorKey;
  if (socket.owner || mine) {
    const next: Post = { ...post, mine };
    if (socket.owner && post.authorKey !== socket.authorKey && next.poll) {
      next.poll = { ...next.poll, hasVoted: false, myOptionIds: [] };
    }
    if (!socket.owner) delete next.authorKey;
    return next;
  }
  return classPost(post, socket.authorKey);
}

function frameForSocket(event: RealtimeEvent, socket: SocketIdentity): RealtimeEvent {
  switch (event.type) {
    case "post.created":
    case "post.updated":
    case "post.moved":
      return { ...event, post: framePost(event.post, socket) };
    case "post.deleted": {
      const { authorKey: _authorKey, sectionId: _sectionId, ...rest } = event;
      return rest;
    }
    case "comment.created":
    case "comment.deleted": {
      const { postAuthorKey: _postAuthorKey, sectionId: _sectionId, ...rest } = event;
      return rest;
    }
    case "reaction.updated": {
      return {
        type: "reaction.updated",
        postId: event.postId,
        emoji: event.emoji,
        count: event.count,
        reactions: event.reactions.map((row) => ({ emoji: row.emoji, count: row.count })),
      };
    }
    case "poll.updated": {
      const see = classMaySeePoll(event);
      const next: RealtimeEvent = {
        type: "poll.updated",
        postId: event.postId,
        resultsVisible: event.resultsVisible,
        ...(event.closed !== undefined ? { closed: event.closed } : {}),
      };
      if (see && event.tallies && event.voterCount !== undefined) {
        return { ...next, tallies: event.tallies, voterCount: event.voterCount };
      }
      return next;
    }
    case "sync":
      return {
        ...event,
        snapshot: {
          ...event.snapshot,
          posts: event.snapshot.posts.map((post) => framePost(post, socket)),
        },
      };
    default:
      return event;
  }
}
