# Set up your own copy

Each owner runs a separate copy of the app: their own server, database and email address. No data is shared between copies.

## 1. Get the code

Make your own copy of this repository on GitHub. Ask the current owner for access, then fork it or copy it to a new private repository.

## 2. Make the server on Render

1. In Render, select **New**, then **Blueprint**, and connect your repository. Render reads `render.yaml` and makes one web service with a 1 GB disk.
2. Before the first start, add these environment variables to the service:

| Variable | Required | What it is |
|---|---|---|
| `ADMIN_PASSCODE` | Yes | Your admin passcode. Use a long one. The server does not start without it. |
| `PUBLIC_BASE_URL` | Recommended | The address of your site, for example `https://your-app.onrender.com`. Used in links that the app sends. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | For outgoing email | The mail server that sends document requests and reminders. `SMTP_FROM` is the “From” address. |
| `INBOUND_DOMAIN` | For email-in | The domain that receives listing email, for example `docs.example.com`. Each listing gets `<listing>@INBOUND_DOMAIN`. |
| `RESEND_API_KEY` | For email-in | Resend API key. The app uses it to get attachments. |
| `RESEND_WEBHOOK_SECRET` | For email-in | The signing secret (`whsec_…`) from the Resend webhook. |
| `INBOUND_ALLOWED_SENDERS` | Optional | Only accept email from these addresses or `@domains`, separated by commas. |
| `ANTHROPIC_API_KEY` | Optional | Reads dates from an uploaded contract. |
| `REMINDER_HOUR`, `BACKUP_HOUR`, `BACKUP_KEEP` | Optional | When daily reminders and backups run, and how many backups to keep. |

3. Deploy.

## 3. Set up email-in (optional)

1. In Resend, add your receiving domain (the `INBOUND_DOMAIN` value) and add the DNS records that Resend shows.
2. In Resend, add a webhook for the `email.received` event. The address is `https://<your site>/api/inbound/resend`.
3. Copy the webhook signing secret into `RESEND_WEBHOOK_SECRET`.

## 4. First start

1. Open your site and sign in with your admin passcode.
2. The app asks for your name and email. They show in the banner at the top of every listing. Listings with no notification email use your email.
3. In **Settings**, you can:
   - Change your name and email (**Your details**).
   - Upload your own banner image (**Header banner**).
   - Upload your own default listing photo (**Default photo**).
   - Edit the starter document lists.

The app starts with one sample listing. Change it or delete it after you add your own listing.
