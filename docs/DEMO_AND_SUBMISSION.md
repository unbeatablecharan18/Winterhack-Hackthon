# Winter Hacks submission package — Secret Santa, Sorted

## Submission title
Secret Santa, Sorted — a private, dropout-resilient gift exchange on AWS

## Short write-up

Festive exchanges are easy until someone drops out after the draw, especially when people have already planned or purchased gifts. Secret Santa, Sorted helps university clubs, families and friends run a gift exchange without sharing everyone’s private wishlist or redrawing unnecessarily.

The React interface supports invitation-based groups, wishlist entry, pair restrictions, organizer readiness, private recipient reveals and budget-aware recommendations. The backend uses randomized Hopcroft–Karp matching to find a valid one-to-one assignment and the Hungarian algorithm to minimize changed recipient assignments among remaining givers after a dropout. An atomic, version-guarded DynamoDB transaction prevents partially updated draws. A private content-based TF-IDF and cosine similarity recommender ranks a curated catalogue of 38 gift ideas and filters estimates by each group's budget. No external inference or live product-price claims are made.

AWS Amplify Hosting serves the frontend. Cognito authenticates participants, API Gateway validates JWTs, Lambda enforces group membership and executes algorithms, and encrypted DynamoDB stores private state; the infrastructure is managed through AWS CDK and CloudFormation. Bedrock is disabled. The live Sydney deployment was verified with four synthetic authenticated participants, including join, assignment, ranked suggestions, dropout recovery and removed-user denial. Local checks include 45 Vitest tests and 65 HTTP assertions.

AI tools used: ChatGPT assisted extensively with coding, debugging, testing, documentation, deployment and preparation of this demo. Third-party libraries are listed in package manifests. Original implementation plans and source files were supplied by the participant. The silent demo uses genuine browser captures of the deployed app with fictional test participants and actual verified API responses.

Live application: https://main.dhmfvdq1k8v8i.amplifyapp.com/

## Official submission checklist

Official event: https://www.wemakedevs.org/aws/winter
Rules: https://www.wemakedevs.org/aws/winter/rules
Deadline: Sunday 20 December 2026, midnight IST (per official event page).
- Public source repository: publish clean source and lockfiles; retain existing genuine commit history. Do not publish the original uploaded reference PDFs, credentials or test tokens.
- Video: upload the [2:47 silent live demonstration](../media/Secret-Santa-Sorted-Real-Live-Demo.mp4) to YouTube as unlisted; confirm signed-out access.
- Write-up: use the text above, honestly disclose AI use.
- Check eligibility and verify enrollment through AWS Builder Center. Only participate if project work began during the event, source publication is authorized, and team rules are met.
- Complete the official event's submission form once per team.

The unlisted YouTube URL and final form receipt must be verified before submission.
