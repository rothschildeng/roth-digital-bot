// GET /api/token — mints a short-lived JWT with the Vercel KMS issuer's key.
// The private key never leaves KMS; the function authenticates with its own
// Vercel OIDC token, so this only works on Vercel (not locally).
//
// Required env (Vercel → Project → Settings → Environment Variables):
//   TOKEN_ROUTE_SECRET  – shared key the caller must send
//   KMS_ISSUER_ID       – optional; defaults to the issuer below
//   KMS_TOKEN_TTL       – optional; seconds, defaults to 300
import { signJWT } from "@vercel/kms";

const DEFAULT_ISSUER_ID = "af0cee6b-774e-4fa9-8f5e-f93695d02437";

function json(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function suppliedSecret(request) {
  const header = request.headers.get("x-api-key");
  if (header) return header;
  const auth = request.headers.get("authorization") || "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : "";
}

export async function GET(request) {
  const secret = process.env.TOKEN_ROUTE_SECRET || "";
  // Fail closed: without a configured secret this endpoint stays disabled.
  if (!secret) {
    return json({ ok: false, error: "TOKEN_ROUTE_SECRET is not set" }, 503);
  }
  if (suppliedSecret(request) !== secret) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  const ttl = Number.parseInt(process.env.KMS_TOKEN_TTL || "300", 10);
  try {
    const { token } = await signJWT({
      issuerId: process.env.KMS_ISSUER_ID || DEFAULT_ISSUER_ID,
      claims: {
        accountId: "acct_123",
        role: "admin",
      },
      ttl: Number.isFinite(ttl) && ttl > 0 ? ttl : 300,
    });
    return json({ token });
  } catch (e) {
    console.error("signJWT failed:", e && e.message);
    return json({ ok: false, error: "signing failed" }, 502);
  }
}
