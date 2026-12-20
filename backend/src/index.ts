import { randomBytes, randomUUID, createHash } from "node:crypto";
import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { giftThemes, validatedIdeas } from "./gifts.js";
import { recommendGifts } from "./recommendations.js";
import { recoverAssignments } from "./recovery.js";
import { findSecretSantaAssignments, validateAssignments, type AssignmentMap } from "./matching.js";

const TABLE_NAME = process.env.TABLE_NAME;
const BEDROCK_MODEL_ID = process.env.BEDROCK_MODEL_ID;
if (!TABLE_NAME) throw new Error("TABLE_NAME environment variable is required.");

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});
const bedrock = new BedrockRuntimeClient({ maxAttempts: 1 });
const MAX_GROUP_SIZE = 40;
const MAX_AI_ATTEMPTS_PER_UTC_DAY = 100;
const MAX_WISHLIST_ITEMS = 20;
const MAX_INTERESTS = 12;

class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

type Claims = Record<string, unknown>;
type Item = Record<string, any>;

function response(
  statusCode: number,
  payload: Record<string, unknown>,
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    body: JSON.stringify(payload),
  };
}

function bodyOf(event: APIGatewayProxyEventV2WithJWTAuthorizer): Record<string, unknown> {
  if (!event.body) return {};
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf8")
      : event.body;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Body must be a JSON object.");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new AppError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
}

/** API Gateway performs cryptographic JWT validation. This helper enforces the
 * expected Cognito access-token claim shape and extracts the trusted subject. */
function callerOf(event: APIGatewayProxyEventV2WithJWTAuthorizer): {
  sub: string;
  email?: string;
  name?: string;
} {
  const claims = (event.requestContext.authorizer as unknown as {
    jwt?: { claims?: Claims };
  } | undefined)?.jwt?.claims;

  if (!claims || typeof claims.sub !== "string" || !claims.sub) {
    throw new AppError(401, "UNAUTHENTICATED", "A valid sign-in is required.");
  }
  if (claims.token_use !== "access") {
    throw new AppError(401, "ACCESS_TOKEN_REQUIRED", "Use a Cognito access token.");
  }

  return {
    sub: claims.sub,
    email: typeof claims.email === "string" ? claims.email : undefined,
    name: typeof claims.name === "string" ? claims.name : undefined,
  };
}

function requiredString(value: unknown, field: string, min = 1, max = 200): string {
  if (typeof value !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", `${field} is required.`);
  }
  const normalized = value.trim();
  if (normalized.length < min || normalized.length > max) {
    throw new AppError(400, "VALIDATION_ERROR", `${field} must be ${min}-${max} characters.`);
  }
  return normalized;
}

function stringArray(value: unknown, field: string, maxItems: number, maxLength = 120): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new AppError(400, "VALIDATION_ERROR", `${field} must be an array with at most ${maxItems} entries.`);
  }
  const result = value.map((entry) => requiredString(entry, field, 1, maxLength));
  if (new Set(result.map((entry) => entry.toLowerCase())).size !== result.length) {
    throw new AppError(400, "VALIDATION_ERROR", `${field} cannot contain duplicates.`);
  }
  return result;
}

function pathGroupId(event: APIGatewayProxyEventV2WithJWTAuthorizer): string {
  return requiredString(event.pathParameters?.groupId, "groupId", 8, 80);
}

function inviteHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function isConditionalFailure(error: unknown): boolean {
  const name = (error as { name?: string })?.name ?? "";
  return name === "ConditionalCheckFailedException" || name === "TransactionCanceledException";
}

async function getItem(pk: string, sk: string): Promise<Item | undefined> {
  const result = await ddb.send(new GetCommand({
    TableName: TABLE_NAME,
    Key: { PK: pk, SK: sk },
    ConsistentRead: true,
  }));
  return result.Item as Item | undefined;
}

async function getGroup(groupId: string): Promise<Item> {
  const group = await getItem(`GROUP#${groupId}`, "META");
  if (!group) throw new AppError(404, "GROUP_NOT_FOUND", "Group was not found.");
  return group;
}

async function requireMember(groupId: string, userId: string): Promise<Item> {
  const member = await getItem(`GROUP#${groupId}`, `MEMBER#${userId}`);
  if (!member || member.status !== "ACTIVE") {
    throw new AppError(403, "NOT_A_MEMBER", "You are not an active member of this group.");
  }
  return member;
}

async function queryGroupItems(groupId: string, prefix?: string): Promise<Item[]> {
  const items: Item[] = [];
  let exclusiveStartKey: Record<string, any> | undefined;
  do {
    const result = await ddb.send(new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: prefix ? "PK = :pk AND begins_with(SK, :prefix)" : "PK = :pk",
      ExpressionAttributeValues: { ":pk": `GROUP#${groupId}`, ...(prefix ? { ":prefix": prefix } : {}) },
      ConsistentRead: true,
      ExclusiveStartKey: exclusiveStartKey,
    }));
    items.push(...((result.Items ?? []) as Item[]));
    exclusiveStartKey = result.LastEvaluatedKey as Record<string, any> | undefined;
  } while (exclusiveStartKey);
  return items;
}

