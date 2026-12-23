<img src="../../assets/img/logo-766x766.png" alt="Helix logo" width="256px" height="256px"/>

## Help

### Running a development MongoDB instance

```bash
docker run --name mongo -v "data-helix:/data/db" -e MONGO_INITDB_ROOT_USERNAME=user -e MONGO_INITDB_ROOT_
PASSWORD=password -d -p 27017 mongo
```

### Running the server

```bash
npm ci
npm start
```

Requires Node.js 22+ and MongoDB 4.2+ (Mongoose 9). Configuration is read from the
environment (or a `.env` file): `DATABASE_URI`, `DATABASE_PORT`, `DATABASE_DBNAME`,
`DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_AUTH`, `API_HOSTNAME`, `API_PORT`.

### API documentation

The OpenAPI 3 document is generated at runtime from the routes registered on the
Express application, so every route is listed automatically:

- `/api-docs`: Swagger UI;
- `/docs`: ReDoc;
- `/api-docs.json`: the OpenAPI document.

To describe a route (summary, request body, query parameters…), wrap its handler
with `describe()` from `lib/api/openapi.ts`; use `describeRouter()` to choose the
section a router's routes are listed under. CRUD routes created with
`CRUDRouting.createRouter()` get their schemas from the Mongoose model.

### Events (history of the actions)

Each request that changes something (any method but `GET`) is recorded as an
event, shown in the app's "Historique" page. Events are kept 1 month: older ones
are deleted at startup, then every hour (`lib/api/EventRetention.ts`).
`DELETE /api/event` deletes all of them; requests to `/api/event` are not
recorded.

### Resource edition and history

Each resource router created with `CRUDRouting.createRouter()` (and the Hue
lights router) also serves:

- `GET /<resource>/schema`: the JSON schema of the resource, built from its
  Mongoose model. The app generates its edition forms from it: fields, types,
  required fields, and the `title`, `description`, `format` (`ipv4`, `ipv6`,
  `mac`…), `example`, `min`/`max` and `readOnly` options of the model's paths;
- `GET /<resource>/:id/history`: the last 3 configurations replaced by an
  update or a restoration, most recent first (`ConfigurationVersion` model);
- `POST /<resource>/:id/history/:versionId/restore`: restores one of them; the
  configuration it replaces is added to the history.

`PUT /<resource>/:id` returns the updated resource and `400` when it does not
pass the model's validation; a `null` value removes an optional field. Paths
marked `readOnly` cannot be changed through these routes.
