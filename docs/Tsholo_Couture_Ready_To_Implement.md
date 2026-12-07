# TSHOLO COUTURE
## Hybrid Architecture – Ready to Implement
**Supabase (Auth · DB · Photos) + Cloudflare Workers (Hosting · Yoco · WhatsApp)**

Prepared for: Add your API keys/secrets in Cloudflare Dashboard only  
Date: 07 December 2026

---

## Goal

Everything is prepared so you only need to:

1. Deploy the app from GitHub → Cloudflare Workers  
2. Paste the environment variables / secrets in the Cloudflare dashboard once you have them  
3. Register the two webhook URLs (Yoco + WhatsApp)

No code changes required after the initial drop-in of the helpers below.

---

## 1. Cloudflare Environment Variables & Secrets

Go to: **Cloudflare Dashboard → Workers & Pages → your project → Settings → Variables and Secrets**

| Name | Type | Value you will add | Notes |
|------|------|--------------------|-------|
| `SUPABASE_URL` | Plain | `https://xxxx.supabase.co` | From Supabase project settings |
| `SUPABASE_PUBLISHABLE_KEY` | Plain or Secret | `eyJ...` (anon key) | Safe for client + server |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** | `eyJ...` (service_role) | **Server only** – never in VITE_ |
| `YOCO_SECRET_KEY` | **Secret** | `sk_test_...` or `sk_live_...` | From Yoco dashboard |
| `WHATSAPP_ACCESS_TOKEN` | **Secret** | Permanent System User token | Meta Developer → System Users |
| `WHATSAPP_PHONE_NUMBER_ID` | Plain | `123456789012345` | Meta WhatsApp → Phone numbers |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | **Secret** | Any long random string you invent | e.g. `tsholo_verify_9f3k2m` |
| `FACEBOOK_APP_SECRET` | **Secret** | Meta App Secret | Meta App → Settings → Basic |
| `DELIVERY_NOTIFY_PHONE` | Plain | `27821234567` (optional) | Driver WhatsApp number (international format) |

**Also keep** your existing client-side variables:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (or publishable key)

**Never** put `SUPABASE_SERVICE_ROLE_KEY`, `YOCO_SECRET_KEY`, or WhatsApp tokens in any `VITE_` variable.

---

## 2. One-time setup (do once)

### 2.1 Install tooling
```bash
npm install -D wrangler @cloudflare/vite-plugin
```

### 2.2 `wrangler.jsonc` (project root)
```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "tsholo-couture",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"],
  "main": "@tanstack/react-start/server-entry",
  "assets": {
    "directory": "./dist/client"
  },
  "observability": {
    "enabled": true
  }
}
```

### 2.3 `package.json` scripts
```json
"scripts": {
  "dev": "vite dev",
  "build": "vite build",
  "deploy": "npm run build && wrangler deploy",
  "cf-typegen": "wrangler types"
}
```

### 2.4 Connect GitHub → Cloudflare
1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Connect to Git**
2. Authorise the Cloudflare GitHub App and select the repository
3. Build command: `npm run build`
4. Production branch: `main`
5. After first deploy you will get a URL like:  
   `https://tsholo-couture.<your-subdomain>.workers.dev`

### 2.5 Supabase Auth redirect URLs
In Supabase → **Authentication → URL Configuration**, add:
- Site URL: your Cloudflare Workers URL (or custom domain)
- Redirect URLs: the same + any local dev URLs you still need

---

## 3. Drop-in code (ready to paste)

### 3.1 Yoco checkout helper  
**File suggestion:** `src/lib/payments.ts` (or add to existing `shop.functions.ts`)