async function createGroup(event: APIGatewayProxyEventV2WithJWTAuthorizer, caller: ReturnType<typeof callerOf>) {
  const body = bodyOf(event);
  const groupName = requiredString(body.groupName, "groupName", 3, 80);
  const budgetAmount = body.budgetAmount;
  if (typeof budgetAmount !== "number" || !Number.isInteger(budgetAmount) || budgetAmount < 100 || budgetAmount > 100000) {
    throw new AppError(400, "VALIDATION_ERROR", "budgetAmount must be an integer between 100 and 100000.");
  }
  const currency = body.currency === undefined ? "INR" : requiredString(body.currency, "currency", 3, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new AppError(400, "VALIDATION_ERROR", "currency must be a three-letter currency code.");
  }
  const exchangeDate = requiredString(body.exchangeDate, "exchangeDate", 10, 10);
  const hasIsoDateShape = /^\d{4}-\d{2}-\d{2}$/.test(exchangeDate);
  const parsedExchangeDate = hasIsoDateShape
    ? Date.parse(`${exchangeDate}T00:00:00.000Z`)
    : Number.NaN;
  const normalizedExchangeDate = Number.isNaN(parsedExchangeDate)
    ? ""
    : new Date(parsedExchangeDate).toISOString().slice(0, 10);
  if (!hasIsoDateShape || normalizedExchangeDate !== exchangeDate) {
    throw new AppError(400, "VALIDATION_ERROR", "exchangeDate must be a real calendar date in YYYY-MM-DD format.");
  }
  if (parsedExchangeDate < Date.parse(new Date().toISOString().slice(0, 10) + "T00:00:00Z")) {
    throw new AppError(400, "VALIDATION_ERROR", "exchangeDate cannot be in the past.");
  }
  const maxParticipants = body.maxParticipants === undefined ? 20 : body.maxParticipants;
  if (typeof maxParticipants !== "number" || !Number.isInteger(maxParticipants) || maxParticipants < 3 || maxParticipants > MAX_GROUP_SIZE) {
    throw new AppError(400, "VALIDATION_ERROR", `maxParticipants must be between 3 and ${MAX_GROUP_SIZE}.`);
  }

  const groupId = randomUUID();
  const inviteToken = randomBytes(32).toString("base64url");
  const now = new Date().toISOString();
  const displayName = typeof body.displayName === "string"
    ? requiredString(body.displayName, "displayName", 2, 60)
    : caller.name?.trim() || caller.email?.split("@")[0] || "Organizer";
  const inviteExpiresAt = Math.floor(Date.parse(`${exchangeDate}T23:59:59Z`) / 1000) + 7 * 24 * 60 * 60;
  const pk = `GROUP#${groupId}`;

  const group: Item = {
    PK: pk, SK: "META", groupId, groupName, organizerId: caller.sub,
    budgetAmount, currency, exchangeDate, maxParticipants,
    memberCount: 1, constraintsVersion: 0, drawVersion: 0,
    status: "OPEN", inviteVersion: 0, createdAt: now,
  };
  const ownerMember: Item = {
    PK: pk, SK: `MEMBER#${caller.sub}`, userId: caller.sub,
    displayName, role: "ORGANIZER", status: "ACTIVE", joinedAt: now,
  };
  const ownerWishlist: Item = {
    PK: pk, SK: `WISHLIST#${caller.sub}`, userId: caller.sub,
    wishlistItems: [], interests: [], updatedAt: now,
  };
  const ownerConstraints: Item = {
    PK: pk, SK: `CONSTRAINT#${caller.sub}`, userId: caller.sub,
    blockedRecipientIds: [], updatedAt: now,
  };
  const userGroupPointer: Item = {
    PK: `USER#${caller.sub}`, SK: `GROUP#${groupId}`,
    groupId, groupName, role: "ORGANIZER", status: "ACTIVE", joinedAt: now,
  };
  const invite: Item = {
    PK: `INVITE#${inviteHash(inviteToken)}`, SK: "META",
    groupId, inviteVersion: 0, expiresAt: inviteExpiresAt,
  };

  await ddb.send(new TransactWriteCommand({
    TransactItems: [
      { Put: { TableName: TABLE_NAME, Item: group, ConditionExpression: "attribute_not_exists(PK)" } },
      { Put: { TableName: TABLE_NAME, Item: ownerMember, ConditionExpression: "attribute_not_exists(PK)" } },
      { Put: { TableName: TABLE_NAME, Item: ownerWishlist, ConditionExpression: "attribute_not_exists(PK)" } },
      { Put: { TableName: TABLE_NAME, Item: ownerConstraints, ConditionExpression: "attribute_not_exists(PK)" } },
      { Put: { TableName: TABLE_NAME, Item: userGroupPointer, ConditionExpression: "attribute_not_exists(PK)" } },
      { Put: { TableName: TABLE_NAME, Item: invite, ConditionExpression: "attribute_not_exists(PK)" } },
    ],
  }));

  return response(201, { groupId, groupName, inviteToken, status: "OPEN" });
}

