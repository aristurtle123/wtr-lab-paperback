import { CloudflareError } from "@paperback/types";

import { getRequireSignInSetting } from "./forms";
import { DOMAIN } from "./models";
import { isRecord } from "./utils";

export const LOGIN_URL = `${DOMAIN}/auth/login`;

const SIGNED_IN_TTL_MS = 10 * 60_000;
const SIGNED_OUT_TTL_MS = 5_000;

let cached: { signedIn: boolean; expires: number } | undefined;
let pending: Promise<boolean> | undefined;

/** Call after new cookies are saved, so the next check asks the site again. */
export function resetSession(): void {
  cached = undefined;
  pending = undefined;
}

async function fetchSignedIn(): Promise<boolean> {
  const [, buffer] = await Application.scheduleRequest({
    url: `${DOMAIN}/api/auth/get-session`,
    method: "GET",
    headers: { accept: "application/json" },
  });
  let json: unknown;
  try {
    json = JSON.parse(Application.arrayBufferToUTF8String(buffer));
  } catch {
    return false;
  }
  // The user may sit at the top level or under session/data.
  const hasUser = (node: unknown, depth: number): boolean =>
    isRecord(node) &&
    (Boolean(node.user) ||
      (depth < 2 && (hasUser(node.session, depth + 1) || hasUser(node.data, depth + 1))));
  return hasUser(json, 0);
}

export async function isSignedIn(): Promise<boolean> {
  if (cached && Date.now() < cached.expires) return cached.signedIn;
  if (!pending) {
    // Home loads several sections at once; let them share one check.
    const request = fetchSignedIn();
    pending = request;
    try {
      const signedIn = await request;
      if (pending === request) {
        cached = {
          signedIn,
          expires: Date.now() + (signedIn ? SIGNED_IN_TTL_MS : SIGNED_OUT_TTL_MS),
        };
      }
      return signedIn;
    } finally {
      if (pending === request) pending = undefined;
    }
  }
  return pending;
}

// Paperback only offers a web view for this error type, so it doubles as the sign-in prompt.
export function signInError(): CloudflareError {
  return new CloudflareError(
    { url: LOGIN_URL, method: "GET" },
    "Sign in to WTR-LAB first, in this extension's settings.",
  );
}

export async function requireSignIn(): Promise<void> {
  if (getRequireSignInSetting() && !(await isSignedIn())) throw signInError();
}
