# Finora (MyMoney Manager)

A full-stack personal finance web app to track expenses, income, budgets, savings goals, and money you borrowed or lent. Bills can be attached as photos or PDFs, and handwritten or Tamil bills are read with AI.

**Live demo:** https://finora-cwm.pages.dev
**Demo login:** demouserfortesting04@gmail.com / demouser@2004

> The server runs on a free plan and sleeps after 15 minutes without traffic, so the first load can take up to a minute.

## Features

- **Expenses and income:** add, edit, delete, search, and filter by category and date.
- **Budgets:** an overall monthly budget plus per-category budgets with progress.
- **Savings goals:** targets with deposits and withdrawals, and progress tracking.
- **Borrow and lend:** records with repayments, simple interest, due dates, and reminders.
- **Documents:** upload bills and proofs (PDF, JPG, PNG), with preview and duplicate detection.
- **Bill reading:** Tesseract OCR in the browser, with Google Gemini as the fallback for handwritten or Tamil bills.
- **Reminders and analytics:** due-date alerts and charts of spending.
- **Account types:** Student, Working Individual, and Expense Tracker views. The type only changes what is shown. Data is never deleted or filtered.
- **Backup and restore:** download all data and bill files as one JSON file.
- **Recently deleted:** deleted loan records and payments stay recoverable for 30 days.
- **Change password:** logged-in users can change their password from the Account screen (the current password is required).
- **Installable app (PWA):** can be installed on a phone or desktop and opens like a normal app. There is no cached service worker, so a new version shows up right after a deploy.
- **Rate limiting:** failed logins, sign-ups and password changes are limited per network to slow down password guessing.
- **Forgot password:** a reset link is sent by email (valid for 1 hour, works only once). Only a hash of the reset token is stored.

## Screenshots

| Dashboard | Expenses |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png) | ![Expenses](docs/screenshots/expenses.png) |
| **Analytics** | **Account (change password)** |
| ![Analytics](docs/screenshots/analytics.png) | ![Account](docs/screenshots/account.png) |

## How it works

- **Offline-first sync:** the app keeps working from the browser when the server is down. Changes made offline are saved to the server when it comes back. Safeguards stop a bug from deleting many records at once.
- **One-click migration:** older browser-only data can be moved to the server account. A safety backup is downloaded first and nothing is deleted locally.
- **Secure by default:** passwords are hashed, API routes need a login token, and each user can only read and write their own data. The AI route is protected so strangers cannot use the API quota.

## Tech stack

| Area | Tools |
|---|---|
| Frontend | React, Vite, Recharts, Tesseract.js, IndexedDB |
| Backend | Node.js, Express 5, Mongoose, JWT, bcryptjs, multer |
| Database | MongoDB Atlas |
| File storage | Backblaze B2 (S3-compatible API) |
| AI | Google Gemini API |
| Hosting | Cloudflare Pages (client), Render (server) |

## Project structure

```
client/   React app (components, utils for API, sync, backup, files)
server/   Express API (routes, models, middleware, B2 and AI helpers)
```

## Run it locally

You need Node.js, a MongoDB Atlas database, a Backblaze B2 bucket, and a Gemini API key.

1. Clone the repo.
2. In `server/`, copy `.env.example` to `.env` and fill in your own values. Never commit `.env`.
3. Start the server:
   ```
   cd server
   npm install
   npm run dev
   ```
4. Start the client in another terminal:
   ```
   cd client
   npm install
   npm run dev
   ```
5. Open http://localhost:5173

## Deployment

- Client: Cloudflare Pages (root directory `client`, build command `npm run build`, output `dist`, variable `VITE_API_URL` set to the server URL).
- Server: Render web service (root directory `server`, start command `npm start`). Secrets are set as environment variables, and `CLIENT_ORIGIN` is set to the client URL.

## Author

Manushree Gopi