async function joinGroup(event: APIGatewayProxyEventV2WithJWTAuthorizer, caller: ReturnType<typeof callerOf>) {
  const groupId = pathGroupId(event);
  const body = bodyOf(event);
  const inviteToken = requiredString(body.inviteToken, "inviteToken", 20, 200);
  const displayName = requiredString(body.displayName, "displayName", 2, 60);
  const wishlistItems = stringArray(body.wishlistItems, "wishlistItems", MAX_WISHLIST_ITEMS);
  const interests = stringArray(body.interests, "interests", MAX_INTERESTS);
  const invite = await getItem(`INVITE#${inviteHash(inviteToken)}`, "META");
  if (!invite || invite.groupId !== groupId) {
    throw new AppError(404, "INVALID_INVITATION", "Invitation is invalid or does not belong to this group.");
  }
  if (Number(invite.expiresAt) < Math.floor(Date.now() / 1000)) {
    throw new AppError(410, "INVITATION_EXPIRED", "This invitation has expired.");
  }

  const group = await getGroup(groupId);
  const inviteVersion = group.inviteVersion ?? 0;
  if ((invite.inviteVersion ?? 0) !== inviteVersion) throw new AppError(410, "INVITATION_REPLACED", "Ask the organizer for the new invitation.");
  const now = new Date().toISOString();
  const pk = `GROUP#${groupId}`;
  const member: Item = {
    PK: pk, SK: `MEMBER#${caller.sub}`, userId: caller.sub,
    displayName, role: "PARTICIPANT", status: "ACTIVE", joinedAt: now,
  };
  const wishlist: Item = {
    PK: pk, SK: `WISHLIST#${caller.sub}`, userId: caller.sub,
    wishlistItems, interests, updatedAt: now,
  };
  const constraints: Item = {
    PK: pk, SK: `CONSTRAINT#${caller.sub}`, userId: caller.sub,
    blockedRecipientIds: [], updatedAt: now,
  };
  const userPointer: Item = {
    PK: `USER#${caller.sub}`, SK: `GROUP#${groupId}`,
    groupId, groupName: String(group.groupName), role: "PARTICIPANT", status: "ACTIVE", joinedAt: now,
  };

  try {
    await ddb.send(new TransactWriteCommand({
      TransactItems: [
        { Put: { TableName: TABLE_NAME, Item: member, ConditionExpression: "attribute_not_exists(PK)" } },
        { Put: { TableName: TABLE_NAME, Item: wishlist, ConditionExpression: "attribute_not_exists(PK)" } },
        { Put: { TableName: TABLE_NAME, Item: constraints, ConditionExpression: "attribute_not_exists(PK)" } },
        { Put: { TableName: TABLE_NAME, Item: userPointer, ConditionExpression: "attribute_not_exists(PK)" } },
        { Update: {
          TableName: TABLE_NAME,
          Key: { PK: pk, SK: "META" },
          UpdateExpression: "SET memberCount = memberCount + :one",
          ConditionExpression: "#status = :open AND memberCount < maxParticipants AND " + (group.inviteVersion === undefined ? "attribute_not_exists(inviteVersion)" : "inviteVersion = :inviteVersion"),
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":one": 1, ":open": "OPEN", ...(group.inviteVersion === undefined ? {} : { ":inviteVersion": inviteVersion }) },
        } },
      ],
    }));
  } catch (error) {
    if (isConditionalFailure(error)) {
      throw new AppError(409, "JOIN_CONFLICT", "You may already be in this group, or the group is full or closed.");
    }
    throw error;
  }

  return response(201, { groupId, message: "You joined the group.", status: "ACTIVE" });
}

async function renewInvite(groupId: string, caller: ReturnType<typeof callerOf>) {
  const group = await getGroup(groupId);
  if (group.organizerId !== caller.sub) throw new AppError(403, "ORGANIZER_ONLY", "Only the organizer can replace invitations.");
  await requireMember(groupId, caller.sub);
  if (group.status !== "OPEN") throw new AppError(409, "GROUP_LOCKED", "Invitations are closed after the draw.");
  const token = randomBytes(32).toString("base64url");
  const nextVersion = (group.inviteVersion ?? 0) + 1;
  const expiresAt = Math.floor(Date.parse(`${group.exchangeDate}T23:59:59Z`) / 1000) + 7 * 86400;
  if (expiresAt <= Date.now()/1000) throw new AppError(410, "INVITATION_EXPIRED", "This exchange has expired.");
  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: [
      { Update: { TableName: TABLE_NAME, Key: { PK: `GROUP#${groupId}`, SK: "META" },
        UpdateExpression: "SET inviteVersion = :next",
        ConditionExpression: "#status = :open AND organizerId = :organizer AND " + (group.inviteVersion === undefined ? "attribute_not_exists(inviteVersion)" : "inviteVersion = :old"),
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":next": nextVersion, ":open": "OPEN", ":organizer": caller.sub, ...(group.inviteVersion === undefined ? {} : { ":old": group.inviteVersion }) } } },
      { Put: { TableName: TABLE_NAME, Item: { PK: `INVITE#${inviteHash(token)}`, SK: "META", groupId, inviteVersion: nextVersion, expiresAt }, ConditionExpression: "attribute_not_exists(PK)" } },
    ] }));
  } catch (error) {
    if (isConditionalFailure(error)) throw new AppError(409, "INVITE_CONFLICT", "The group changed. Refresh and try again.");
    throw error;
  }
  return response(200, { groupId, groupName: group.groupName, inviteToken: token });
}

async function listGroups(caller: ReturnType<typeof callerOf>) {
  const pointers: Item[] = [];
  let cursor: Record<string, any> | undefined;
  do {
    const result = await ddb.send(new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: { ":pk": `USER#${caller.sub}`, ":prefix": "GROUP#" },
      ConsistentRead: true, ExclusiveStartKey: cursor,
    }));
    pointers.push(...((result.Items ?? []) as Item[]).filter(pointer => pointer.status === "ACTIVE"));
    cursor = result.LastEvaluatedKey;
  } while (cursor);
  const groups = await Promise.all(pointers.map(async (pointer) => {
    const group = await getItem(`GROUP#${pointer.groupId}`, "META");
    if (!group) return null;
    const member = await getItem(`GROUP#${pointer.groupId}`, `MEMBER#${caller.sub}`);
    if (member?.status !== "ACTIVE") return null;
    return {
      groupId: group.groupId,
      groupName: group.groupName,
      status: group.status,
      budgetAmount: group.budgetAmount,
      currency: group.currency,
      exchangeDate: group.exchangeDate,
      memberCount: group.memberCount,
      maxParticipants: group.maxParticipants ?? 40,
      drawVersion: group.drawVersion ?? 0,
      role: pointer.role,
    };
  }));
  return response(200, { groups: groups.filter(Boolean) });
}

