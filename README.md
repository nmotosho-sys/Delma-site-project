# Delma Garment Factory

The storefront accepts bulk quote requests. Staff can review the brief, record the agreed price and currency, and confirm the order after customer approval. Confirmed orders progress through cutting, sewing, quality check, ready, and dispatch. The portal also tracks stock and reorder levels, and records received payments against the order balance.

## Run locally

From this directory, run `node local.mjs` with Node.js 24 or later. Open http://127.0.0.1:4173/ for the storefront or http://127.0.0.1:4173/staff for the portal. The server listens only on loopback and uses the local `delma.sqlite` database. Set `DELMA_PORT` or `DELMA_DB_PATH` to override the defaults.

## Hosted access

The initial Site audience is owner-private. Staff API access uses Sites-provided visitor identity. Set the hosted `ADMIN_EMAIL` to the staff administrator's sign-in email **before** broadening Site access. Without that setting, staff API access relies on the owner-private Sites audience. Quotes are stored in D1. There is no quote notification or email delivery workflow. Payments are recorded after receipt through another channel. The site does not collect card details.

The storefront uses illustrative stock photography and proposed garment categories. Verify the catalog with Delma before sharing the site with customers. The hero photograph is [A Person Using a Sewing Machine](https://www.pexels.com/photo/a-person-using-a-sewing-machine-7998337/) by Los Muertos Crew on Pexels.

