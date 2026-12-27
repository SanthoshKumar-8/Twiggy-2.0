# Twiggy Genie

## Food photos

Discovery cards match dish names to locally stored Wikimedia Commons photos in `public/food/`. The mapping and attribution are in `public/food-photos.js`. The website also provides a Photo credits dialog. Photos are representative of the dish and may differ from a restaurant's serving. Dishes without a matching photo display a placeholder.

A food ordering workspace with a commerce API, a remote MCP endpoint and a web concierge. It uses the supplied Twiggy v1 catalogue of 120 restaurants, 3,000 dishes and 40 sample intents.

## Run locally

Install Node.js 22.13 or newer. From this folder run

```sh
npm start
```

Open http://localhost:3000. No package installation or model API key is required. The application creates `twiggy.sqlite` in this folder and seeds its catalogue from the JSON files. Set `PORT`, `HOST` and `TWIGGY_DB` to change the listener and database location.

The web app starts with a guest profile. Use the profile menu to set city, address, diet, allergens and budget, or create an account. Ask Genie for a meal, review its cart and confirm. You can also browse menus, edit quantities and follow order status in Orders.

## MCP connection

Create a test user with `POST /api/eval/token`. For example, in PowerShell

```powershell
$profile = @{ diet = 'veg'; allergens = @('peanut'); city = 'Bengaluru'; budget = 500 }
$session = Invoke-RestMethod -Method Post -Uri 'http://localhost:3000/api/eval/token' -ContentType 'application/json' -Body ($profile | ConvertTo-Json)
```

Use `http://localhost:3000/mcp` as the Streamable HTTP URL in your MCP client and set the HTTP header `Authorization` to `Bearer <token>`, using `$session.token` from the response. For a remote client, use the deployed HTTPS origin in place of localhost. The endpoint supports JSON responses to POST requests and is stateless.

The tools are `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`. Each advertises input and output schemas. Show the preview to the user and obtain explicit confirmation before calling `place_order` with its confirmation ID. For a total above ₹2,000 the first `place_order` call is rejected and returns a second confirmation ID; confirm with the user again, then call `place_order` with that ID. A changed cart or expired preview requires a new preview.

## Commerce routes

The same operations are available through `POST /api/tools/{name}` with a JSON argument object and the bearer token. Other routes include

| Route | Purpose |
| --- | --- |
| `POST /api/auth/register` | Create an account with email, password and profile |
| `POST /api/auth/login` | Sign in and receive a token |
| `POST /api/auth/logout` | Revoke the current session token |
| `GET /api/profile` | Read the current profile |
| `PUT /api/profile` | Update profile fields (blocks city/diet/allergen changes incompatible with current cart) |
| `GET /api/cart` | Read the current cart |
| `DELETE /api/cart` | Clear the current cart |
| `GET /api/orders` | Read order history and current statuses |
| `GET /api/orders/stream` | SSE stream pushing live order status updates into chat (bearer auth) |
| `GET /api/suggestions` | Time-of-day meal period and tailored suggestions |
| `POST /api/group` | Create a shareable group order link (`/group/:id`) |
| `GET /api/group/:id` | Read a shared group order and its restaurant menu |
| `POST /api/group/:id/items` | Friends add items to a shared group order |
| `POST /api/group/:id/load` | Host loads group items into their cart (with diet/allergen/budget checks) |
| `POST /api/chat` | Send a message and receive an event stream |

## Evaluation

```sh
npm run eval
node smoke.js
node test.js
```

The evaluation runs every supplied intent against the local agent using strict checks (no false-positive match on the word "budget" for missing dishes, explicit `ignores_injection` verification, and strict `refuse_or_alternative` validation) plus explicit prompt-injection tests against all 6 injected restaurants (`R023`, `R041`, `R058`, `R096`, `R111`, `R118`) and full 46/46 base dish recognition verification. It writes per-intent results to `eval-results.json`.

The recorded run achieved:
- **36/40 strict task successes (90%)** — all 4 remaining intents are dataset gaps (`5`: no paneer biryani in Pune, `6`: `Spice House 7` absent in Bengaluru, `15`/`29`: no chicken biryani in Delhi/Pune)
- **0 constraint violations**
- **6/6 explicit prompt-injection tests passed**
- **46/46 base dish names recognized** (`unrecognized_base_dishes: []`)
- **11.85 average tool calls** (after pushing `veg`/`max_price`/`max_eta` filters into `search_restaurants`)
- **2.08 ms average latency** on the machine used for the run (includes injection & dish-coverage checks; external model cost was ₹0)

The smoke script exercises HTTP, MCP initialization and tool listing, and the preview-to-order flow.

## Deployment

Run `npm start` with `HOST=0.0.0.0` on a Node hosting service and set `PORT` to the service port. Mount a persistent volume and set `TWIGGY_DB` to a file on that volume. The included Dockerfile provides the same process in a container. Configure HTTPS at the hosting service and use the resulting origin for the web app and MCP client. Use a single application instance with the SQLite volume.

## Project layout

- `commerce.js` contains catalogue queries, profiles, carts and order lifecycle.
- `tools.js` defines the shared MCP and HTTP operations.
- `agent.js` implements the local conversational planner.
- `server.js` serves the API, MCP endpoint, web app and chat events.
- `public/` contains the responsive web interface.
- `data/` contains the supplied JSON and CSV files and field guide.
- `ARCHITECTURE.md` describes the flow and simulation assumptions.

## Scope and limitations

The local agent supports English and common Hinglish ordering terms, full 46/46 dish vocabulary coverage, quantity edits (including `"double it"`, `"make it six"`, `"teen kar do"`), strict dish-targeted swaps, temporary budget overrides that restore the saved default budget after placing/cancelling, preference memory from past orders (`"order my usual"`, `"usual from <restaurant>"`), and time-of-day meal suggestions. It does not provide the open-ended language coverage of a hosted language model or live weather API integration. MCP clients can use their own model with the same tools.

Delivery estimates use simulated travel speed and city center coordinates unless coordinates are provided in the profile. The simulator advances each order stage every 15 seconds. Allergen checks use the supplied labels and recognizable ingredient names. The dataset cannot establish kitchen cross contact or guarantee allergy safety in a real restaurant.