async function getParticipants(groupId: string, caller: ReturnType<typeof callerOf>) {
  await requireMember(groupId, caller.sub);
  const members = await queryGroupItems(groupId, "MEMBER#");
  const participants = members.filter(member => member.status === "ACTIVE").map(member => ({
    userId: member.userId, displayName: member.displayName, role: member.role, status: member.status,
  }));
  await requireMember(groupId, caller.sub);
  return response(200, { participants });
}

async function organizerProgress(groupId: string, caller: ReturnType<typeof callerOf>) {
  const group = await getGroup(groupId);
  if (group.organizerId !== caller.sub) throw new AppError(403, "ORGANIZER_ONLY", "Only the organizer can view group readiness.");
  await requireMember(groupId, caller.sub);
  const [members, wishes] = await Promise.all([queryGroupItems(groupId, "MEMBER#"), queryGroupItems(groupId, "WISHLIST#")]);
  const active = new Set(members.filter(m=>m.status==="ACTIVE").map(m=>m.userId));
  const ready = wishes.filter(w=>active.has(w.userId) && (w.wishlistItems?.length || w.interests?.length)).length;
  const current = await getGroup(groupId);
  await requireMember(groupId, caller.sub);
  if (current.memberCount !== active.size || current.drawVersion !== group.drawVersion) throw new AppError(409, "GROUP_CHANGED", "Group changed. Refresh to see readiness.");
  return response(200, { memberCount: active.size, wishlistCount: ready });
}

// A separate endpoint deliberately cannot take a user ID.
async function getOwnWishlist(groupId: string, caller: ReturnType<typeof callerOf>) {
  await requireMember(groupId, caller.sub);
  const wishlist = await getItem(`GROUP#${groupId}`, `WISHLIST#${caller.sub}`);
  await requireMember(groupId, caller.sub);
  return response(200, {
    wishlistItems: wishlist?.wishlistItems ?? [],
    interests: wishlist?.interests ?? [],
  });
}

async function getConstraints(groupId: string, caller: ReturnType<typeof callerOf>) {
  const group = await getGroup(groupId);
  if (group.organizerId !== caller.sub) {
    throw new AppError(403, "ORGANIZER_ONLY", "Only the group organizer can view pair restrictions.");
  }
  const items = await queryGroupItems(groupId, "CONSTRAINT#");
  const blockedMap = new Map<string, Set<string>>();
  for (const item of items.filter((record) => String(record.SK).startsWith("CONSTRAINT#"))) {
    const giver = String(item.userId);
    blockedMap.set(giver, new Set(Array.isArray(item.blockedRecipientIds) ? item.blockedRecipientIds.map(String) : []));
  }
  const blockedPairs: [string, string][] = [];
  for (const [giver, blocked] of blockedMap.entries()) {
    for (const recipient of blocked) {
      if (giver < recipient && blockedMap.get(recipient)?.has(giver)) blockedPairs.push([giver, recipient]);
    }
  }
  return response(200, { blockedPairs });
}

async function updateWishlist(event: APIGatewayProxyEventV2WithJWTAuthorizer, caller: ReturnType<typeof callerOf>) {
  const groupId = pathGroupId(event);
  const body = bodyOf(event);
  await requireMember(groupId, caller.sub);
  const wishlistItems = stringArray(body.wishlistItems, "wishlistItems", MAX_WISHLIST_ITEMS);
  const interests = stringArray(body.interests, "interests", MAX_INTERESTS);
  const now = new Date().toISOString();
  const pk = `GROUP#${groupId}`;

  try {
    await ddb.send(new TransactWriteCommand({
      TransactItems: [
        { ConditionCheck: {
          TableName: TABLE_NAME,
          Key: { PK: pk, SK: "META" },
          ConditionExpression: "#status = :open",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":open": "OPEN" },
        } },
        { Put: {
          TableName: TABLE_NAME,
          Item: { PK: pk, SK: `WISHLIST#${caller.sub}`, userId: caller.sub, wishlistItems, interests, updatedAt: now },
        } },
      ],
    }));
  } catch (error) {
    if (isConditionalFailure(error)) throw new AppError(409, "GROUP_LOCKED", "Wishlists are locked after the draw.");
    throw error;
  }
  return response(200, { message: "Wishlist updated." });
}

