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
`DATABASE_USER`, `DATABASE_PASSWORD`, `DATABASE_AUTH`, `API_HOSTNAME`, `API_PORT`, and `HELIX_SECRET`
(16 characters at least, e.g. `openssl rand -base64 32`): the key of the Xiaomi session saved in the
database. Without it, the session is kept in memory only and lost at each restart. Changing it asks for
a new sign-in.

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

The order of the home page is chosen in the app (« Organiser ») and kept by the
server, the same on every screen: `GET|PUT /rooms/order` `{ rooms, devices }`,
rooms by name (`""` for "Sans pièce"), devices as `kind:id` (`air`, `light`,
`computer`, `screen`, `projector`, `vacuum`). What is not listed comes after, in
the default order (rooms by name, devices by type then name); empty lists bring
the default order back.

### Schedules and scenes

- `GET /schedule` returns each schedule with `nextRun`, its next run in the
  server time zone (ISO 8601), or `null` when it is paused.
- A schedule has an `enabled` field (`true` by default). `PUT /schedule/:id`
  saves the schedule and replaces its live cron job, or stops it when
  `enabled` is `false`: a paused schedule is kept but does not run.
- `POST /scene/:id` runs every action of the scene and answers
  `{ total, done, failed }`, `failed` being the descriptions (or routes) of
  the actions that failed, so that the app can say which ones.

### Robot vacuums (Xiaomi, Roborock)

The robots are driven on the local network with the miIO protocol (UDP 54321), by Helix's own client
(`lib/xiaomi/miio`): it needs the IP address and the token of the robot. The model is asked to the robot
(`miIO.info`) and picks the driver (`lib/xiaomi/vacuum`):

- **MIoT robots**, such as the Xiaomi Robot Vacuum X20 Max (`xiaomi.vacuum.d109gl`): properties and actions
  numbered by service, from the MIoT specification of the model. Another model is added with one entry in
  `MIOT_VACUUMS` (`lib/xiaomi/vacuum/MiotVacuum.ts`), from its specification on miot-spec.org.
- **Roborock robots** (`rockrobo.vacuum.*`, `roborock.vacuum.*`): their own commands (`get_status`, `app_start`…).

Recent robots do not give their token on the network: it is read from the Xiaomi account, from the app
(details of the robot, « Jeton du robot ») or with the API below. It changes when the robot is reset or
paired again.

#### Xiaomi account

Helix signs in to the Xiaomi account (Mi Home / Xiaomi Home) to read the tokens and the maps, and to
drive the robots through the cloud (`lib/xiaomi/cloud`). By QR code, scanned with the Xiaomi Home app, or with the identifier and the
password, then a code sent by e-mail or SMS when Xiaomi asks for one.

- The identifier, the password and the code are only sent to Xiaomi: they are never stored, logged or
  written in the history (the `/api/xiaomi/cloud` requests are not recorded, and the `password`, `code`,
  `token`… fields are left out of the recorded arguments of the other requests).
- The session Xiaomi gives (`userId`, `ssecurity`, `serviceToken`, and the `passToken` that renews it
  without the password) is kept in memory and, encrypted with `HELIX_SECRET` (AES-256-GCM), in the
  `xiaomisessions` collection: it survives the restarts and is shared by the instances of the server
  (each one looks for a newer session at most every 30 seconds). It is never logged.
- When Xiaomi lets the session expire, Helix renews it with the `passToken` (one renewal for all the
  requests running at the time). When Xiaomi refuses it (password changed, signed out of the
  devices), the session is erased and the user signs in again.
- `DELETE /api/xiaomi/cloud/session` (« Se déconnecter » in the app) erases it, in memory and in the
  database.

The session also drives the robots (`lib/xiaomi/vacuum/RobotLink.ts`):

- The robot ignores the commands (wrong token: reset, paired again): the token of the account is taken,
  saved in the robot (the previous configuration can be restored, as after an edit), and the command sent
  again on the local network.
- The robot does not answer on the local network: the commands go through the Xiaomi cloud (MIoT
  properties and actions, other commands as a remote call), and the local network is tried again in the
  background every minute.

Routes: `POST /api/xiaomi/cloud/login` `{ username, password }` (answers `401 { twoFactor, url }` when a
code is needed), `POST /api/xiaomi/cloud/login/code` `{ url, code }`, `POST /api/xiaomi/cloud/login/qr`
then `GET /api/xiaomi/cloud/login/qr/:id`, `GET|DELETE /api/xiaomi/cloud/session`,
`GET /api/xiaomi/cloud/devices?kind=vacuum` (without the tokens), and
`POST /api/cleaning/roborocks/devices/:id/cloud-token` `{ did, updateAddress? }`.

#### Map

`GET /api/cleaning/roborocks/devices/:id/map` (Xiaomi session needed): the robot gives the name of the map
it uploaded to the Xiaomi cloud, Helix downloads and decodes it. Robots made by Dreame, such as the X20 Max:
`scene` (grid of cells: rooms, walls and furniture; path of the last cleaning; robot and base; names and areas
of the rooms), which the app draws in 3D (isometric view) or from above, and a flat PNG image
(`lib/xiaomi/vacuum/map/DreameMap.ts`, format as documented by vacuum-map-parser-dreame). Maps encrypted
with a key Helix does not know answer 501. The encrypted JSON map of the X20 Max: its "walls" are the lines
between the rooms, given to the rooms around them. `?live=true`, for the map shown on the card while the robot
cleans (asked every 10 seconds by the app): the last map is given again until the robot uploads another one,
for 20 seconds at most. Roborock robots: the parsed map, as before.

- `GET /api/cleaning/roborocks/devices/:id/capabilities/state`: `activity`, `label`, `batteryLevel`,
  `fanSpeed`/`fanSpeeds`, `errorCode`/`errorLabel`, `resumable`…
- `POST /api/cleaning/roborocks/devices/:id/capabilities/control` `{ action, data? }`: `start`, `pause`,
  `resume`, `stop`, `dock`, `locate`, `fanSpeed` (with the speed in `data`). Robots that also mop (X20 Max):
  `start` takes the cleaning mode in `data`, one of the `cleaningModes` of the state (vacuum, vacuum and mop,
  mop, vacuum then mop); the robot keeps it (`cleaningMode`) for its next starts. `app_start`, `app_pause`,
  `app_stop` and `app_charge` are still accepted, so the existing schedules and scenes keep working.
- `POST /api/cleaning/roborocks/devices/:id/command` `{ method, params }`: a raw miIO command, to explore a
  robot (`get_properties` with `[{"did":"x","siid":2,"piid":2}]` on a MIoT robot).
- `GET /api/cleaning/roborocks/browse`: the miIO devices answering on the local network.

### Projection screens (Lumene)

The screen is driven through a serial port (2400 bauds, `FF EE EE EE xx`
commands): `POST /api/projection-screen/lumene/:id/up|down|stop`. Its
controller only receives: it tells neither its position nor whether it moves.
Helix estimates it from the last command it sent and the travel time of the
screen (`travelTime`, 30 s by default, set in the screen's form):
`GET /api/projection-screen/lumene/:id/position` answers `{ position (0 rolled
up, 100 down, null unknown), moving, state ("up", "down", "partial",
"moving", "unknown"), until?, travelTime, estimated: true }`, and the commands
answer the same. The last command is kept in the `screenmotions` collection; a
command given with the screen's own remote is not seen.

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
