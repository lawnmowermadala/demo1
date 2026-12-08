import { createFileRoute } from "@tanstack/react-router";

import { verifyMetaSignature } from "@/lib/whatsapp";

/**
 * Meta (WhatsApp) calls this address. GET is the one-time "is this really your server" check when you save the
 * webhook in Meta; POST carries delivery receipts and customer replies. Every POST must be signed with the Meta
 * app secret. For now we only confirm receipt; customer replies still arrive in the WhatsApp Business app.
 */
export const Route = createFileRoute("/api/public/whatsapp-webhook")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = process.env["WHATSAPP_WEBHOOK_VERIFY_TOKEN"]?.trim();
        const q = new URL(request.url).searchParams;
        if (token && q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === token) {
          return new Response(q.get("hub.challenge") ?? "", { status: 200 });
        }
        return new Response("Forbidden", { status: 403 });
      },
      POST: async ({ request }) => {
        const appSecret = process.env["FACEBOOK_APP_SECRET"]?.trim();
        if (!appSecret) return new Response("Not set up", { status: 503 });
        const body = await request.text();
        if (
          !(await verifyMetaSignature(appSecret, body, request.headers.get("x-hub-signature-256")))
        ) {
          return new Response("Invalid signature", { status: 401 });
        }
        return new Response("OK", { status: 200 });
      },
    },
  },
});