async function setConstraints(event: APIGatewayProxyEventV2WithJWTAuthorizer, caller: ReturnType<typeof callerOf>) {
  const groupId = pathGroupId(event);
  const body = bodyOf(event);
  const group = await getGroup(groupId);
  if (group.organizerId !== caller.sub) {
    throw new AppError(403, "ORGANIZER_ONLY", "Only the group organizer can configure pair restrictions.");
  }
  if (group.status !== "OPEN") throw new AppError(409, "GROUP_LOCKED", "Restrictions are locked after the draw.");
  const pairs = body.blockedPairs;
  if (!Array.isArray(pairs) || pairs.length > (MAX_GROUP_SIZE * (MAX_GROUP_SIZE - 1)) / 2) {
    throw new AppError(400, "VALIDATION_ERROR", "blockedPairs must be an array of participant ID pairs.");
  }
  const groupItems = await queryGroupItems(groupId, "MEMBER#");
  const members = groupItems.filter((item) => String(item.SK).startsWith("MEMBER#"));
  const memberIds = members.map((item) => String(item.userId));
  const memberSet = new Set(memberIds);
  const blockedByGiver: Record<string, Set<string>> = Object.fromEntries(memberIds.map((id) => [id, new Set<string>()]));

  for (const pair of pairs) {
    if (!Array.isArray(pair) || pair.length !== 2) {
      throw new AppError(400, "VALIDATION_ERROR", "Each blockedPairs entry must contain exactly two user IDs.");
    }
    const a = requiredString(pair[0], "blockedPairs user ID", 1, 128);
    const b = requiredString(pair[1], "blockedPairs user ID", 1, 128);
    if (a === b || !memberSet.has(a) || !memberSet.has(b)) {
      throw new AppError(400, "VALIDATION_ERROR", "Restriction pairs must contain two different current group members.");
    }
    // A pair is symmetric: neither participant can draw the other.
    blockedByGiver[a].add(b);
    blockedByGiver[b].add(a);
  }

  const now = new Date().toISOString();
  const transactions: Record<string, unknown>[] = [
    { Update: {
      TableName: TABLE_NAME,
      Key: { PK: `GROUP#${groupId}`, SK: "META" },
      UpdateExpression: "SET constraintsVersion = constraintsVersion + :one",
      ConditionExpression: "#status = :open AND constraintsVersion = :version AND memberCount = :memberCount",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":one": 1, ":open": "OPEN", ":version": group.constraintsVersion ?? 0, ":memberCount": memberIds.length },
    } },
  ];
  for (const userId of memberIds) {
    transactions.push({ Put: {
      TableName: TABLE_NAME,
      Item: {
        PK: `GROUP#${groupId}`, SK: `CONSTRAINT#${userId}`, userId,
        blockedRecipientIds: [...blockedByGiver[userId]].sort(), updatedAt: now,
      },
    } });
  }

  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: transactions as never }));
  } catch (error) {
    if (isConditionalFailure(error)) throw new AppError(409, "GROUP_LOCKED", "The draw started or restrictions changed concurrently. Refresh and try again.");
    throw error;
  }
  return response(200, { message: "Pair restrictions saved.", blockedPairs: pairs.length });
}

async function assignGroup(groupId: string, caller: ReturnType<typeof callerOf>) {
  const group = await getGroup(groupId);
  if (group.organizerId !== caller.sub) {
    throw new AppError(403, "ORGANIZER_ONLY", "Only the group organizer can trigger the draw.");
  }
  if (group.status !== "OPEN") {
    throw new AppError(409, "DRAW_ALREADY_COMPLETED", "This group has already been drawn or closed.");
  }

  const items = [...await queryGroupItems(groupId, "MEMBER#"), ...await queryGroupItems(groupId, "CONSTRAINT#")];
  const memberItems = items.filter((item) => String(item.SK).startsWith("MEMBER#") && item.status === "ACTIVE");
  const participants = memberItems.map((item) => String(item.userId)).sort();
  if (participants.length !== Number(group.memberCount)) {
    throw new AppError(409, "GROUP_CHANGED", "The participant list changed. Refresh and try the draw again.");
  }
  if (participants.length < 3 || participants.length > MAX_GROUP_SIZE) {
    throw new AppError(409, "INVALID_GROUP_SIZE", `The draw requires 3-${MAX_GROUP_SIZE} active participants.`);
  }

  const constraintItems = items.filter((item) => String(item.SK).startsWith("CONSTRAINT#"));
  const blockedByGiver: Record<string, string[]> = {};
  for (const participant of participants) blockedByGiver[participant] = [];
  for (const constraint of constraintItems) {
    const giver = String(constraint.userId);
    if (blockedByGiver[giver]) {
      blockedByGiver[giver] = Array.isArray(constraint.blockedRecipientIds)
        ? constraint.blockedRecipientIds.map(String)
        : [];
    }
  }

  const seed = randomBytes(32).toString("hex");
  const assignments = findSecretSantaAssignments(participants, blockedByGiver, seed);
  if (!assignments) {
    throw new AppError(409, "NO_VALID_ASSIGNMENT", "No valid Secret Santa matching exists with the current restrictions. Remove or change restrictions.");
  }

  const now = new Date().toISOString();
  const drawVersion = Number(group.drawVersion ?? 0) + 1;
  const pk = `GROUP#${groupId}`;
  const transactions: Record<string, unknown>[] = participants.map((giver) => ({
    Put: {
      TableName: TABLE_NAME,
      Item: {
        PK: pk, SK: `ASSIGNMENT#${giver}`, giverId: giver,
        recipientId: assignments[giver], drawVersion, createdAt: now,
      },
      ConditionExpression: "attribute_not_exists(PK)",
    },
  }));
  transactions.push({ Put: {
    TableName: TABLE_NAME,
    Item: {
      PK: pk, SK: `DRAW#${String(drawVersion).padStart(4, "0")}`,
      drawVersion, algorithm: "HOPCROFT_KARP_V1", seedDigest: createHash("sha256").update(seed).digest("hex"),
      participantCount: participants.length, assignments, createdAt: now,
    },
    ConditionExpression: "attribute_not_exists(PK)",
  } });
  transactions.push({ Update: {
    TableName: TABLE_NAME,
    Key: { PK: pk, SK: "META" },
    UpdateExpression: "SET #status = :drawn, drawVersion = :drawVersion, drawnAt = :drawnAt",
    ConditionExpression: "#status = :open AND memberCount = :memberCount AND constraintsVersion = :constraintsVersion AND drawVersion = :oldDrawVersion",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: {
      ":drawn": "DRAWN", ":open": "OPEN", ":drawVersion": drawVersion,
      ":drawnAt": now, ":memberCount": participants.length,
      ":constraintsVersion": group.constraintsVersion ?? 0,
      ":oldDrawVersion": group.drawVersion ?? 0,
    },
  } });

  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: transactions as never }));
  } catch (error) {
    if (isConditionalFailure(error)) {
      throw new AppError(409, "DRAW_CONFLICT", "The group changed or another draw completed. No partial assignments were saved.");
    }
    throw error;
  }

  return response(200, {
    message: "Secret Santa draw completed.",
    participantCount: participants.length,
    drawVersion,
    // Deliberately do not return the mapping to the organizer.
  });
}

