import { UserManager, WebStorageStateStore, type User } from "oidc-client-ts";

export const usesOidc = process.env.NEXT_PUBLIC_ORI_AUTH_PROVIDER === "oidc";

let manager: UserManager | undefined;
let callback: Promise<User> | undefined;

export function identityClient(): UserManager {
  if (manager) return manager;
  const authority = process.env.NEXT_PUBLIC_ORI_OIDC_AUTHORITY;
  const clientId = process.env.NEXT_PUBLIC_ORI_OIDC_CLIENT_ID;
  const apiScope = process.env.NEXT_PUBLIC_ORI_OIDC_API_SCOPE;
  if (!authority || !clientId || !apiScope) {
    throw new Error("ORI sign-in configuration is incomplete.");
  }
  const redirect = new URL("/", window.location.origin).href;
  manager = new UserManager({
    authority,
    client_id: clientId,
    redirect_uri: redirect,
    post_logout_redirect_uri: redirect,
    response_type: "code",
    scope: `openid profile ${apiScope}`,
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
    loadUserInfo: false,
    automaticSilentRenew: false,
  });
  return manager;
}

export function readSession(): Promise<User | null> {
  const client = identityClient();
  if (callback) return callback;
  const query = new URLSearchParams(window.location.search);
  if (query.has("state") && (query.has("code") || query.has("error"))) {
    const url = window.location.href;
    window.history.replaceState(null, "", "/");
    callback = client.signinRedirectCallback(url).finally(() => {
      callback = undefined;
    });
    return callback;
  }
  return client.getUser();
}

export async function addIdentity(headers: Headers): Promise<void> {
  if (usesOidc) {
    const user = await identityClient().getUser();
    if (user && !user.expired)
      headers.set("Authorization", `Bearer ${user.access_token}`);
  } else {
    headers.set("X-Dev-User", "local-user");
  }
}

export async function expireIdentity(): Promise<void> {
  if (usesOidc) await identityClient().removeUser();
}
