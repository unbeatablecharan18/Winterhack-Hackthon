import { createHash } from "node:crypto";

export type AssignmentMap = Record<string, string>;

function tieBreak(seed: string, giver: string, recipient: string): string {
  return createHash("sha256")
    .update(`${seed}:${giver}:${recipient}`)
    .digest("hex");
}

/**
 * Finds a perfect matching in the giver -> recipient bipartite graph.
 *
 * The graph excludes self-assignments and every explicitly blocked pair.
 * Candidate order is deterministic for a given seed. Hopcroft-Karp finds a
 * perfect matching if one exists; it does not rely on repeated random shuffles.
 */
export function findSecretSantaAssignments(
  participantIds: string[],
  blockedByGiver: Record<string, string[]>,
  seed: string,
): AssignmentMap | null {
  const participants = [...new Set(participantIds)].sort();
  if (participants.length !== participantIds.length || participants.length < 2) {
    throw new Error("At least two unique participants are required.");
  }

  const participantSet = new Set(participants);
  const adjacency = new Map<string, string[]>();

  for (const giver of participants) {
    const blocked = new Set(blockedByGiver[giver] ?? []);
    const candidates = participants.filter(
      (recipient) => recipient !== giver && !blocked.has(recipient),
    );
    candidates.sort((a, b) => {
      const hashA = tieBreak(seed, giver, a);
      const hashB = tieBreak(seed, giver, b);
      return hashA.localeCompare(hashB) || a.localeCompare(b);
    });
    adjacency.set(giver, candidates);
  }

  // Ignore constraint records referring to users outside this draw.
  for (const [giver, blocked] of Object.entries(blockedByGiver)) {
    if (!participantSet.has(giver)) continue;
    for (const recipient of blocked) {
      if (!participantSet.has(recipient)) {
        throw new Error("A restriction refers to a participant outside the group.");
      }
    }
  }

  const pairLeft = new Map<string, string>();
  const pairRight = new Map<string, string>();
  const distance = new Map<string, number>();
  const infinity = Number.POSITIVE_INFINITY;
  let shortestAugmentingPath = infinity;

  function bfs(): boolean {
    const queue: string[] = [];
    let head = 0;
    shortestAugmentingPath = infinity;

    for (const giver of participants) {
      if (!pairLeft.has(giver)) {
        distance.set(giver, 0);
        queue.push(giver);
      } else {
        distance.set(giver, infinity);
      }
    }

    while (head < queue.length) {
      const giver = queue[head++];
      const giverDistance = distance.get(giver) ?? infinity;
      if (giverDistance >= shortestAugmentingPath) continue;

      for (const recipient of adjacency.get(giver) ?? []) {
        const matchedGiver = pairRight.get(recipient);
        if (matchedGiver === undefined) {
          shortestAugmentingPath = giverDistance + 1;
        } else if ((distance.get(matchedGiver) ?? infinity) === infinity) {
          distance.set(matchedGiver, giverDistance + 1);
          queue.push(matchedGiver);
        }
      }
    }

    return shortestAugmentingPath !== infinity;
  }

  function dfs(giver: string): boolean {
    for (const recipient of adjacency.get(giver) ?? []) {
      const matchedGiver = pairRight.get(recipient);

      if (matchedGiver === undefined) {
        if ((distance.get(giver) ?? infinity) + 1 !== shortestAugmentingPath) {
          continue;
        }
        pairLeft.set(giver, recipient);
        pairRight.set(recipient, giver);
        return true;
      }

      if (
        (distance.get(matchedGiver) ?? infinity) ===
          (distance.get(giver) ?? infinity) + 1 &&
        dfs(matchedGiver)
      ) {
        pairLeft.set(giver, recipient);
        pairRight.set(recipient, giver);
        return true;
      }
    }

    distance.set(giver, infinity);
    return false;
  }

  let matched = 0;
  while (bfs()) {
    for (const giver of participants) {
      if (!pairLeft.has(giver) && dfs(giver)) matched += 1;
    }
  }

  if (matched !== participants.length) return null;

  const result: AssignmentMap = {};
  for (const giver of participants) {
    const recipient = pairLeft.get(giver);
    if (!recipient) return null;
    result[giver] = recipient;
  }

  if (!validateAssignments(participants, result, blockedByGiver)) return null;
  return result;
}

export function validateAssignments(
  participantIds: string[],
  assignments: AssignmentMap,
  blockedByGiver: Record<string, string[]>,
): boolean {
  const participants = new Set(participantIds);
  const givers = Object.keys(assignments);
  const recipients = Object.values(assignments);

  if (givers.length !== participants.size || recipients.length !== participants.size) {
    return false;
  }
  if (new Set(givers).size !== participants.size) return false;
  if (new Set(recipients).size !== participants.size) return false;

  for (const giver of participants) {
    const recipient = assignments[giver];
    if (!recipient || !participants.has(recipient) || giver === recipient) return false;
    if ((blockedByGiver[giver] ?? []).includes(recipient)) return false;
  }
  return true;
}
