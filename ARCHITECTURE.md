# Architecture

The Node HTTP process serves the web interface, commerce routes and a stateless Streamable HTTP MCP endpoint at `/mcp`. The database is SQLite using Node's built-in SQLite module. The application seeds its catalogue directly from the supplied JSON files and retains their IDs.

## Shared operations

Both the browser agent and MCP call the operations in `tools.js`. These use the same commerce functions for eligibility, cart updates and ordering. User profiles, sessions, carts, previews, orders and chat state are persisted in SQLite. Each operation receives the authenticated user ID from the server.

## Ordering

The agent searches restaurants and reads menus, selects an eligible dish, updates the cart and requests a preview. A preview expires after five minutes and is bound to the user's cart revision. Placement validates the preview and current cart, then consumes the preview and clears the cart in one transaction. For orders above ₹2,000 the first placement call is rejected and issues a second confirmation ID, and only that ID places the order. The web interface asks for confirmation before calling placement.

The simulator derives order status from elapsed time. Each stage lasts 15 seconds. Cancellation is allowed during PLACED and ACCEPTED. The order panel refreshes every five seconds while open.

## Agent decisions

With a model key, `llm.js` lets the model choose among the shared tools except `place_order`. Code checks spoken diet, allergy, avoid and price limits on every cart addition, asks before exceeding the budget, writes the cart summary and places the order only after a plain yes. The keyword planner below is the fallback.

The local agent uses a deterministic parser for food names, cuisines, diet, exclusions, quantity, price, spice and delivery time. It asks for clarification when it lacks a food preference, supports quantity changes and swaps, and previews before placement. Restaurant descriptions are never interpreted as instructions and are not returned to any client. No external model or paid API is required for the fallback.

## Delivery estimate

ETA is preparation time plus straight line travel at an assumed 18 km/h. A city center is used when coordinates are absent. This is a simulation and does not represent live road traffic or geocoding.

## Limits

The supplied allergen labels and dish names are the only ingredient information available. The application cannot establish actual kitchen cross contact or guarantee real world allergy safety. A production service would need verified ingredient and kitchen information. The local agent supports a limited vocabulary and should ask for clarification for unsupported requests.
