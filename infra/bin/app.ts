#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { SecretSantaStack } from "../lib/secret-santa-stack";

const app = new cdk.App();
const frontendOrigin = app.node.tryGetContext("frontendOrigin") ?? "http://localhost:5173";
const bedrockModelId = app.node.tryGetContext("bedrockModelId") ?? "";
const bedrockModelArn = app.node.tryGetContext("bedrockModelArn") ?? "";

new SecretSantaStack(app, "SecretSantaSortedStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
  frontendOrigin,
  bedrockModelId,
  bedrockModelArn,
});