async function recoverDropout(event: APIGatewayProxyEventV2WithJWTAuthorizer, caller: ReturnType<typeof callerOf>) {
  const groupId = pathGroupId(event);
  const body = bodyOf(event);
  const dropoutId = requiredString(body.participantId, "participantId", 1, 128);
  const expectedVersion = body.expectedDrawVersion;
  if (typeof expectedVersion !== "number" || !Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new AppError(400, "VALIDATION_ERROR", "expectedDrawVersion must be a positive integer.");
  }
  const group = await getGroup(groupId);
  if (group.organizerId !== caller.sub) throw new AppError(403, "ORGANIZER_ONLY", "Only the organizer can recover a draw.");
  await requireMember(groupId, caller.sub);
  if (group.status !== "DRAWN" || group.drawVersion !== expectedVersion) {
    throw new AppError(409, "DRAW_CHANGED", "Refresh the group before recovering the draw.");
  }
  if (dropoutId === caller.sub) throw new AppError(400, "ORGANIZER_DROPOUT", "The organizer cannot drop out in this version.");
  const [members, assignments, constraints] = await Promise.all([
    queryGroupItems(groupId, "MEMBER#"), queryGroupItems(groupId, "ASSIGNMENT#"), queryGroupItems(groupId, "CONSTRAINT#"),
  ]);
  const active = members.filter(m => m.status === "ACTIVE");
  const ids = active.map(m => String(m.userId));
  if (!ids.includes(dropoutId)) throw new AppError(409, "NOT_ACTIVE", "That participant is not active.");
  if (ids.length !== group.memberCount) throw new AppError(409, "DRAW_CHANGED", "Membership changed. Refresh and try again.");
  const remaining = ids.filter(id => id !== dropoutId);
  if (remaining.length < 3) throw new AppError(409, "INVALID_GROUP_SIZE", "At least three active participants must remain.");
  const activeSet = new Set(ids);
  const blocked = Object.fromEntries(ids.map(id => [id, [] as string[]]));
  for (const c of constraints) {
    if (activeSet.has(String(c.userId))) {
      blocked[String(c.userId)] = Array.isArray(c.blockedRecipientIds)
        ? c.blockedRecipientIds.map(String).filter((id: string) => activeSet.has(id)) : [];
    }
  }
  const previous: AssignmentMap = Object.fromEntries(assignments.map(a => [String(a.giverId), String(a.recipientId)]));
  if (assignments.length !== ids.length || assignments.some(a => a.drawVersion !== expectedVersion) ||
      !validateAssignments(ids, previous, blocked)) {
    throw new AppError(409, "DRAW_CHANGED", "The assignment snapshot is unavailable or inconsistent. Refresh and try again.");
  }
  const remainingSet = new Set(remaining);
  const survivingBlocked = Object.fromEntries(remaining.map(id => [id, blocked[id].filter(b => remainingSet.has(b))]));
  const seed = randomBytes(32).toString("hex");
  const result = recoverAssignments(remaining, previous, survivingBlocked, seed);
  if (!result) throw new AppError(409, "NO_VALID_RECOVERY", "No valid recovery exists with these restrictions. No changes were made.");
  const pk = `GROUP#${groupId}`;
  const now = new Date().toISOString();
  const drawVersion = expectedVersion + 1;
  // All live assignments get the same version, including unchanged recipients.
  // No assignment, membership, history or counter becomes visible on its own.
  const transactions: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]["TransactItems"]> = remaining.map(id => ({
    Put: {
      TableName: TABLE_NAME, Item: { PK: pk, SK: `ASSIGNMENT#${id}`, giverId: id,
        recipientId: result.assignments[id], drawVersion, createdAt: now },
      ConditionExpression: "drawVersion = :old", ExpressionAttributeValues: { ":old": expectedVersion },
    },
  }));
  transactions.push(
    { Delete: { TableName: TABLE_NAME, Key: { PK: pk, SK: `ASSIGNMENT#${dropoutId}` },
      ConditionExpression: "drawVersion = :old", ExpressionAttributeValues: { ":old": expectedVersion } } },
    { Update: { TableName: TABLE_NAME, Key: { PK: pk, SK: `MEMBER#${dropoutId}` },
      UpdateExpression: "SET #status = :dropped, droppedAt = :now",
      ConditionExpression: "#status = :active",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":dropped": "DROPPED", ":active": "ACTIVE", ":now": now } } },
    { Update: { TableName: TABLE_NAME, Key: { PK: `USER#${dropoutId}`, SK: pk },
      UpdateExpression: "SET #status = :dropped",
      ConditionExpression: "#status = :active",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":dropped": "DROPPED", ":active": "ACTIVE" } } },
    { Put: { TableName: TABLE_NAME, Item: {
      PK: pk, SK: `DRAW#${String(drawVersion).padStart(4, "0")}`, drawVersion,
      previousDrawVersion: expectedVersion, droppedParticipantId: dropoutId, algorithm: "MIN_COST_HUNGARIAN_V1",
      seedDigest: createHash("sha256").update(seed).digest("hex"), participantCount: remaining.length,
      changedCount: result.changedCount, assignments: result.assignments, previousAssignments: previous,
      createdAt: now,
    }, ConditionExpression: "attribute_not_exists(PK)" } },
    { Update: { TableName: TABLE_NAME, Key: { PK: pk, SK: "META" },
      UpdateExpression: "SET drawVersion = :next, memberCount = :remaining, recoveredAt = :now",
      ConditionExpression: "#status = :drawn AND drawVersion = :old AND memberCount = :count AND constraintsVersion = :constraints AND organizerId = :organizer",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":next": drawVersion, ":remaining": remaining.length, ":now": now,
        ":drawn": "DRAWN", ":old": expectedVersion, ":count": ids.length, ":constraints": group.constraintsVersion, ":organizer": caller.sub } } },
  );
  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: transactions }));
  } catch (err) {
    if (isConditionalFailure(err)) throw new AppError(409, "RECOVERY_CONFLICT", "The draw changed concurrently. No partial changes were saved. Refresh and try again.");
    throw err;
  }
  // No identity of a changed giver, recipient, or mapping leaves the server.
  return response(200, { message: "Dropout recovered. Ask participants to refresh and check their recipient.",
    drawVersion, participantCount: remaining.length, changedCount: result.changedCount });
}

