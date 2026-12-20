import { Amplify } from "aws-amplify";

const userPoolId = import.meta.env.VITE_USER_POOL_ID;
const userPoolClientId = import.meta.env.VITE_USER_POOL_CLIENT_ID;

const apiUrl = import.meta.env.VITE_API_URL;
export const configError = !userPoolId || !userPoolClientId || !apiUrl
  ? "Configure VITE_USER_POOL_ID, VITE_USER_POOL_CLIENT_ID, and VITE_API_URL before starting the app."
  : null;

// Amplify Auth is connecting to the Cognito User Pool created by AWS CDK.
// An Identity Pool is not required because API Gateway uses the Cognito JWT.
if (!configError) Amplify.configure({
  Auth: {
    Cognito: {
      userPoolId,
      userPoolClientId,
      loginWith: { email: true },
      signUpVerificationMethod: "code",
      userAttributes: { email: { required: true } },
      passwordFormat: {
        minLength: 12,
        requireLowercase: true,
        requireUppercase: true,
        requireNumbers: true,
        requireSpecialCharacters: true,
      },
    },
  },
});
