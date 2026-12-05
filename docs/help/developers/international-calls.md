---
title: Calls to other countries
description: Choose which countries transfers on your server may call, set minute limits, and keep carrier costs and toll fraud in check.
topic: dev-run
order: 6
app: admin/features
updated: 2026-12-05
---

Linedesk calls out for warm transfers and for the forwarding check. A workspace may call the countries of its own Linedesk numbers: a workspace with US numbers calls US landlines and mobiles, nothing else. You can allow more countries for calls through your server's carrier account, for example for a business with a US number whose owner has a Canadian mobile.

## Allow more countries

1. Open [Server admin › Features](app:admin/features).
2. Under **Phone**, open **International transfers**.
3. Click **Add country** and pick the country by name. You can search the list.

Countries often used for toll fraud (Cuba, Somalia, Latvia and others) ask for a second confirmation. The same card shows the limits and the transfers and forwarding checks of the last 24 hours.

## Set it in .env instead

```sh
OUTBOUND_COUNTRIES=CA,MX                  # ISO country codes; while set, the list in Server admin is read-only
OUTBOUND_MINUTES_PER_WORKSPACE_DAY=120    # minutes of transferred calls per workspace in 24 hours
OUTBOUND_MINUTES_INSTALL_DAY=2000         # all workspaces together, through this server's carrier account
TRANSFER_MAX_MINUTES=30                   # the longest one transferred call may last
```

`0` in any limit turns transfers off. The API reads them when it starts: after a change, recreate it with `docker compose up -d api`.

- The per-workspace minutes count every transferred call of the workspace, also those through its own carrier account.
- The server-wide minutes count only calls through your server's account. When the limit is reached, the API log shows an `ALERT` line.

## Workspaces with their own carrier account

A business that connected its own carrier account calls its own numbers' countries from those numbers, on its own bill. Your list never widens its account.

The forwarding check calls from your server's check line. It may reach the countries of your server's numbers plus your list.

## Telnyx: cost ceilings

Linedesk keeps its Telnyx voice profiles (`linedesk-*`) limited to the allowed countries, and puts two Telnyx cost ceilings on each:

- a max destination rate: destinations that cost more per minute are refused;
- a daily spend limit: once reached, the profile takes no new calls until the next day.

```sh
TELNYX_MAX_DESTINATION_RATE=0.10   # USD per minute (default)
TELNYX_DAILY_SPEND_LIMIT=50        # USD per voice profile and day (default)
```

Both are set when a profile is created, on each change of countries, and each time the API starts. If Telnyx does not confirm them, the API tries again in the background and the card shows **Spend limits not confirmed** with the voice profiles. Values above $1 a minute or $500 a day are applied with a warning in the log.

If you allow a country whose mobile numbers cost more than the max rate, transfers there fail with a carrier refusal. Raise the rate (Telnyx's outbound rate deck shows the prices).

## Twilio: geo permissions

Which countries a Twilio account may call is the account's own setting. Linedesk never changes it. The card shows the allowed countries that Twilio still blocks. Turn each on in **Twilio Console › Voice › Settings › Geo permissions**. A workspace with its own Twilio account does the same in its account.

## Good to know

- Premium-rate, shared-cost, toll-free, personal, emergency and service numbers are never called, in any country.
- Calls abroad cost more and are a common target of phone fraud. Allow only the countries you need.
- More detail: [hosting.md, Calls to other countries](https://github.com/linedesk/linedesk/blob/main/docs/hosting.md#calls-to-other-countries).

## Related

- [Transfers](../transfers.md)
- [Phone carrier](phone-carrier.md)
- [Settings reference](settings-reference.md)