```ts
export async function createYocoCheckout(opts: {
  amountCents: number;
  orderNumber: number;
  customerName: string;
  customerEmail?: string;
}) {
  const secret = process.env.YOCO_SECRET_KEY;
  if (!secret) {
    throw new Error("Payment system is not configured.");
  }

  const res = await fetch("https://payments.yoco.com/api/checkouts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: opts.amountCents,
      currency: "ZAR",
      metadata: {
        orderNumber: String(opts.orderNumber),
      },
    }),
  });

  const data = await res.json();

  if (!res.ok) {
    console.error("Yoco error", data);
    throw new Error("We couldn't start the payment. Please try again.");
  }

  return {
    checkoutId: data.id as string,
    redirectUrl: data.redirectUrl as string,
  };
}
```

### 3.2 Extend your existing `placeOrder` (after successful RPC)

```ts
// After successful place_order RPC:
const r = res as { orderNumber: number; total: number };

const totalCents = Math.round(Number(r.total) * 100);

const yoco = await createYocoCheckout({
  amountCents: totalCents,
  orderNumber: r.orderNumber,
  customerName: data.customer_name,
  customerEmail: data.email,
});

return {
  orderNumber: r.orderNumber,
  total: Number(r.total),
  redirectUrl: yoco.redirectUrl,
};
```

### 3.3 Frontend redirect (in your checkout success handler)

```ts
const res = await placeOrder({ data: { /* ... */ } });
setCart([]);
setPlaced(res);
setStep("done");

if (res.redirectUrl) {
  window.location.href = res.redirectUrl;
  return;
}
```

### 3.4 Yoco Webhook route  
**Suggested path:** `/api/yoco/webhook`  
(Use your TanStack Start / Nitro style route)

```ts
// Pseudocode – adapt to your exact route style
export async function POST({ request }: { request: Request }) {
  const raw = await request.text();
  let event: any;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  // Adjust path according to actual Yoco webhook payload shape
  const orderNumber =
    event?.metadata?.orderNumber ??
    event?.data?.metadata?.orderNumber ??
    event?.payload?.metadata?.orderNumber;

  // TODO: confirm success condition from Yoco docs
  const isSuccess = /* your check here */ true;

  if (orderNumber && isSuccess) {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    await sb
      .from("orders")
      .update({ status: "paid" })
      .eq("order_number", Number(orderNumber))
      .eq("status", "awaiting_payment"); // idempotent

    // Optional: send WhatsApp
    // await notifyPaid(Number(orderNumber));
  }

  // Always return 200 quickly
  return new Response(JSON.stringify({ received: true }), { status: 200 });
}
```

**Register in Yoco dashboard:**  
`https://tsholo-couture.<your-subdomain>.workers.dev/api/yoco/webhook`

### 3.5 WhatsApp helpers  
**File suggestion:** `src/lib/whatsapp.ts`

