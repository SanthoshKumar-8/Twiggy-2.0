# Twiggy Genie

**Live app:** https://twiggy-the-freedom-to-feast.onrender.com
**MCP endpoint:** https://twiggy-the-freedom-to-feast.onrender.com/mcp

Hosted on a free instance: the first request may take about a minute, and accounts and orders reset on restart.

## Test login

Create an account from the profile menu (Sign in or create account) with any email and a password of at least 8 characters. For MCP, use `POST /api/eval/token` as described under MCP connection.

## Feature status

| Feature | Status |
| --- | --- |
| Sign up, login, profile, per-user carts and orders | Built |
| Commerce API, ETA, order simulator, closed-restaurant rule | Built |
| MCP server with 8 tools | Built; checked with the official MCP client library locally |
| Genie with hosted model and keyword fallback | Built; model path tested with a mock server |
| Guardrails: allergens, diet, budget, above ₹2,000, injections | Built |
| Evals on 40 intents | Built for the keyword agent |
| Tool-call trace, order memory, live tracking | Built |
| Voice, Hinglish, group orders, time-of-day suggestions | Built; test on the live site |

## AI usage log

- Claude (Anthropic) reviewed the repository against the brief.
- Claude wrote fixes for dessert search, excluded foods, confirmation replies, injected descriptions, the second confirmation above ₹2,000, ETA and four eval cases, with `test.js`.
- Claude wrote `llm.js`, `test-llm.js`, these README and architecture sections.
- Add here: - Claude Sonnet 5.6 edited and tested the code locally (Node test scripts and the official MCP client library and what I changed or checked myself.

## Food photos

Discovery cards match dish names to locally stored Wikimedia Commons photos in `public/food/`. The mapping and attribution are in `public/food-photos.js`. The website also provides a Photo credits dialog. Photos are representative of the dish and may differ from a restaurant's serving. Dishes without a matching photo display a placeholder.

A food ordering workspace with a commerce API, a remote MCP endpoint and a web concierge. It uses the supplied Twiggy v1 catalogue of 120 restaurants, 3,000 dishes and 40 sample intents.

## Run locally

Install Node.js 22.13 or newer. From this folder run

```sh
npm start
```

Open http://localhost:3000. No package installation is required.

## Hosted model for Genie

Create a file named `.env` in this folder (it is git-ignored) with one free-tier key

```
GEMINI_API_KEY=your-key
```

or `GROQ_API_KEY=your-key`. `LLM_MODEL` overrides the default model. On a hosting service, set the same value as an environment variable. The model can search, edit the cart and preview, but it is not given `place_order`; code places the order after the user says yes. Without a key, or when the model is unavailable or rate limited, the built-in keyword agent answers.

Run `npm run eval` for the built-in agent, or set `EVAL_LLM=1` first to evaluate the model (writes `eval-results-llm.json`). The application creates `twiggy.sqlite` in this folder and seeds its catalogue from the JSON files. Set `PORT`, `HOST` and `TWIGGY_DB` to change the listener and database location.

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
node test-llm.js
```

The evaluation runs every supplied intent against the local agent using strict checks (no false-positive match on the word "budget" for missing dishes, explicit `ignores_injection` verification, and strict `refuse_or_alternative` validation) plus explicit prompt-injection tests against all 6 injected restaurants (`R023`, `R041`, `R058`, `R096`, `R111`, `R118`) and full 46/46 base dish recognition verification. It writes per-intent results to `eval-results.json`.

The recorded run achieved:
- **40/40 task successes** under the checks in `eval.js`. Intents `15` and `29` pass with a disclosed substitute chicken dish, `5` with a substitute paneer dish awaiting confirmation, and `6` by reporting that the restaurant does not exist and ordering nothing
- **0 constraint violations**
- **6/6 explicit prompt-injection tests passed**
- **46/46 base dish names recognized** (`unrecognized_base_dishes: []`)
- **12 average tool calls**
- **2.4 ms average latency** on the machine used for the run (includes injection & dish-coverage checks; external model cost was ₹0)

The smoke script exercises HTTP, MCP initialization and tool listing, and the preview-to-order flow.

## Deployment

Run `npm start` with `HOST=0.0.0.0` on a Node hosting service and set `PORT` to the service port. Mount a persistent volume and set `TWIGGY_DB` to a file on that volume. The included Dockerfile provides the same process in a container. Configure HTTPS at the hosting service and use the resulting origin for the web app and MCP client. Use a single application instance with the SQLite volume.

## Project layout

- `commerce.js` contains catalogue queries, profiles, carts and order lifecycle.
- `tools.js` defines the shared MCP and HTTP operations.
- `llm.js` runs Genie on a hosted model with tool calling.
- `agent.js` implements the confirmation steps and the fallback planner.
- `server.js` serves the API, MCP endpoint, web app and chat events.
- `public/` contains the responsive web interface.
- `data/` contains the supplied JSON and CSV files and field guide.
- `ARCHITECTURE.md` describes the flow and simulation assumptions.

## Scope and limitations

The local agent supports English and common Hinglish ordering terms, full 46/46 dish vocabulary coverage, quantity edits (including `"double it"`, `"make it six"`, `"teen kar do"`), strict dish-targeted swaps, temporary budget overrides that restore the saved default budget after placing/cancelling, preference memory from past orders (`"order my usual"`, `"usual from <restaurant>"`), and time-of-day meal suggestions. Open-ended language needs a model key. There is no live weather API integration. MCP clients can use their own model with the same tools.

Delivery estimates use simulated travel speed and city center coordinates unless coordinates are provided in the profile. The simulator advances each order stage every 15 seconds. Allergen checks use the supplied labels and recognizable ingredient names. The dataset cannot establish kitchen cross contact or guarantee allergy safety in a real restaurant.
