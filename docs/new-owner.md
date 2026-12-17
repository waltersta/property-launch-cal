# Set up your own copy

Each owner runs a separate copy of the app: their own server, database and email address. No data is shared between copies.

## 1. Get the code

Get the code as a fresh repository with the current files only. Do not fork this repository, and do not give access to it. Its git history has files from earlier versions, and some of them have the current owner's personal details.

The current owner does these steps:

1. On GitHub, make a new, empty, private repository. Do not add a README or a license.
2. On a computer with git, make a copy of the current files with no history, and push it to the new repository:

```bash
git clone --depth 1 https://github.com/<current-owner>/property-launch-cal.git new-copy
```

```bash
cd new-copy && rm -rf .git
```

```bash
git init -b main && git add -A && git commit -m "First version"
```

```bash
git remote add origin https://github.com/<current-owner>/<new-repository>.git && git push -u origin main
```

3. Give the new owner the new repository. On GitHub, transfer it to them (**Settings**, **Transfer ownership**), or add them as a collaborator.
4. Delete the `new-copy` folder from the computer.

To make sure that the history is not there, open the new repository on GitHub. It must show one commit only.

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
| `INBOUND_ALLOWED_SENDERS` | Optional | Only accept email from these addresses or `@domains`, separated by commas. All other email to the listing addresses is dropped. Leave it empty to accept all. |
| `ANTHROPIC_API_KEY` | Optional | Reads dates from an uploaded contract. |
| `REMINDER_HOUR`, `BACKUP_HOUR`, `BACKUP_KEEP` | Optional | When daily reminders and backups run, and how many backups to keep. |

3. Deploy.

## 3. Set up email-in (optional)

1. In Resend, add your receiving domain (the `INBOUND_DOMAIN` value) and add the DNS records that Resend shows.
2. In Resend, add a webhook for the `email.received` event. The address is `https://<your site>/api/inbound/resend`.
3. Copy the webhook signing secret into `RESEND_WEBHOOK_SECRET`.
4. To start a transaction by email, forward a listing agreement or a purchase agreement (PDF) to `new@<INBOUND_DOMAIN>`. Claude reads it (this needs `ANTHROPIC_API_KEY`), and the draft waits on the Dashboard until you check it and press Create. Only email from an agent’s own address, or from an address on the **Allowed senders** list on the Dashboard, is read at once. Other senders wait until you press **Read this one** or **Always read from this sender**.

## 4. First start

1. Open your site and sign in with your admin passcode.
2. The app asks for your name and email. They show in the banner at the top of every listing. Listings with no notification email use your email.
3. In **Settings**, you can:
   - Change your name and email (**Your details**).
   - Upload your own banner image (**Header banner**).
   - Upload your own default listing photo (**Default photo**).
   - Edit the starter document lists.

The app starts with one sample listing. Change it or delete it after you add your own listing.
