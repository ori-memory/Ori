# Configure Entra External ID and Gemini

Use an authorized Entra External ID external tenant. Register two applications in that tenant.

1. Register an API and expose a delegated scope named `access_as_user`. Set the API registration to issue v2 access tokens. Keep the API application client ID for audience validation.
2. Register a single-page application. Set its redirect URI and logout redirect URI to the exact deployed ORI origin with a trailing slash. Add delegated permission for the ORI API scope. Associate the application with a sign-up and sign-in user flow and provision two test accounts.
3. Read the external tenant's [OIDC metadata](https://learn.microsoft.com/en-us/azure/active-directory/develop/active-directory-token-and-claims). Use its exact `issuer` and `jwks_uri` values. See the [Entra web API setup guide](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-web-app-node-sign-in-call-api) for scope registration.
4. Set the following API environment variables in the service configuration. Set `GEMINI_API_KEY` through the deployment secret store.

   ```dotenv
   ORI_ENV=production
   ORI_AUTH_PROVIDER=oidc
   ORI_OIDC_ISSUER=<metadata issuer>
   ORI_OIDC_JWKS_URL=<metadata jwks_uri>
   ORI_OIDC_AUDIENCE=<API application client ID>
   ORI_OIDC_SCOPE=access_as_user
   ORI_WEB_ORIGIN=https://<web-origin>
   ORI_DATABASE_URL=<dedicated database connection URL>
   ORI_EMBEDDING_PROVIDER=gemini
   ```

5. Set these public variables before building the web client. Use the external tenant authority matching the discovery document. Entra discovery and token issuers can have different hostnames.

   ```dotenv
   NEXT_PUBLIC_ORI_AUTH_PROVIDER=oidc
   NEXT_PUBLIC_ORI_OIDC_AUTHORITY=https://<subdomain>.ciamlogin.com/<tenant-id>/v2.0
   NEXT_PUBLIC_ORI_OIDC_CLIENT_ID=<SPA application client ID>
   NEXT_PUBLIC_ORI_OIDC_API_SCOPE=api://<API application client ID>/access_as_user
   NEXT_PUBLIC_API_URL=https://<api-origin>
   ```

6. Deploy to authorized staging. Sign in and out with both users and verify private conversations, streams and documents. Check an expired session and use the configured Gemini instance for a grounded response. Keep access tokens, signing keys and API credentials out of the verification artifacts.

The local API regression uses an isolated HTTP JWKS endpoint and generated RSA signing keys. The real External ID and live Gemini gates await authorized configuration.
