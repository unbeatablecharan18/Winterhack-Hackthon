import { createHash } from "node:crypto";
import { validateAssignments, type AssignmentMap } from "./matching.js";

export interface RecoveryResult {
  assignments: AssignmentMap;
  changedCount: number;
}

/**
 * Exact minimum-cost perfect bipartite matching. Each surviving giver pays 0
 * for keeping their current recipient, 1 for changing. Self and blocked
 * matches are forbidden. Hungarian algorithm O(n^3), O(n^2) storage.
 * Seeded ordering breaks ties without changing the optimum cost; it does not
 * imply uniform sampling of all equally optimal matchings.
 */
export function recoverAssignments(
  survivingIds: string[],
  previous: AssignmentMap,
  blockedByGiver: Record<string, string[]>,
  seed: string,
): RecoveryResult | null {
  const n = survivingIds.length;
  if (n < 2 || new Set(survivingIds).size !== n) throw new Error("Expected distinct surviving participants.");
  if (survivingIds.some(id => !Object.hasOwn(previous, id))) throw new Error("Missing previous assignment.");
  const ranked = (side: string) => [...survivingIds].sort((a, b) => {
    const digest = (id: string) => createHash("sha256").update(JSON.stringify([seed, side, id])).digest("hex");
    return digest(a).localeCompare(digest(b)) || a.localeCompare(b);
  });
  const givers = ranked("giver");
  const recipients = ranked("recipient");
  // A forbidden edge costs more than every feasible complete matching combined.
  const forbidden = n + 1;
  const costs = givers.map(giver => {
    const blocked = new Set(blockedByGiver[giver] ?? []);
    return recipients.map(recipient =>
      recipient === giver || blocked.has(recipient) ? forbidden :
        previous[giver] === recipient ? 0 : 1);
  });
  // Hungarian shortest augmenting path formulation, indexed from 1.
  const u = Array(n + 1).fill(0), v = Array(n + 1).fill(0);
  const p = Array(n + 1).fill(0), way = Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = Array(n + 1).fill(Infinity), used = Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = costs[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; }
        else { minv[j] -= delta; }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1]; j0 = j1;
    } while (j0 !== 0);
  }
  const entries: [string, string][] = [];
  for (let j = 1; j <= n; j++) {
    if (costs[p[j] - 1][j - 1] === forbidden) return null;
    entries.push([givers[p[j] - 1], recipients[j - 1]]);
  }
  const assignments = Object.fromEntries(entries);
  if (!validateAssignments(survivingIds, assignments, blockedByGiver)) return null;
  return { assignments, changedCount: givers.filter(id => assignments[id] !== previous[id]).length };
}
