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
