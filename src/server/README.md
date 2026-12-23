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

### Rooms

Every device (air conditioners, Hue lights, network endpoints, projection
screens, video projectors, robot vacuums) has an optional `room` field, empty
by default. The app groups the devices by room on its home page; the devices
without a room are shown under "Sans pièce". `GET /rooms` lists the rooms in
use, sorted by name (the app suggests them in the edition form, where the
`room` path has the `room` format).

### Schedules and scenes

- `GET /schedule` returns each schedule with `nextRun`, its next run in the
  server time zone (ISO 8601), or `null` when it is paused.
- A schedule has an `enabled` field (`true` by default). `PUT /schedule/:id`
  saves the schedule and replaces its live cron job, or stops it when
  `enabled` is `false`: a paused schedule is kept but does not run.
- `POST /scene/:id` runs every action of the scene and answers
  `{ total, done, failed }`, `failed` being the descriptions (or routes) of
  the actions that failed, so that the app can say which ones.

### Daikin air conditioners

The units are reached through the local HTTP API of their Wi-Fi adapter (BRP069…), with
[daikin-controller](https://www.npmjs.com/package/daikin-controller) 2.x. One connection is kept per
address, without polling; the consumption readings are read at most every 10 minutes.

- `POST /api/air/daikin/:id/set-values`: power, mode, target temperature and humidity, fan; or a special
  mode with `specialMode` (`ECONO`, `STREAMER`, `POWERFUL`) and `specialModeActive` (`true` by default).
- `POST /api/air/daikin/:id/powerful` `{ enabled?: boolean, minutes?: number }`: "Puissant", a fast heating
  or cooling for 5 to 60 minutes (20 by default), turning the unit on if it is off. Helix uses the unit's
  POWERFUL special mode (which Daikin units also end by themselves after about 20 minutes) and turns it off
  when the duration is over. A unit that refuses it gets a boost instead: the fan at its highest speed and
  the target temperature 3 °C further (at most 30 °C when heating, at least 18 °C when cooling); its previous
  settings are put back at the end, unless they were changed meanwhile. The runs in progress are kept in the
  database (`daikinpowerfulruns`), so they still end after a restart of the server. `GET …/information`
  gives the state in `powerful: { active, method, startedAt, until }`.
- `POST /api/air/daikin/:id/leds` `{ enabled }`: the LED of the **Wi-Fi adapter**. The local API cannot reach
  the lamps of the indoor unit itself (the operation lamp is dimmed with the remote control, on the models
  that allow it).
