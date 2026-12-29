import { IG_GRAPH_BASE } from "./instagramOAuth";

/**
 * Comment management for the connected creator's own posts. Everything here
 * requires instagram_business_manage_comments.
 */

const BASE = `${IG_GRAPH_BASE}/v25.0`;

export type IgReply = {
  id: string;
  text?: string;
  timestamp?: string;
  username?: string;
};

export type IgComment = IgReply & { replies: IgReply[] };

async function call<T>(
  path: string,
  method: "GET" | "POST" | "DELETE",
  accessToken: string,
  params: Record<string, string> = {}
): Promise<T> {
  const u = new URL(`${BASE}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", accessToken);
  const res = await fetch(u.toString(), { method });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) {
    throw new Error(body?.error?.message ?? `Instagram request failed (${res.status})`);
  }
  return body as T;
}

type RawComment = {
  id: string;
  text?: string;
  timestamp?: string;
  username?: string;
  from?: { username?: string };
  parent_id?: string;
  replies?: { data?: RawComment[] };
};

/**
 * Instagram lists replies twice: nested under their parent and again at the
 * top level. The username can also be missing from one of the two copies, so
 * keep the nested one and fill in its username from the other.
 */
export function toCommentThreads(raw: RawComment[]): IgComment[] {
  const names = new Map<string, string>();
  const replyIds = new Set<string>();
  for (const c of raw) {
    for (const item of [c, ...(c.replies?.data ?? [])]) {
      const name = item.username ?? item.from?.username;
      if (name) names.set(item.id, name);
    }
    for (const r of c.replies?.data ?? []) replyIds.add(r.id);
  }
  const clean = (c: RawComment): IgReply => ({
    id: c.id,
    text: c.text,
    timestamp: c.timestamp,
    username: names.get(c.id)
  });
  return raw
    .filter((c) => !c.parent_id && !replyIds.has(c.id))
    .map((c) => ({ ...clean(c), replies: (c.replies?.data ?? []).map(clean) }));
}

export async function fetchIgComments(
  mediaId: string,
  accessToken: string
): Promise<IgComment[]> {
  const fields = "id,text,timestamp,username,from,parent_id";
  const body = await call<{ data?: RawComment[] }>(`${mediaId}/comments`, "GET", accessToken, {
    fields: `${fields},replies{${fields}}`,
    limit: "50"
  });
  return toCommentThreads(body.data ?? []);
}

export async function addIgComment(
  mediaId: string,
  message: string,
  accessToken: string
): Promise<string> {
  const body = await call<{ id: string }>(`${mediaId}/comments`, "POST", accessToken, { message });
  return body.id;
}

export async function addIgReply(
  commentId: string,
  message: string,
  accessToken: string
): Promise<string> {
  const body = await call<{ id: string }>(`${commentId}/replies`, "POST", accessToken, { message });
  return body.id;
}

export async function deleteIgComment(commentId: string, accessToken: string): Promise<void> {
  await call(commentId, "DELETE", accessToken);
}

/**
 * Instagram's API has no way to change a posted comment's text, so an edit
 * posts the new text and then removes the old comment. Posting first means a
 * failure never loses the original; if the removal fails, the new copy is
 * taken down again so the post isn't left with both.
 */
export async function editIgComment(opts: {
  mediaId: string;
  commentId: string;
  /** Set when the comment being edited is a reply. */
  parentId: string | null;
  message: string;
  accessToken: string;
}): Promise<void> {
  const { mediaId, commentId, parentId, message, accessToken } = opts;
  const newId = parentId
    ? await addIgReply(parentId, message, accessToken)
    : await addIgComment(mediaId, message, accessToken);
  try {
    await deleteIgComment(commentId, accessToken);
  } catch (e) {
    await deleteIgComment(newId, accessToken).catch(() => {});
    throw e;
  }
}
