# Staywise · Hotel rate comparator

Search a city and dates to see the lowest nightly rate from two simulated hotel suppliers. The React page shows the hotel, winning supplier, nightly price, stay total and each supplier’s outcome. A Node.js API runs a Temporal workflow for each search.

## Quick start

Use Node.js 22.12+ or 24 LTS and npm. Run these commands from the project root.

```sh
npm ci
npm run demo
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) when the terminal says Staywise is ready. Search any city or choose a destination. Select **How it works → Test scenario** to try a failure, retry, tie or timeout. To test cancellation, choose **Both are slow**, start a search, then select **Cancel search** within five seconds.

The demo builds the web app and runs Express and a worker in one Node.js process. The Temporal SDK launches a real, isolated, in-memory dev server on a free local port. The SDK downloads and caches the Temporal CLI on first use. If downloads are restricted, install the [Temporal CLI](https://docs.temporal.io/cli) and set `TEMPORAL_CLI_PATH` to the absolute executable path. Stop the demo with Ctrl+C before starting other services on the same port.

## Development with separate processes

Install the Temporal CLI on your PATH and run `npm ci` once. In a first terminal, run `npm run temporal`. When the server is ready, use a second terminal to run `npm run dev`. Open [http://localhost:5173](http://localhost:5173). Inspect workflows in the [Temporal UI](http://localhost:8233).

| Command | Purpose |
| --- | --- |
| `npm run temporal` | Start the local Temporal server and UI |
| `npm run dev` | Run the API, worker and React dev server together against that server |
| `npm run frontend` | Run React with Vite and proxy /api to Express |
| `npm run backend` | Run Express, the search endpoint and the two mock endpoints |
| `npm run worker` | Poll the hotel task queue and execute workflows and HTTP activities |
| `npm run check` | Type-check the frontend, backend, scripts and tests |
| `npm run build` | Type-check, compile the server and build the React bundle |
| `npm start` | Serve the compiled API and React build on port 3000 |
| `npm run start:worker` | Run the compiled worker in a separate terminal |

For a compiled run, start Temporal, run `npm run build`, then launch `npm start` and `npm run start:worker` in separate terminals. Restart the worker after editing workflows or activities.

### Configuration

All settings are optional shell environment variables. Keep namespace and queue settings consistent between the API and worker.

| Variable | Default | Used by |
| --- | --- | --- |
| `PORT` | `3000` | Express, Vite proxy, local supplier URL and demo |
| `TEMPORAL_ADDRESS` | `127.0.0.1:7233` | Separate API and worker |
| `TEMPORAL_NAMESPACE` | `default` | Separate API and worker |
| `TEMPORAL_TASK_QUEUE` | `hotel-rate-search` | API and worker |
| `SUPPLIER_BASE_URL` | `http://127.0.0.1:<PORT>` | Separate worker |
| `TEMPORAL_CLI_PATH` | SDK-managed download | Demo and workflow tests |

## API

### POST /api/search-hotels

Send JSON with a city and two calendar dates in YYYY-MM-DD format. The optional `scenario` query parameter selects a deterministic simulation. Omitting it gives normal quotes.

```sh
curl -X POST 'http://127.0.0.1:3000/api/search-hotels?scenario=a-cheaper' \
  -H 'Content-Type: application/json' \
  -d '{"city":"New Delhi","checkIn":"2030-04-08","checkOut":"2030-04-11"}'
```

The above request returns HTTP 200 with this body.

```json
{
  "best": {
    "hotelId": "new%20delhi-garden",
    "name": "New Delhi Garden Hotel",
    "price": 100,
    "supplier": "A"
  },
  "suppliers": [
    {
      "status": "available",
      "offer": { "hotelId": "new%20delhi-garden", "name": "New Delhi Garden Hotel", "price": 100, "supplier": "A" }
    },
    {
      "status": "available",
      "offer": { "hotelId": "new%20delhi-garden", "name": "New Delhi Garden Hotel", "price": 150, "supplier": "B" }
    }
  ]
}
```

A supplier without a quote has a supplier ID and a status of `empty`, `failed` or `timeout`. If at least one answers successfully but no rooms are available, the response includes `"best": null` and `"message": "No hotels found"`. A failed second supplier remains visible.

| HTTP status | Meaning |
| --- | --- |
| 200 | A winning quote or a completed search with no rooms |
| 400 / 413 | Invalid input, unknown scenario, malformed JSON or oversized request |
| 409 | Workflow cancelled externally while the client is still connected |
| 502 | Neither supplier returned a usable response |
| 503 / 504 | Workflow service unavailable or workflow execution timed out |

