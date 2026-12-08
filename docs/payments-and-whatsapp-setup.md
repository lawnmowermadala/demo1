# Yoco payments, WhatsApp messages and delivery alerts: setup

All of this is already in the shop. Each part stays **off** until its key is added in
**Vercel > your project > Settings > Environment Variables**. Until then the shop works exactly as before
(orders are saved to pay later). After adding or changing any setting, **redeploy** (Deployments > ⋯ > Redeploy).

Never put these values in the code, in GitHub, in a `VITE_` variable, or in a chat.

## What switches on with what

| Feature | Needs these settings |
|---|---|
| Customer pays on Yoco's page; order becomes **Paid** by itself | `YOCO_SECRET_KEY`, `YOCO_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` |
| WhatsApp message to the customer when you change an order's status in admin | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` |
| WhatsApp alert to your delivery person when an order is paid | the two above + `DELIVERY_NOTIFY_PHONE` |
| Meta can confirm and call the shop's WhatsApp webhook | `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `FACEBOOK_APP_SECRET` |

## All settings

| Name | Type in Vercel | Where it comes from |
|---|---|---|
| `YOCO_SECRET_KEY` | Secret | Yoco Business Portal > Developers > API keys. Use the `sk_test_...` key first, `sk_live_...` at launch |
| `YOCO_WEBHOOK_SECRET` | Secret | Returned **once** when you register the webhook (below). Starts with `whsec_` |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret | Supabase project settings > API keys (service role). Lets the payment webhook mark an order paid |
| `SITE_URL` | Config | Optional. Your shop address, e.g. `https://tsholofasionhousedemo1.vercel.app`. Where Yoco sends customers back to |
| `WHATSAPP_ACCESS_TOKEN` | Secret | Meta Business settings > System users > a permanent token with WhatsApp permissions |
| `WHATSAPP_PHONE_NUMBER_ID` | Config | Meta developer dashboard > WhatsApp > API setup |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Secret | Any long random text you make up. Type the same text into Meta's webhook page |
| `FACEBOOK_APP_SECRET` | Secret | Meta developer dashboard > App settings > Basic > App secret |
| `DELIVERY_NOTIFY_PHONE` | Config | Optional. Delivery person's WhatsApp number, e.g. `0821234567` |
| `WHATSAPP_USE_TEMPLATES` | Config | Set to `true` once your message templates are approved (see below) |
| `WHATSAPP_TEMPLATE_LANG` | Config | Optional, default `en` |

## Yoco: register the webhook (once per key type)

Your two web addresses are:

- Yoco: `https://YOUR-SHOP-ADDRESS/api/public/yoco-webhook`
- WhatsApp (Meta): `https://YOUR-SHOP-ADDRESS/api/public/whatsapp-webhook`

Register the Yoco one in Windows PowerShell (replace the two capitalised parts):

```powershell
$body = @{ name = "tsholo-orders"; url = "https://YOUR-SHOP-ADDRESS/api/public/yoco-webhook" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "https://payments.yoco.com/api/webhooks" `
  -Headers @{ Authorization = "Bearer YOUR_YOCO_SECRET_KEY" } -ContentType "application/json" -Body $body
```

The answer contains a `secret`. **Copy it now, it is shown only once.** That is `YOCO_WEBHOOK_SECRET`.
Yoco allows 5 webhooks per account, so register one. A test key and a live key get separate webhooks, so
repeat this with the live key at launch and swap both `YOCO_SECRET_KEY` and `YOCO_WEBHOOK_SECRET`.
If PowerShell reports an error, check Yoco's "Register webhook" page for the current address.

## Yoco: test before going live

1. Use the `sk_test_...` key and its webhook secret, redeploy.
2. Place an order in the shop. You are sent to Yoco's page. Pay with Yoco's test card (listed in their developer docs).
3. In admin > Orders the order should change from **Awaiting payment** to **Paid** within seconds.
4. If it stays awaiting: Vercel > Logs, and search for `PAID BUT` or `Yoco`. The log says what didn't match.

How it protects you: a payment is accepted only if the request is signed by Yoco and is under 3 minutes old,
the order exists, and the amount paid equals the order total. An order moves to Paid once, even if Yoco repeats
the message. If a payment can't be matched to an order, the log says `PAID BUT UNMATCHED`, so you can mark it
paid by hand.

## WhatsApp: message templates

WhatsApp only lets a business send free text to someone who messaged it in the last 24 hours. Messages the shop
starts need **approved templates**. In Meta WhatsApp Manager > Message templates, create these (category
**Utility**, language English) with exactly these names, then set `WHATSAPP_USE_TEMPLATES=true`:

| Template name | Body text |
|---|---|
| `tsholo_order_paid` | Hi {{1}}, we received your payment for order #{{2}} ({{3}}). We are preparing it for delivery. Thank you! - Tsholo Couture |
| `tsholo_order_processing` | Hi {{1}}, order #{{2}} is being prepared. - Tsholo Couture |
| `tsholo_order_shipped` | Hi {{1}}, order #{{2}} is on its way! - Tsholo Couture |
| `tsholo_order_delivered` | Hi {{1}}, order #{{2}} has been delivered. Thank you for shopping with Tsholo Couture! |
| `tsholo_driver_order` | New paid order #{{1}} - {{2}} - {{3}} |

Meta's webhook page: Callback URL = the WhatsApp address above, Verify token = your
`WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Customer messages still arrive in the WhatsApp Business app.

## Which status sends which message

Paid, Processing, Shipped and Delivered message the customer. Paid also alerts the delivery person.
Awaiting payment and Cancelled send nothing. A failed WhatsApp message never blocks an order, a payment or a
status change; admin shows a small warning instead.
