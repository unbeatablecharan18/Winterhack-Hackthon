# 🎁 Secret Santa, Sorted

**Winter Hacks 2026 | AWS × Devnovate**

**Live demo:** [Secret Santa, Sorted](https://main.dhmfvdq1k8v8i.amplifyapp.com) · Deployed in AWS Sydney on 19 December 2026.

A serverless festive gift exchange for friends, clubs and student communities. It creates private assignments, honors blocked pairs, repairs a draw after a dropout with the fewest changed surviving assignments, and recommends affordable gifts using a content-based ML engine.

- **AWS:** Amplify Hosting, Cognito, API Gateway HTTP API, Lambda Node.js 24, DynamoDB, CloudFormation/CDK.
- **Algorithms:** randomized Hopcroft–Karp matching, Hungarian minimum-cost recovery (cost = changed assignments), TF-IDF and cosine similarity.
- **Verification:** 45 automated backend tests, 65 local HTTP checks, five-user local React workflow, 14 JWT-protected live API routes, four-user authenticated live API acceptance test and a real signed-in browser workflow.
- **Bedrock:** disabled; recommendation engine runs locally within Lambda. No external inference.

See [implementation notes](docs/STEP6_RECOMMENDER.md), [live acceptance report](docs/LIVE_ACCEPTANCE.md) and [submission materials](docs/DEMO_AND_SUBMISSION.md).

**AI assistance disclosure:** ChatGPT was used extensively to assemble, implement, debug, test, document and deploy the project. Project plans and original source materials were provided by the participant. See the package manifests for third-party libraries; their own licenses apply. The final public repository omits uploaded reference PDFs and local credentials. The participant must confirm their rights to publish the original contributed source.

## Demo — real application, no narration

[![Watch the silent live demo](media/demo-thumbnail.jpg)](media/Secret-Santa-Sorted-Real-Live-Demo.mp4)

[Watch or download the 2:47 silent MP4](media/Secret-Santa-Sorted-Real-Live-Demo.mp4) · [Open the live application](https://main.dhmfvdq1k8v8i.amplifyapp.com/)

This edited demo uses genuine captures from the deployed application with four fictional test participants. It demonstrates account sign-in, creating and joining exchanges, private wishlists, pair restrictions, a constrained draw, a private reveal, recommendations and safe dropout recovery. No personal participant records or credentials are included.

## Product walkthrough

| Organizer readiness | Constrained matching |
| --- | --- |
| ![Organizer readiness dashboard](media/screenshots/organizer-dashboard.jpg) | ![Pair restrictions](media/screenshots/pair-restrictions.jpg) |
| **Private recipient reveal** | **Budget-aware recommendations** |
| ![Private reveal](media/screenshots/private-reveal.jpg) | ![Gift recommendations](media/screenshots/gift-recommendations.jpg) |

### Dropout recovery

![Successful recovery in the real app](media/screenshots/dropout-recovery.jpg)

If a participant leaves after the draw, the backend searches for a valid reassignment that minimizes the number of surviving givers whose recipient changes. If restrictions make repair impossible, it rejects the change without modifying the existing draw. In the live demonstration, recovery succeeded after adjusting the conflicting rule, leaving three participants and changing only two surviving assignments.

## AWS architecture

```mermaid
flowchart LR
    U[Participants and organizer] --> H[AWS Amplify Hosting / React]
    H --> C[Amazon Cognito]
    H -->|JWT authenticated HTTPS| A[API Gateway HTTP API]
    A -->|JWT validation| C
    A --> L[AWS Lambda]
    L --> D[(Amazon DynamoDB)]
    L --> M[Matching / recovery / recommendations]
```

AWS CDK and CloudFormation manage the backend infrastructure. The recommendation catalogue and ranking run in the existing Lambda without Bedrock or external inference.

## Architecture choice

This repository deliberately uses **Amplify Hosting + Amplify JavaScript Auth** for the React frontend, while AWS CDK deploys Cognito, API Gateway, Lambda, and DynamoDB. This keeps the required Cognito User Pool and DynamoDB database. The current Amplify Gen 3 managed backend has a different default auth/database stack, so it is not used as the source of truth for this application's backend.

API Gateway validates Cognito JWTs before invoking Lambda. Lambda also checks the access-token claim shape and enforces group membership and organizer ownership. All assignment records are stored server-side; the assign endpoint never returns the full mapping.

## Repository layout

```text
secret-santa-sorted/
├── backend/
│   ├── src/index.ts             # HTTP API Lambda router and business logic
│   ├── src/matching.ts          # Deterministic Hopcroft-Karp matching
│   └── test/matching.test.ts    # Matching tests
├── infra/
│   ├── bin/app.ts               # CDK application
│   └── lib/secret-santa-stack.ts# Cognito, DynamoDB, API Gateway, Lambda
├── frontend/
│   └── src/                     # React UI, Amplify Auth and API client
└── docs/
    └── STEP6_RECOMMENDER.md
```

## Prerequisites

- Node.js 24 LTS and npm
- AWS CLI v2 configured with an IAM identity allowed to deploy CDK resources
- AWS CDK bootstrap in the target account/region
- An AWS Region where Cognito, Lambda, API Gateway, DynamoDB, Amplify Hosting, and (if enabled) the chosen Bedrock model are available
- GitHub repository for CI/CD (optional for manual static hosting)

> The Lambda runtime is Node.js 24. AWS lists the Node.js 24 Lambda runtime as supported through April 30, 2028. Re-check the Lambda runtime page before long-lived deployments.

## 1. Install backend dependencies and test the matcher

```bash
cd backend
npm ci
npm test
npm run typecheck
```

The matching test suite covers a valid restricted draw, an impossible constraint set, and deterministic results for a fixed seed. For a dependency-free baseline test, run `node --test backend/test/matching.smoke.mjs` from the repository root with Node 24.

## 2. Bootstrap CDK

Only when you are ready and authorized to deploy AWS resources, configure your AWS credentials and choose a region. Run the CDK CLI from the infrastructure directory after installing its dependencies:

```bash
aws sts get-caller-identity
cd infra
npm ci
npx cdk bootstrap aws://YOUR_ACCOUNT_ID/YOUR_REGION
```

Existing demo region: `ap-southeast-2` (Sydney). Use the region assigned to your own AWS account/project. Prefer temporary credentials (e.g., AWS CLI browser login or IAM Identity Center).

## 3. Install and deploy infrastructure

From the repository root (or stay in `infra` if you just bootstrapped):

```bash
cd infra
npm ci
npm run build
npx cdk synth
npx cdk deploy --outputs-file cdk-outputs.json
```

The stack creates:

- Cognito User Pool with email sign-in and self-registration
- A public web app client (no client secret)
- One encrypted DynamoDB table with on-demand capacity, PITR, and TTL for invitation records
- One Node.js 24 Lambda API handler
- API Gateway HTTP API with a Cognito JWT authorizer on all application routes

The CDK stack uses `RETAIN` for the User Pool and DynamoDB table. This is intentional to avoid accidental data destruction. Review retained resources before deleting a development stack.

### Optional Bedrock enablement

Bedrock is disabled by default and the Step 6 UI never invokes it. The private recommender computes TF-IDF cosine similarities over a curated 38-item generic gift catalogue inside the existing Lambda. It weights wishlist terms 70% and interests 30% when both are recognized, filters by budget, and labels general fallbacks. The legacy API supports optional Bedrock only if independently configured and explicitly requested; it sends fixed broad gift categories and budget, never raw wishlist entries or names. Do not enable it for this Free Plan deployment.

```bash
npx cdk deploy \
  -c bedrockModelId='YOUR_BEDROCK_MODEL_OR_INFERENCE_PROFILE_ID' \
  -c bedrockModelArn='arn:aws:bedrock:REGION:ACCOUNT:inference-profile/YOUR_PROFILE' \
  -c frontendOrigin='http://localhost:5173' \
  --outputs-file cdk-outputs.json
```

For a foundation model instead of an inference profile, use the exact foundation-model ARN. Some inference-profile configurations require permissions on both the profile and the underlying foundation model; follow the selected model's Bedrock IAM documentation and narrow the policy accordingly. The starter grants `bedrock:InvokeModel` only to the ARN supplied as `bedrockModelArn`.

## 4. Configure the React app

Copy the environment template:

```bash
cd ../frontend
cp .env.example .env
```

Fill the values from `infra/cdk-outputs.json`:

- `VITE_USER_POOL_ID` = `UserPoolId`
- `VITE_USER_POOL_CLIENT_ID` = `UserPoolClientId`
- `VITE_API_URL` = `ApiUrl`

Then run:

```bash
npm ci
npm run dev
```

Open `http://localhost:5173`. Register using a real email address and confirm the email verification code. Create a group, then share the generated invitation link. The link carries the group ID and invitation token in the URL fragment (not sent in the HTTP request); the token is shown only once. Treat the link as a secret and do not post it publicly.

## 5. Deploy the frontend with Amplify Hosting

**For manual hosting on Windows, use the supplied scripts. The existing demo uses a prebuilt ZIP and the `amplify` Hosting API; GitHub CI/CD below is an optional alternative. Never create a second backend in Amplify.**

1. Push the repository to GitHub.
2. For a new installation only, create a Hosting app from the repository. For an existing deployment, update its existing app and branch instead.
3. Connect the monorepo using the root `amplify.yml` included in this project. Set the monorepo app root to `frontend` (including `AMPLIFY_MONOREPO_APP_ROOT=frontend` where prompted). The build specification installs frontend dependencies and runs `npm run build`.
4. Add the three `VITE_*` environment variables to the Amplify branch/environment.
5. Deploy and copy the Amplify URL.
6. Update the backend CORS allow-list with that exact origin, then redeploy CDK:

```bash
cd infra
npx cdk deploy -c frontendOrigin='https://YOUR_BRANCH.YOUR_APP.amplifyapp.com'
```

For a custom domain, add that exact HTTPS origin too. Avoid wildcard CORS in production.

## API routes

All routes require a valid Cognito access token in `Authorization: Bearer <access-token>`.

| Method | Route | Access | Purpose |
|---|---|---|---|
| POST | `/groups` | Signed-in | Create group; returns invitation token once |
| GET | `/groups` | Signed-in | List groups for current user |
| POST | `/groups/{groupId}/join` | Signed-in + invitation | Join and submit initial wishlist/interests |
| POST | `/groups/{groupId}/invite` | Organizer, open group | Replace and revoke prior invitations |
| GET | `/groups/{groupId}/progress` | Organizer | Aggregate member and wishlist completion counts only |
| GET | `/groups/{groupId}/participants` | Group member | View active member IDs, names and roles only |
| GET | `/groups/{groupId}/wishlist` | Active group member | Read caller's own wishlist |
| PUT | `/groups/{groupId}/wishlist` | Group member | Update own wishlist before draw |
| GET | `/groups/{groupId}/constraints` | Organizer | Read current symmetric blocked pairs |
| PUT | `/groups/{groupId}/constraints` | Organizer | Save symmetric blocked pairs before draw |
| POST | `/groups/{groupId}/assign` | Organizer | Generate and lock draw |
| POST | `/groups/{groupId}/dropout` | Organizer | Remove an active non-organizer after draw and recover with minimum changes |
| GET | `/groups/{groupId}/reveal` | Group member | Reveal only current user's recipient |
| POST | `/ai/suggest` | Group member with completed draw | Private TF-IDF matches or labelled general gift fallback; legacy optional Bedrock only if configured |

Example create request:

```json
{
  "groupName": "Winter Hacks Secret Santa",
  "displayName": "Karthik",
  "budgetAmount": 1000,
  "currency": "INR",
  "exchangeDate": "2026-12-25",
  "maxParticipants": 20
}
```

Example join request:

```json
{
  "inviteToken": "TOKEN_FROM_THE_GROUP_CREATOR",
  "displayName": "Alex",
  "wishlistItems": ["A novel", "Desk organizer"],
  "interests": ["Reading", "Drawing"]
}
```

Example symmetric restrictions request (organizer only):

```json
{
  "blockedPairs": [
    ["COGNITO_SUB_OF_PERSON_A", "COGNITO_SUB_OF_PERSON_B"]
  ]
}
```

Example recovery request (organizer only; use the current draw version returned by listGroups):
```json
{
  "participantId": "COGNITO_SUB_OF_DEPARTING_MEMBER",
  "expectedDrawVersion": 1
}
```
A successful response contains the new drawVersion, remaining participantCount, changedCount and message; no full mapping or changed identities. A stale request, impossible recovery, or fewer than three remaining members returns HTTP 409 without changes.

## DynamoDB single-table model

The table uses `PK` and `SK` string keys. No GSI is required for the MVP.

| Item | PK | SK | Important attributes |
|---|---|---|---|
| Group metadata | `GROUP#<groupId>` | `META` | `organizerId`, `status`, `memberCount`, `constraintsVersion`, `drawVersion`, budget/date |
| Group member | `GROUP#<groupId>` | `MEMBER#<sub>` | `userId`, `displayName`, `role`, `status` |
| Wishlist | `GROUP#<groupId>` | `WISHLIST#<sub>` | `wishlistItems`, `interests` |
| Restrictions | `GROUP#<groupId>` | `CONSTRAINT#<sub>` | `blockedRecipientIds` |
| Assignment | `GROUP#<groupId>` | `ASSIGNMENT#<giverSub>` | `recipientId`, `drawVersion` |
| Draw history | `GROUP#<groupId>` | `DRAW#0001`, `DRAW#0002`, ... | Private immutable mapping and version metadata; recovery also records prior mapping |
| User-to-group pointer | `USER#<sub>` | `GROUP#<groupId>` | `groupName`, `role`, `status` |
| Invitation lookup | `INVITE#<sha256(token)>` | `META` | `groupId`, `expiresAt` |

Invitation tokens are random and only their SHA-256 hash is stored. DynamoDB TTL is cleanup only; Lambda also checks `expiresAt` so expiration does not depend on TTL deletion timing.

## Assignment algorithm

The draw is a bipartite graph problem:

- Left side: each participant as a giver.
- Right side: each participant as a possible recipient.
- Remove each self-edge.
- Remove each forbidden giver-to-recipient edge.
- Find a perfect matching using Hopcroft–Karp.

A per-draw cryptographically random seed controls deterministic candidate ordering. For a fixed graph and seed, the result is repeatable; a new draw seed changes ordering. The algorithm returns `null` if no perfect matching exists. The API validates the final mapping before writing it.

The current MVP uses symmetric blocked pairs: if A and B are paired as restricted, A cannot draw B and B cannot draw A.

## Minimum-change dropout recovery

When one participant leaves after the draw, the Hungarian algorithm minimizes the number of surviving givers whose recipients change. A previously assigned recipient costs 0 to retain, every other allowed recipient costs 1, and self/blocked pairings are forbidden. The optimum is exact in O(n³) time; a cryptographic seed breaks ties. If no perfect matching exists, the API refuses the operation rather than violating restrictions.

The organizer chooses a departing participant and confirms the operation. A version-guarded transaction updates all remaining assignments, marks the departing membership and group pointer DROPPED, deletes its live assignment, appends private draw history and changes group metadata. All users see the same current version. The dashboard refreshes on focus and every 15 seconds when visible; after a version change, the recipient and gift recommendations must be revealed again. There is no full redraw or organizer view of other assignments.

## Atomicity and concurrency

The assignment transaction writes each assignment item, a draw history item, and changes group status from `OPEN` to `DRAWN`. The conditional update also checks the exact participant count, constraint version, and previous draw version. A concurrent join or restriction update therefore causes the draw transaction to fail rather than publishing a partial/stale assignment.

The MVP caps groups at 40 participants. This keeps the transaction below DynamoDB's 100-action transaction limit (40 assignment puts + draw record + group update). The configured limit should be revisited if the transaction design changes.

## Security notes

- Never trust a user ID sent in the request body for user identity. Lambda uses the `sub` claim from API Gateway's validated JWT context.
- Lambda requires Cognito `token_use=access` as an additional check.
- All API routes use a JWT authorizer; the assign route additionally checks `organizerId`.
- Roster returns only membership fields, even for organizers. The caller may read their own wishlist at GET /wishlist. Only the current assigned giver may read the recipient's wishlist through reveal.
- Reveal checks membership and reads only `ASSIGNMENT#<callerSub>`; both reveal and optional AI responses check the active draw version again. Responses use Cache-Control: no-store.
- The assign response does not include the assignment mapping.
- Frontend code does not access DynamoDB directly.
- Lambda's table permissions are currently table-wide read/write because this starter uses one router function. For a larger production deployment, split functions by domain and apply narrower IAM policies per function.
- Restriction updates and wishlists are locked once the draw is completed.
- The initial draw remains locked; a controlled organizer-only dropout recovery changes the minimum number of surviving assignments, increments drawVersion and never returns a full map. At least three active members must remain; organizers cannot remove themselves. A prior reveal cannot be unlearned.
- Consider adding WAF/rate limits, structured audit events, alarms, log retention, and stricter per-route throttling before a public production launch.

## Testing checklist

1. Create a group and confirm the owner appears as the first member.
2. Join using a valid invitation token; retry with an invalid/expired token.
3. Confirm duplicate join is rejected and member count is unchanged.
4. Save two or more blocked pairs; check symmetric restrictions.
5. Trigger draw as organizer; verify no self-assignments, duplicate recipients, or blocked pairs.
6. Trigger draw again; expect HTTP 409.
7. Trigger assign as a non-organizer; expect HTTP 403.
8. Call reveal before draw; expect HTTP 409.
9. Call reveal as each member and verify each receives only one recipient.
10. Attempt to read another user's assignment by changing a query/body ID; no such API is exposed and reveal uses caller `sub`.
11. Create an impossible constraint scenario; expect `NO_VALID_ASSIGNMENT` and group remains `OPEN`.
12. Test simultaneous joins/draws; transactions and version checks should prevent stale/partial draws.
13. If Bedrock is enabled, test invalid model ARN permissions, malformed model JSON, and price estimates above budget.
14. After a draw with at least four members, remove a non-organizer; verify the new version and aggregate changed count. Check all remaining private reveals; the dropped user must lose access.
15. Try recovery using a stale version and an impossible restricted graph. Verify no partial changes.
16. Check that before and after draw, the roster never reveals any wishlists. Check that only the assigned giver can see the recipient's wishlist.
17. Run `npm test` and `npm run typecheck` from backend, `node --test test/matching.smoke.mjs` from backend, `npm run build` from frontend, and `npm run build && npm run synth -- --no-lookups` from infra.

## Post-hackathon extensions

- SES: send invitation and draw-completion email. Do not include the recipient in plaintext email unless the product explicitly accepts that privacy trade-off; safer emails tell the user to sign in and reveal.
- SNS: SMS or push notifications for milestones and reminders.
- EventBridge: scheduled deadline events (wishlist close, reminder windows, exchange day).
- Step Functions: multi-step draw/notification/reassignment orchestration with retries and compensation.
- Group chat: AppSync Events or API Gateway WebSocket API with per-group authorization.
- Expand the Step 5 progress dashboard with privacy-safe reminders and opt-in milestone notifications.

## Important production caveat

This is a deployable hackathon MVP starter, not a completed compliance/security certification. Before public use, run dependency scanning, load/security testing, threat modeling, restore testing, review the IAM policy scope, verify Bedrock model availability and account access, and set budget alarms. Do not claim that Bedrock price estimates are live or guaranteed retailer prices.
