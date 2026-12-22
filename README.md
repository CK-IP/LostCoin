# LostCoin

A personal tracker so no benefit goes unused: credit card credits, class packs, gift cards, lounge passes, subscriptions, household inventory and maintenance due dates. Log each spend, see what's left, and get reminders before things reset or expire.

## Tools

| Tool | Folder | Description |
|---|---|---|
| LostCoin app | [`lostcoin/`](lostcoin/) | Phone-first tracker with optional Google Calendar reminders |

## Getting Started

See [`lostcoin/README.md`](lostcoin/README.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Google Calendar reminders

Google setup is optional. Without a connection, LostCoin makes no Google requests and keeps working offline.

1. Open the Google Cloud console and create a project.
2. Enable the **Google Calendar API** for that project.
3. Configure the **OAuth consent screen** as **External**, keep it in **Testing** mode, and add your own Google account as a **test user**. Google will show an **unverified app** warning during sign-in; you can continue past it for your own app.
4. Go to **Credentials → Create OAuth client ID → Web application**. Set **Authorized JavaScript origin** to your site's origin (for example, `https://ck-ip.github.io`). Set **Authorized redirect URI** to the exact **Web address for Google setup** shown in LostCoin Settings, including its trailing slash.
5. Copy the Client ID into **LostCoin Settings → Google app ID**, choose **Save settings**, then **Connect Google**. Sign in with the account you added as a test user.

The app ID stays on this device and is never included in the code. Only the separate LostCoin calendar is touched. Each device creates its own LostCoin calendar; items and entries stay on that device. Access lasts about an hour and is renewed when the app opens; if Google needs interaction, use **Reconnect Google**. This static app uses Google's supported legacy redirect token flow without an outside sign-in script.

Alerts default to 9:00 AM, changeable in Settings. Choose 1, 3, 7, 14 or 28 days before a due date on each item; new items have none. Google alerts come before the start of an all-day event, so there is no “on the day” option. LostCoin plans up to 12 events per item over the next 12 months, and syncs changes when the connection returns.

**Disconnect Google** deletes this device's LostCoin calendar and stops updates. Your items stay here. If deletion fails, remove the LostCoin calendar in Google Calendar Settings → the LostCoin calendar → Remove calendar.
