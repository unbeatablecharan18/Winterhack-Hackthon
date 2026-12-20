import { fetchAuthSession } from "aws-amplify/auth";

const API_URL = import.meta.env.VITE_API_URL?.replace(/\/$/, "");


export interface GroupSummary {
  groupId: string;
  groupName: string;
  status: "OPEN" | "DRAWN" | "CANCELLED";
  budgetAmount: number;
  currency: string;
  exchangeDate: string;
  memberCount: number;
  maxParticipants?: number;
  drawVersion: number;
  role: "ORGANIZER" | "PARTICIPANT";
}

export interface Participant {
  userId: string;
  displayName: string;
  role: string;
  status: string;
}

export interface OwnWishlist {
  wishlistItems: string[];
  interests: string[];
}

export interface RevealResult {
  drawVersion: number;
  group: {
    groupName: string;
    budgetAmount: number;
    currency: string;
    exchangeDate: string;
  };
  recipient: {
    displayName: string;
    wishlistItems: string[];
    interests: string[];
  };
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!API_URL) throw new Error("Missing VITE_API_URL.");
  const session = await fetchAuthSession();
  const token = session.tokens?.accessToken?.toString();
  if (!token) throw new Error("Your sign-in session has expired. Please sign in again.");

  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...init.headers,
    },
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.message ?? `Request failed (${response.status}).`);
  }
  return payload as T;
}

export const api = {
  listGroups: () => request<{ groups: GroupSummary[] }>("/groups"),

  createGroup: (input: {
    groupName: string;
    displayName: string;
    budgetAmount: number;
    currency: string;
    exchangeDate: string;
    maxParticipants: number;
  }) => request<{ groupId: string; groupName: string; inviteToken: string; status: string }>("/groups", {
    method: "POST", body: JSON.stringify(input),
  }),

  joinGroup: (groupId: string, input: {
    inviteToken: string;
    displayName: string;
    wishlistItems: string[];
    interests: string[];
  }) => request<{ groupId: string; message: string }>(`/groups/${encodeURIComponent(groupId)}/join`, {
    method: "POST", body: JSON.stringify(input),
  }),

  renewInvite: (groupId: string) => request<{groupId:string;groupName:string;inviteToken:string}>(`/groups/${encodeURIComponent(groupId)}/invite`, {method:"POST", body:"{}"}),
  progress: (groupId: string) => request<{memberCount:number;wishlistCount:number}>(`/groups/${encodeURIComponent(groupId)}/progress`),
  participants: (groupId: string) => request<{ participants: Participant[] }>(`/groups/${encodeURIComponent(groupId)}/participants`),

  ownWishlist: (groupId: string) => request<OwnWishlist>(`/groups/${encodeURIComponent(groupId)}/wishlist`),

  updateWishlist: (groupId: string, input: { wishlistItems: string[]; interests: string[] }) =>
    request<{ message: string }>(`/groups/${encodeURIComponent(groupId)}/wishlist`, {
      method: "PUT", body: JSON.stringify(input),
    }),

  getConstraints: (groupId: string) => request<{ blockedPairs: [string, string][] }>(`/groups/${encodeURIComponent(groupId)}/constraints`),

  setConstraints: (groupId: string, blockedPairs: [string, string][]) =>
    request<{ message: string; blockedPairs: number }>(`/groups/${encodeURIComponent(groupId)}/constraints`, {
      method: "PUT", body: JSON.stringify({ blockedPairs }),
    }),

  assign: (groupId: string) => request<{ message: string; participantCount: number; drawVersion: number }>(
    `/groups/${encodeURIComponent(groupId)}/assign`, { method: "POST", body: "{}" },
  ),

  recoverDropout: (groupId: string, participantId: string, expectedDrawVersion: number) =>
    request<{ message: string; participantCount: number; drawVersion: number; changedCount: number }>(
      `/groups/${encodeURIComponent(groupId)}/dropout`, { method: "POST", body: JSON.stringify({ participantId, expectedDrawVersion }) }),

  reveal: (groupId: string) => request<RevealResult>(`/groups/${encodeURIComponent(groupId)}/reveal`),

  suggest: (groupId: string, useAI = false) => request<{
    drawVersion: number;
    wishlistThemes: string[];
    suggestions: { name: string; category: string; estimatedPrice: number; reason: string; matchScore?: number | null }[];
    currency: string;
    budgetAmount: number;
    disclaimer: string;
    source: "local" | "bedrock";
    method?: "tfidf" | "catalog-fallback";
    priceBasis?: "inr-estimate" | "budget-allocation";
    catalogSize?: number;
  }>("/ai/suggest", { method: "POST", body: JSON.stringify({ groupId, useAI }) }),
};
