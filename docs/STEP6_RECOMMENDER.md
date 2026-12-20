# Step 6 — Private content-based gift recommendations

## Status and deployment boundary

Step 6 was deployed and verified live on 19 December 2026 through a single Lambda code update and Amplify Hosting job 6. Use the same app, user pool, DynamoDB table, Lambda and API. Bedrock remains disabled. No extra cloud service, API credentials, external model endpoint, network request, schema migration or runtime dependency is introduced.

## Algorithm

The 38-item catalogue contains generic gift concepts, categories, manually authored keywords and illustrative INR planning estimates. It does not contain current retailer offers, individual user data or commercially sourced prices.

1. Tokenize the catalogue, remove common stop words and normalize a small set of aliases.
2. Fit inverse document frequencies from the catalogue: IDF(t) = ln((1 + N)/(1 + df(t))) + 1.
3. Represent each catalogue item and each preference field as a sparse vector of (1 + ln(tf)) × IDF weights. Unrecognized tokens are dropped.
4. Compute cosine similarity with the wishlist and interest vectors independently. With both vectors present, score = 0.7 × cosine(wishlist, item) + 0.3 × cosine(interests, item); a single nonempty vector gets full weight.
5. Filter items so their illustrative INR estimate is no greater than the group budget. Rank by descending similarity, then lower price and stable catalogue ordering; return up to six positive matches.
6. If no recognized item fits, show general catalogue ideas with null relevance scores. For non-INR currency codes, amounts are labelled suggested budget allocations, not exchange-rate conversions or affordability guarantees.
7. Explain matches using fixed vocabulary intersections, not raw preference strings. The UI labels scores as text similarity scores (0–100), not probability, quality, customer ratings or purchase prices.

## Privacy and security

The new engine runs within the existing authenticated Lambda endpoint POST /ai/suggest. It obtains the group ID from the request and resolves the caller from the JWT, verifies active membership and the current draw, and reads only that giver's assigned recipient's wishlist. Client-specified user IDs, recipient IDs and preference arrays are ignored. No additional personal data is persisted, sent to external models or logged. The existing draw/version guard and no-store HTTP responses remain in place. Recovery invalidates old UI results.

The frontend requests the local engine only. The existing optional Bedrock code and per-draw/daily safeguards remain for compatibility, but the deployment must use empty bedrockModelId and bedrockModelArn. The Step 5 infrastructure is unchanged except for the updated Lambda code asset.

## Limitations

This is a content-based information retrieval/ML technique, not generative AI, a trained neural network or a collaborative filtering system. A small English-language keyword catalogue cannot cover every interest. It does not learn from clicks, transactions or user feedback; prices are illustrative and should be verified before buying. Tokenization does not understand negation or complex language, and relevance scores are not calibrated probabilities. Budget filtering applies to each candidate individually, not the combined cost of all offered alternatives.

## Demo

Create a fictional three-or-more-member exchange. Add interests such as “cricket, batting practice” to one participant's wishlist and “wireless headphones” to another. Draw, sign in as an assigned giver, and select **Find matching gifts**. Show how a cricket preference ranks cricket ideas and how the budget suppresses expensive options. An unmatched preference displays the general gift fallback rather than a fabricated score. Then demonstrate minimum-change dropout recovery and refresh the result for the new recipient.

## Deployment after approval only

Reuse the exact deployed Sydney account and outputs from config/deployed-public.json. Use the existing CloudFormation stack and Amplify app/branch, keeping Bedrock disabled and the current data. Review the change set before applying; only Lambda code (and CDK metadata, if needed) should change. Publish the frontend build to the existing branch once Lambda is healthy. Verify assets, unauthenticated denial, authenticated workflow and current costs separately; no plan upgrade or new app is required. See the historical Step 4/5 guides for details.

## Verification on 19 December 2026

- Backend type check and 45 Vitest tests passed, including nine recommendation-specific tests and two new authorization/version tests.
- Local HTTP integration: 65 assertions passed including content-based matching with disabled Bedrock and rejection of dropped callers.
- React DOM integration: five simulated users, creation/join, privacy, restrictions, draw, personalized ranking display, recovery and removal passed.
- Frontend production build passed; Vite warns that its main bundle exceeds 500 kB (existing Amplify dependency; not a build failure).
- Infrastructure TypeScript build, CDK synthesis and structural checks passed: 14 JWT-protected routes, exact live origin, retained table and user pool, no Bedrock invocation IAM grant, Node 24 Lambda.
- Compared synthesized resource properties and outputs with the previously deployed Step 5 template: the Lambda code asset is the only non-metadata change. The local preparation required no AWS calls; deployment subsequently updated only the code asset and hosting files.
- Authenticated live API testing subsequently passed using four isolated test users. All four were removed and the isolated exchange records cleaned up, leaving only a TTL-managed invitation hash. See LIVE_ACCEPTANCE.md. No pre-existing user accounts or exchange records were accessed or modified.