Errors have a JSON `error` field. A client that disconnects receives no response.

### GET /supplierA/hotels and GET /supplierB/hotels

Both accept `city`, `checkIn`, `checkOut` and optional `mode` query parameters. A successful response is an array of objects with `hotelId`, `name` and `price`.

```sh
curl 'http://127.0.0.1:3000/supplierA/hotels?city=Paris&checkIn=2030-05-01&checkOut=2030-05-04&mode=low'
curl 'http://127.0.0.1:3000/supplierB/hotels?city=Paris&checkIn=2030-05-01&checkOut=2030-05-04&mode=empty'
```

| Mode | Behavior |
| --- | --- |
| `normal` | Reproducible prices and delays of 400–899 ms based on the search |
| `low` / `high` | Lowest rate of $100 / $150 per night |
| `empty` | HTTP 200 with an empty array |
| `fail` | HTTP 503 on every attempt |
| `slow` | Respond after nine seconds unless cancelled |
| `flaky` | HTTP 503 on attempts one and two, then a $100 quote |

The activity supplies the Temporal attempt number as the `x-supplier-attempt` header. Direct calls to `flaky` default to attempt one. Set the header to 3 to simulate recovery. No process-wide counters are shared between searches.

## Workflow and cancellation

1. **Start.** Express validates the request and starts `searchHotels` with a unique workflow ID and a 15-second execution timeout.
2. **Fetch.** The workflow starts both activities in parallel with independent five-second cancellation scopes. Each budget includes queue time, backoff and retries. HTTP I/O stays in activities. Temporal retries transient failures up to three total attempts with an initial 200 ms interval and a backoff coefficient of two. Malformed payloads and permanent HTTP errors fail without retrying.
3. **Cancel.** Activities heartbeat during network I/O and pass the Temporal cancellation signal to `fetch`. A deadline cancels only the slow activity. The workflow waits for cancellation acknowledgement, so actual response time can slightly exceed five seconds. A two-second heartbeat timeout, six-second start-to-close timeout and eight-second schedule-to-close timeout bound stalled activities.
4. **Compare.** Pick the cheapest hotel in each list, then the cheaper of the two offers. Equal rates prefer A regardless of completion order. Equal rates within a supplier prefer the lexicographically smaller hotel ID.
5. **Disconnect.** The browser aborts its fetch. Express cancels the workflow on premature response closure, including a disconnect while workflow startup is pending. Both activities stop, and the workflow closes as cancelled. The Vite proxy forwards the disconnect.

## Tests

```sh
npm test
```

Run `npm run test:unit` or `npm run test:workflow` separately as needed. The workflow suite starts its own local Temporal server, worker, Express API and both mock routes. It uses real HTTP requests and wall-clock time. No running application or pre-existing Temporal service is needed. First use needs network access for the CLI unless `TEMPORAL_CLI_PATH` is set.

| Search scenario | Expected result verified by the workflow suite |
| --- | --- |
| `a-cheaper` | A wins at $100 |
| `b-cheaper` | B wins at $100 |
| `tie` | A wins an equal-rate tie |
| `a-fails` | A exhausts three attempts and B wins |
| `both-fail` | Workflow fails and API returns 502 |
| `a-empty` | B wins |
| `both-empty` | No hotels found |
| `a-slow` | A’s HTTP request is aborted near five seconds and B wins |
| `a-retries` | A recovers on attempt three and wins |
| `both-slow` with a client disconnect | Both calls are in flight, both sockets close and the workflow is cancelled |

The workflow suite also checks that invalid dates never start a workflow. Unit tests cover comparison rules, date validation, partial results, retry metadata, malformed prices, heartbeat cancellation and the disconnect-during-start race. GitHub Actions runs the build and both suites on pushes and pull requests.

## Assumptions and limitations

- The inventory is fictional. Any city name can be searched. Prices are in USD per room per night, fixed for the stay, excluding taxes and fees. The displayed total multiplies the nightly price by calendar nights.
- The API accepts valid historical dates for repeatable simulations. The UI requires check-in today or later. Check-out must follow check-in.
- This is a local demo with no accounts, live inventory, reservations or payment integrations. Search history stores up to five city/date combinations in the browser and can be cleared. The demo’s Temporal history is ephemeral.
- Scenario controls and supplier routes are exposed for testing. A deployed service would need access controls, rate limits, trusted supplier configuration and secured Temporal connectivity. A reverse proxy must propagate disconnects for browser cancellation to reach Express.
- The included travel illustrations are AI-generated demo artwork. DM Sans and Lora are bundled locally via Fontsource, with icons from Lucide.
