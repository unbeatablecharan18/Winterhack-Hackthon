import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import { HttpMethod } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";

export interface SecretSantaStackProps extends cdk.StackProps {
  frontendOrigin: string;
  bedrockModelId?: string;
  bedrockModelArn?: string;
}

export class SecretSantaStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: SecretSantaStackProps) {
    super(scope, id, props);

    if (Boolean(props.bedrockModelId) !== Boolean(props.bedrockModelArn)) {
      throw new Error("Provide both bedrockModelId and bedrockModelArn to enable Bedrock, or provide neither.");
    }

    const origin = new URL(props.frontendOrigin);
    if (origin.origin !== props.frontendOrigin ||
        (origin.protocol !== "https:" && !(origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname)))) {
      throw new Error("frontendOrigin must be an exact HTTPS origin (or localhost for development), without a trailing slash.");
    }
    const userPool = new cognito.UserPool(this, "SecretSantaUserPool", {
      userPoolName: "secret-santa-sorted-users",
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: {
        email: { required: true, mutable: true },
      },
      passwordPolicy: {
        minLength: 12,
        requireDigits: true,
        requireLowercase: true,
        requireUppercase: true,
        requireSymbols: true,
        tempPasswordValidity: cdk.Duration.days(3),
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const userPoolClient = userPool.addClient("SecretSantaWebClient", {
      userPoolClientName: "secret-santa-sorted-web",
      generateSecret: false,
      disableOAuth: true,
      authFlows: { userSrp: true },
      preventUserExistenceErrors: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
    });

    const table = new dynamodb.Table(this, "SecretSantaTable", {
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      timeToLiveAttribute: "expiresAt",
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const apiHandler = new NodejsFunction(this, "SecretSantaApiHandler", {
      functionName: "secret-santa-sorted-api",
      entry: path.join(__dirname, "../../backend/src/index.ts"),
      depsLockFilePath: path.join(__dirname, "../../backend/package-lock.json"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_24_X,
      timeout: cdk.Duration.seconds(28),
      memorySize: 512,
      environment: {
        TABLE_NAME: table.tableName,
        BEDROCK_MODEL_ID: props.bedrockModelId ?? "",
        NODE_OPTIONS: "--enable-source-maps",
      },
      bundling: {
        bundleAwsSDK: true,
        minify: true,
        sourceMap: true,
        target: "node24",
        format: OutputFormat.CJS,
      },
    });

    table.grantReadWriteData(apiHandler);

    if (props.bedrockModelId && props.bedrockModelArn) {
      apiHandler.addToRolePolicy(new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [props.bedrockModelArn],
      }));
    }

    const issuer = `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}`;
    const jwtAuthorizer = new HttpJwtAuthorizer("SecretSantaCognitoJwtAuthorizer", issuer, {
      jwtAudience: [userPoolClient.userPoolClientId],
    });

    const allowedOrigins = [props.frontendOrigin];
    const api = new apigwv2.HttpApi(this, "SecretSantaHttpApi", {
      apiName: "secret-santa-sorted-api",
      corsPreflight: {
        allowOrigins: allowedOrigins,
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowHeaders: ["authorization", "content-type"],
        maxAge: cdk.Duration.hours(1),
      },
    });

    // Protect the demo from accidental floods. These are best-effort targets,
    // not billing caps. AI has an additional persistent per-draw claim.
    const stage = api.defaultStage?.node.defaultChild as apigwv2.CfnStage | undefined;
    if (stage) {
      stage.defaultRouteSettings = { throttlingBurstLimit: 30, throttlingRateLimit: 15 };
      stage.addPropertyOverride("RouteSettings", { "POST /ai/suggest": { ThrottlingBurstLimit: 3, ThrottlingRateLimit: 1 } });
    }
    const integration = new HttpLambdaIntegration("SecretSantaLambdaIntegration", apiHandler);
    const routes: Array<{ path: string; methods: HttpMethod[] }> = [
      { path: "/groups", methods: [HttpMethod.GET, HttpMethod.POST] },
      { path: "/groups/{groupId}/join", methods: [HttpMethod.POST] },
      { path: "/groups/{groupId}/invite", methods: [HttpMethod.POST] },
      { path: "/groups/{groupId}/progress", methods: [HttpMethod.GET] },
      { path: "/groups/{groupId}/participants", methods: [HttpMethod.GET] },
      { path: "/groups/{groupId}/wishlist", methods: [HttpMethod.GET, HttpMethod.PUT] },
      { path: "/groups/{groupId}/constraints", methods: [HttpMethod.GET, HttpMethod.PUT] },
      { path: "/groups/{groupId}/assign", methods: [HttpMethod.POST] },
      { path: "/groups/{groupId}/dropout", methods: [HttpMethod.POST] },
      { path: "/groups/{groupId}/reveal", methods: [HttpMethod.GET] },
      { path: "/ai/suggest", methods: [HttpMethod.POST] },
    ];

    for (const route of routes) {
      api.addRoutes({
        path: route.path,
        methods: route.methods,
        integration,
        authorizer: jwtAuthorizer,
      });
    }

    new cdk.CfnOutput(this, "ApiUrl", { value: api.apiEndpoint });
    new cdk.CfnOutput(this, "UserPoolId", { value: userPool.userPoolId });
    new cdk.CfnOutput(this, "UserPoolClientId", { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, "AwsRegion", { value: this.region });
    new cdk.CfnOutput(this, "DynamoTableName", { value: table.tableName });
    new cdk.CfnOutput(this, "FrontendOriginConfigured", { value: props.frontendOrigin });
  }
}

