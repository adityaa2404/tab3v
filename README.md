# StudyDeck

StudyDeck is a lightweight study console for older Android tablets. It includes a flip clock, Pomodoro and Free Timer, study history, a heatmap, tasks, and a weather dashboard. The tablet interface uses ES5 JavaScript with a Next.js backend.

## Run locally

Use Node.js 22, 24, or 26.

```sh
npm ci
npm run build
npm start
```

Open `http://127.0.0.1:3000` on the laptop. To use a tablet on the same private Wi-Fi, run `npm run start:lan -- <laptop-private-ip>` in place of `npm start`.

Study records are stored on the tablet. For optional sign-in and device pairing, configure Supabase using `.env.example` and the SQL migrations in `supabase/migrations/`.

## Add StudyDeck to Android home screen

Open the hosted tablet page in Chrome, choose **Add to Home screen**, and launch StudyDeck from the new icon. StudyDeck requests a standalone window without the Chrome address bar. A fresh launch needs a connection to the hosted app. Support on the physical KitKat tablet depends on its Chrome and launcher.

## Google Calendar and Drive

1. In Google Cloud, enable the Calendar and Drive APIs. Configure Google Auth Platform for an external app in **Testing** and add your test Google account under **Test users**.
2. Create a **Web application** OAuth client. Register the exact redirect URI shown in StudyDeck Admin. For example, use `https://<your-domain>/integrations/google/callback` for Vercel or `http://127.0.0.1:3000/integrations/google/callback` for local testing.
3. Apply the Supabase migrations to your project and deploy `google-connect` with `supabase functions deploy google-connect`. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and `GOOGLE_TOKEN_ENCRYPTION_KEY` in Supabase Edge Function Secrets. Use a stable 64-character random hex key for token encryption. Set a separate random `EDGE_S2S_CREDENTIAL` of at least 32 characters there and in the Next.js server environment. Keep these values in the secret stores or an ignored local environment file.
4. Sign in to `/admin` on a laptop, choose **Connect Calendar** and **Connect Drive**, and approve each with the test account. On the paired tablet, open Calendar and Drive, then tap **Refresh**.

Calendar reads your primary calendar. Drive shows files created by or granted to StudyDeck. Create a text file in Admin to try it. On private HTTP, Calendar shows busy times and Drive file names require HTTPS. Google may require consent again after seven days while the OAuth app is in Testing. [Google OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server)

For **Tasks → Google Tasks**, enable the Google Tasks API in the same Cloud project and choose **Connect Tasks** in laptop Admin. Use the Google account that owns the tasks you see in Calendar. Google Tasks are read-only on the paired tablet over HTTPS.