async function ensureCurrentDraw(groupId: string, userId: string, version: number) {
  await requireMember(groupId, userId);
  const current = await getGroup(groupId);
  if (current.status !== "DRAWN" || current.drawVersion !== version) {
    throw new AppError(409, "DRAW_CHANGED", "Assignments changed. Refresh your group and try again.");
  }
}

async function reveal(groupId: string, caller: ReturnType<typeof callerOf>) {
  await requireMember(groupId, caller.sub);
  const group = await getGroup(groupId);
  if (group.status !== "DRAWN") {
    throw new AppError(409, "DRAW_NOT_READY", "The organizer has not completed the draw yet.");
  }

  const assignment = await getItem(`GROUP#${groupId}`, `ASSIGNMENT#${caller.sub}`);
  if (!assignment || typeof assignment.recipientId !== "string" || assignment.drawVersion !== group.drawVersion) {
    throw new AppError(404, "ASSIGNMENT_NOT_FOUND", "No assignment was found for this account.");
  }
  const recipientId = assignment.recipientId;
  const recipient = await getItem(`GROUP#${groupId}`, `MEMBER#${recipientId}`);
  const wishlist = await getItem(`GROUP#${groupId}`, `WISHLIST#${recipientId}`);
  if (recipient?.status !== "ACTIVE") throw new AppError(409, "DRAW_CHANGED", "Assignments changed. Refresh and try again.");
  await ensureCurrentDraw(groupId, caller.sub, group.drawVersion);

  return response(200, {
    drawVersion: group.drawVersion,
    group: {
      groupName: group.groupName,
      budgetAmount: group.budgetAmount,
      currency: group.currency,
      exchangeDate: group.exchangeDate,
    },
    recipient: {
      displayName: recipient.displayName,
      wishlistItems: wishlist?.wishlistItems ?? [],
      interests: wishlist?.interests ?? [],
    },
  });
}

function parseModelJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model did not return a JSON object.");
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function giftSuggestions(event: APIGatewayProxyEventV2WithJWTAuthorizer, caller: ReturnType<typeof callerOf>) {
  const body = bodyOf(event);
  const groupId = requiredString(body.groupId, "groupId", 8, 80);
  await requireMember(groupId, caller.sub);
  const group = await getGroup(groupId);
  if (group.status !== "DRAWN") {
    throw new AppError(409, "DRAW_NOT_READY", "Gift suggestions are available after the draw.");
  }
  const assignment = await getItem(`GROUP#${groupId}`, `ASSIGNMENT#${caller.sub}`);
  if (!assignment || typeof assignment.recipientId !== "string" || assignment.drawVersion !== group.drawVersion) {
    throw new AppError(404, "ASSIGNMENT_NOT_FOUND", "Your assignment was not found.");
  }
  const recipientId = assignment.recipientId;
  const recipient = await getItem(`GROUP#${groupId}`, `MEMBER#${recipientId}`);
  const wishlist = await getItem(`GROUP#${groupId}`, `WISHLIST#${recipientId}`);
  if (recipient?.status !== "ACTIVE") throw new AppError(409, "DRAW_CHANGED", "Assignments changed. Refresh and try again.");
  await ensureCurrentDraw(groupId, caller.sub, group.drawVersion);

  const budgetAmount = Number(group.budgetAmount);
  const currency = String(group.currency ?? "INR");
  const themes = giftThemes(wishlist?.wishlistItems, wishlist?.interests);
  const ranked = recommendGifts(wishlist?.wishlistItems, wishlist?.interests, budgetAmount, currency);
  const fallback = (reason: string) => ({ drawVersion: group.drawVersion, wishlistThemes: themes, ...ranked, currency, budgetAmount, source: "local",
    disclaimer: reason + (ranked.priceBasis === "inr-estimate" ? " Prices are curated INR planning estimates, not live retailer quotes. Verify before buying." : " No price catalogue is available in this currency; amounts are budget allocations, not price estimates.") });

  if (!BEDROCK_MODEL_ID || body.useAI !== true) return response(200, fallback("Using the private content-based gift catalogue."));

  // Single claim per giver and draw version, even with simultaneous requests.
  // One attempt only, with a seven-day TTL; the cached response contains no raw preferences.
  const pk = `GROUP#${groupId}`;
  const sk = `GIFT#${caller.sub}#${group.drawVersion}`;
  const cached = await getItem(pk, sk);
  if (cached) {
    await ensureCurrentDraw(groupId, caller.sub, group.drawVersion);
    return response(200, cached.payload ?? fallback("AI generation is in progress or unavailable."));
  }
  const lease = randomUUID();
  const expiresAt = Math.floor(Date.now()/1000) + 7 * 86400;
  const utcDay = new Date().toISOString().slice(0, 10);
  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: [
      { Put: { TableName: TABLE_NAME, Item: { PK: pk, SK: sk, lease, expiresAt }, ConditionExpression: "attribute_not_exists(PK)" } },
      { Update: {
        TableName: TABLE_NAME, Key: { PK: "AI_QUOTA", SK: utcDay },
        UpdateExpression: "SET #count = if_not_exists(#count, :zero) + :one, expiresAt = :expires",
        ConditionExpression: "attribute_not_exists(PK) OR #count < :limit",
        ExpressionAttributeNames: { "#count": "attemptCount" },
        ExpressionAttributeValues: { ":zero": 0, ":one": 1, ":limit": MAX_AI_ATTEMPTS_PER_UTC_DAY, ":expires": Math.floor(Date.now()/1000)+2*86400 }
      } }
    ] }));
  } catch (err) {
    if (!isConditionalFailure(err)) throw err;
    await ensureCurrentDraw(groupId, caller.sub, group.drawVersion);
    const current = await getItem(pk, sk);
    await ensureCurrentDraw(groupId, caller.sub, group.drawVersion);
    return response(200, current?.payload ?? fallback("AI generation is in progress or unavailable."));
  }

  let payload: Record<string, unknown> = fallback("AI is temporarily unavailable. Using the private content-based gift catalogue.");
  try {
    await ensureCurrentDraw(groupId, caller.sub, group.drawVersion);
    const result = await bedrock.send(new ConverseCommand({
      modelId: BEDROCK_MODEL_ID,
      system: [{ text: 'Suggest safe gifts within the given budget. Return only JSON: {"suggestions":[{"name":string,"category":string,"estimatedPrice":number,"reason":string}]}. Provide 4 to 6 ideas, positive integer prices, no retailer quotes, no alcohol, nicotine, weapons or controlled substances.' }],
      messages: [{ role: "user", content: [{ text: JSON.stringify({ budgetAmount, currency, broadGiftCategories: themes }) }] }],
      inferenceConfig: { maxTokens: 700, temperature: 0.25 },
    }), { abortSignal: AbortSignal.timeout(15000) });
    const modelText = result.output?.message?.content?.map(block => ("text" in block ? block.text : "")).join("\n") ?? "";
    const parsed = parseModelJson(modelText) as {suggestions?:unknown};
    const suggestions = validatedIdeas(parsed?.suggestions, budgetAmount);
    if (suggestions.length) payload = { drawVersion: group.drawVersion, wishlistThemes: themes, suggestions, currency, budgetAmount, source: "bedrock", disclaimer: "AI price estimates are not live retailer quotes. Verify prices before buying." };
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.warn("Gift model unavailable"); // never log prompts or model output
  }
  await ensureCurrentDraw(groupId, caller.sub, group.drawVersion);
  await ddb.send(new TransactWriteCommand({ TransactItems: [{ Put: {
    TableName: TABLE_NAME, Item: { PK: pk, SK: sk, lease, expiresAt, payload },
    ConditionExpression: "lease = :lease", ExpressionAttributeValues: { ":lease": lease }
  } }] }));
  await ensureCurrentDraw(groupId, caller.sub, group.drawVersion);
  return response(200, payload);
}

export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    const caller = callerOf(event);
    const method = event.requestContext.http.method.toUpperCase();
    const path = event.rawPath.replace(/\/$/, "") || "/";

    if (method === "POST" && path === "/groups") return await createGroup(event, caller);
    if (method === "GET" && path === "/groups") return await listGroups(caller);
    if (method === "POST" && /^\/groups\/[^/]+\/join$/.test(path)) return await joinGroup(event, caller);
    if (method === "POST" && /^\/groups\/[^/]+\/invite$/.test(path)) return await renewInvite(pathGroupId(event), caller);
    if (method === "GET" && /^\/groups\/[^/]+\/progress$/.test(path)) return await organizerProgress(pathGroupId(event), caller);
    if (method === "GET" && /^\/groups\/[^/]+\/participants$/.test(path)) return await getParticipants(pathGroupId(event), caller);
    if (method === "GET" && /^\/groups\/[^/]+\/wishlist$/.test(path)) return await getOwnWishlist(pathGroupId(event), caller);
    if (method === "POST" && /^\/groups\/[^/]+\/dropout$/.test(path)) return await recoverDropout(event, caller);
    if (method === "PUT" && /^\/groups\/[^/]+\/wishlist$/.test(path)) return await updateWishlist(event, caller);
    if (method === "GET" && /^\/groups\/[^/]+\/constraints$/.test(path)) return await getConstraints(pathGroupId(event), caller);
    if (method === "PUT" && /^\/groups\/[^/]+\/constraints$/.test(path)) return await setConstraints(event, caller);
    if (method === "POST" && /^\/groups\/[^/]+\/assign$/.test(path)) return await assignGroup(pathGroupId(event), caller);
    if (method === "GET" && /^\/groups\/[^/]+\/reveal$/.test(path)) return await reveal(pathGroupId(event), caller);
    if (method === "POST" && path === "/ai/suggest") return await giftSuggestions(event, caller);

    throw new AppError(404, "NOT_FOUND", "API route was not found.");
  } catch (error) {
    if (error instanceof AppError) {
      return response(error.statusCode, { error: error.code, message: error.message });
    }
    // Do not log request bodies, tokens, emails, or assignment mappings.
    console.error("Unhandled application error", {
      name: (error as Error)?.name ?? "UnknownError",

    });
    return response(500, { error: "INTERNAL_ERROR", message: "An unexpected error occurred." });
  }
}
