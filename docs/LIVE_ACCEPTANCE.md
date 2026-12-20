# Live acceptance — 19 December 2026

Deployment: https://main.dhmfvdq1k8v8i.amplifyapp.com/ (AWS Sydney). CloudFormation UPDATE_COMPLETE; existing Lambda Active/Successful; Amplify Hosting job 6 SUCCEED. Four production assets matched the release ZIP byte-for-byte. Lambda code SHA matched the uploaded bundle. Bedrock environment setting empty. All fourteen API routes require JWT. Anonymous requests to /groups, /ai/suggest and /groups/test/progress returned 401.

## Live authenticated test

Four newly created synthetic Cognito accounts (Alice, Bob, Charlie, Diana) authenticated using the real Amplify SRP flow. No messages were sent to their reserved example.invalid email addresses. A separate QA exchange was created; real access tokens exercised the public API, including its actual Lambda and DynamoDB. No existing participant data was read or modified.

| Check | Outcome |
|---|---|
| Four real Cognito SRP sign-ins | Pass |
| Create group, join all four, submit private wishlists | Pass |
| Organizer readiness (4/4), member access denial, private roster | Pass |
| Pair restriction and member draw denial | Pass |
| Valid constrained one-to-one draw, private caller-only reveals | Pass |
| Recommendation computed from caller's actual assigned recipient; client supplied preference override ignored | Pass |
| INR 1,000 budget filter, TF-IDF catalogue ranking, non-null similarity scores | Pass |
| Remove one participant, preserve valid assignments where possible, draw version increments | Pass |
| Removed participant denied reveal and suggestions | Pass |
| Recomputed recommendation returns draw version 2 | Pass |

Observed result for the fictitious assigned recipient Diana with wishlist "wireless headphones", budget INR 1,000:
- Wireless mouse, estimate INR 799, relevance score 33/100.
- RGB gaming mouse, estimate INR 899, relevance score 16/100.

The desired headphones in the catalogue cost INR 1,499 and therefore did not pass the budget filter. Related wireless items ranked instead. Prices are manually curated estimates, and scores are text similarity rather than probabilities.

Recovery: four to three members, draw version 1 to 2, two surviving assignments changed. The observed changed count equaled the measured changes in before/after private reveals.

Cleanup: 22 isolated group/pointer records and the four synthetic identities were removed. One hashed invitation record expires by the configured TTL; the underlying group no longer exists. No real user's records were touched.

Limitations: authenticated testing exercised the real production API using its frontend authentication library; the sign-in page was visually checked. The full signed-in UI workflow was tested locally in the React DOM harness, not browser-recorded live. No production load test or security certification is claimed. AWS credits were not re-verified.


## Live browser acceptance — 20 December 2026

A second isolated acceptance test used the deployed React application and four fictional Cognito identities. The silent demonstration was edited from genuine browser captures (not a mockup).

- Created an exchange, joined four participants, saved private wishlists and verified 4/4 organizer readiness.
- Configured pair restrictions, drew valid assignments and privately revealed a recipient.
- Displayed budget-aware gift recommendations.
- Verified an impossible dropout was rejected without modifying the existing draw. After removing the conflicting restriction, removed one fictional member: three members remained, draw version advanced to 2 and two surviving assignments changed.
- Verified the removed member no longer had the exchange in their group list.
- Cleaned up 23 isolated test records (including the invitation) and all four test accounts. Existing records were untouched.

Known UX limitation: changing the invite hash in an already-open tab may need a reload or manually entering the invitation code. No application code was changed during this recording. This is functional acceptance, not a penetration test or load test.

[Silent live demonstration](../media/Secret-Santa-Sorted-Real-Live-Demo.mp4)