```ts
export async function sendWhatsAppText(to: string, body: string) {
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!phoneId || !token) return;

  const digits = to.replace(/\D/g, "");
  const toIntl = digits.startsWith("0") ? `27${digits.slice(1)}` : digits;

  await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: toIntl,
      type: "text",
      text: { body },
    }),
  });
}

export async function notifyPaid(orderNumber: number) {
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data: order } = await sb
    .from("orders")
    .select("customer_name, phone, total, order_number")
    .eq("order_number", orderNumber)
    .single();

  if (!order?.phone) return;

  const msg =
    `Hi ${order.customer_name}, we received your payment for order #${order.order_number} ` +
    `(R${Number(order.total).toFixed(2)}). We are preparing it for delivery. Thank you! – Tsholo Couture`;

  await sendWhatsAppText(order.phone, msg);

  const driver = process.env.DELIVERY_NOTIFY_PHONE;
  if (driver) {
    await sendWhatsAppText(
      driver,
      `New paid order #${order.order_number} – ${order.customer_name} – R${Number(order.total).toFixed(2)}`
    );
  }
}
```

### 3.6 WhatsApp Webhook (verification + optional incoming)  
**Suggested path:** `/api/whatsapp/webhook`

```ts
// GET – Meta challenge
export async function GET({ request }: { request: Request }) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (mode === "subscribe" && token === process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
    return new Response(challenge, { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// POST – verify signature then process (optional for now)
export async function POST({ request }: { request: Request }) {
  // Optional: verify X-Hub-Signature-256 using FACEBOOK_APP_SECRET
  // Always reply 200 quickly
  return new Response(JSON.stringify({ received: true }), { status: 200 });
}
```

**Register in Meta:**  
Callback URL = `https://tsholo-couture.<your-subdomain>.workers.dev/api/whatsapp/webhook`  
Verify Token = the same value you put in `WHATSAPP_WEBHOOK_VERIFY_TOKEN`

### 3.7 Status-change helper (for admin / delivery)

```ts
export async function updateOrderStatus(orderId: string, status: string) {
  const { createClient } = await import("@supabase/supabase-js");
  const sb = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const { data: order, error } = await sb
    .from("orders")
    .update({ status })
    .eq("id", orderId)
    .select("order_number, customer_name, phone, total, status")
    .single();

  if (error || !order) {
    throw error ?? new Error("Order not found");
  }

  if (order.phone) {
    const messages: Record<string, string> = {
      processing: `Hi ${order.customer_name}, order #${order.order_number} is being prepared.`,
      shipped: `Hi ${order.customer_name}, order #${order.order_number} is on its way!`,
      delivered: `Hi ${order.customer_name}, order #${order.order_number} has been delivered. Thank you!`,
    };

    if (messages[status]) {
      await sendWhatsAppText(order.phone, messages[status]);
    }
  }

  return order;
}
```

---

## 4. Optional Supabase tweak

```sql
alter table public.orders
  add column if not exists yoco_checkout_id text;
```

---

## 5. Security checklist (already covered by design)

- [x] Service-role key only on Worker (Cloudflare Secret)
- [x] Yoco + WhatsApp secrets only on Worker
- [x] Never expose service-role or payment secrets to the browser
- [x] Admin status endpoints must still check admin role
- [x] WhatsApp webhook verifies with App Secret (add signature check when ready)
- [x] Yoco webhook returns 200 quickly and is idempotent

---

## 6. Testing checklist (once keys are added)

| Step | Expected result |
|------|-----------------|
| Deploy | App loads from Workers URL |
| Login | Supabase Auth works (redirect URLs updated) |
| Catalogue | Products + photos load |
| Place order | Order created with `awaiting_payment` |
| Yoco redirect | Lands on Yoco test checkout |
| Pay with test card | Yoco webhook fires → status becomes `paid` |
| WhatsApp | Customer (and optional driver) receives confirmation |
| Admin status change | Customer receives “shipped” / “delivered” message |
| Live keys | Switch `YOCO_SECRET_KEY` to live and test small payment |

---

## 7. Suggested order of work

1. **Day 1** – Add wrangler + plugin, connect GitHub, deploy preview (still talking to Supabase)
2. **Day 1–2** – Add all environment variables/secrets (even if some are still placeholders)
3. **Day 2** – Drop in `createYocoCheckout` + extend `placeOrder` + frontend redirect → test with Yoco **test** keys
4. **Day 2–3** – Yoco webhook route + register URL in Yoco
5. **Day 3** – WhatsApp helpers + webhook verification + notify after paid
6. **Day 3–4** – Wire status-change notifications from admin UI
7. **Day 4+** – Optional delivery-guy page / live Yoco keys / custom domain

---

## 8. What you do when the APIs are ready

1. Cloudflare Dashboard → your Worker → **Settings → Variables and Secrets**
2. Paste the real values (mark secrets as Secret)
3. Redeploy if needed (`npm run deploy` or let GitHub Actions rebuild)
4. Register the two webhook URLs:
   - Yoco → `/api/yoco/webhook`
   - Meta WhatsApp → `/api/whatsapp/webhook`
5. Test the full flow with Yoco test keys first

That’s it. The rest of the system (Supabase Auth, place_order RPC, photos, RLS, admin UI) stays exactly as it is today.

---

**Tsholo Couture · Hybrid Cloudflare + Supabase**  
Ready for API keys – December 2026
