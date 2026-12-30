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
database, of the Web Push keys and of the devices' secrets (see below). Without it, the session is kept
in memory only and lost at each restart, the phones get no notification when the app is closed, and the
devices' secrets are stored in clear. Changing it asks for a new sign-in, the phones must turn the
notifications on again, and the devices' secrets must be typed again.

Optional: `LOG_LEVEL` (`DEBUG`, `INFO`, `WARN`, `ERROR`; `INFO` by default), and `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` to give the Web Push keys yourself.

### Devices' secrets

The fields of the models marked `secret: true` (the Epson `password`, the Hue
bridge `user` and `clientKey`, the robot `token`, the endpoint `shutdownToken`) are encrypted with
`HELIX_SECRET` (AES-256-GCM, `lib/api/secretFields.ts`) before they are saved,
in the devices and in their configuration history. At startup, the values still
in clear are encrypted. The API never gives them: it answers `••••••••` (in the
resources and their history), and a `PUT` with that mask keeps the value saved.
They are not recorded in the events either.

### Journal and errors

Everything goes through `lib/logger.ts`: one line per entry
(`2026-12-28T19:52:16Z [INFO] [SCOPE] message`), the stack of an error on the next lines, `WARN` and
`ERROR` on stderr. Each request answered is one `HTTP` line; the reads that went well are `DEBUG` only.

An error answered to the app is `{ message, ref, fields? }`: `message` says in French what could not be
done and why (the device does not answer, the serial port is unreachable, the database is down, a field is
invalid: `fields` gives the message of each). The technical detail only goes to the journal, under the
same `ref`. Use `sendError(res, scope, error, "Impossible de …")` from `lib/api/errors.ts` in a route,
and `notFound`, `badRequest` or `reply` for the expected answers.

### Live states (Server-Sent Events)

`GET /api/live?topics=<route>,<route>…` streams the states of the devices: a topic is the GET route that
gives a state (`/air/daikin/<id>/information`, `/light/hue/bridge/<b>/light/<id>/state`,
`/network/endpoints/<id>/alive`, `/video-projector/<brand>/<id>/information`,
`/projection-screen/lumene/<id>/position`, `/cleaning/roborocks/devices/<id>/capabilities/state` and
`…/map?live=true`). While a screen follows a topic, the server reads it itself (through its own API,
every 5 or 10 seconds, less and less often when the device does not answer) and sends
`event: state` `{ topic, ok, status, data | message, at }` only when it changed. After an action on a
device (any request but a GET, answered without error), its topics are read again at once, so every
screen sees the change. The stream also carries `event: notification`.

The app opens one stream for all its cards and closes it while the page is hidden; when the stream can't
be opened (an older server, a proxy that buffers it), the cards read their state themselves.

### Notifications

The end of a cleaning (the robot back on its base, with no resume planned) and each new error of a robot
vacuum are notified. Every reading of a robot's state is looked at, and the server reads the robots that
nobody reads (every 20 s while they clean or come back, every minute otherwise). The last state seen is
kept in `vacuumwatch`, and each notification is claimed there first: it is sent once, after a restart or
with several instances of the server.

- `GET /api/notifications`: the latest ones (kept 30 days in `notifications`).
- Sent to the screens connected (live stream) and to the subscribed browsers (Web Push): the server makes
  its VAPID keys once (`serverkeys`, the private key encrypted with `HELIX_SECRET`).
  `GET /api/notifications/push` gives the public key; `POST|GET /api/notifications/push/subscriptions`,
  `DELETE …/:id` and `POST …/:id/test` manage the browsers. These requests are not written to the history.
- A phone needs the app opened in HTTPS with a certificate it trusts (the self-signed certificate of
  `distribution/` must be installed on it), and, on iPhone, Helix added to the home screen.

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

`GET /api/event/latest` can be filtered: `room` (the events about the devices
of that room), `device` (identifier), `category` (kind of action, from
`GET /api/event/categories`: `routines`, `schedules`, `configuration`, `power`,
`settings`, `screen`, `cleaning`; each event is of one kind only,
`lib/api/eventFilters.ts`).

### Adding a device

The app's « Ajouter » button opens a wizard: type, model, search, form (from
`GET /<resource>/schema`), then a first reading to check that the device
answers. `GET /api/discovery/:kind` searches what can be added and gives the
values of the form, telling which ones are already in Helix:

- `air`: the Daikin units of the local network (UDP broadcast, about 5 s);
- `vacuum`: the robots of the Xiaomi account (when signed in; the token is then
  taken by `POST /cleaning/roborocks/devices/:id/cloud-token`, never sent to the
  app), and the miIO devices of the local network;
- `serial`: the serial ports of the server (`udevadm`, or `/dev/ttyUSB*`,
  `/dev/ttyACM*` and `/dev/serial/by-id` without it).

The Hue bridges are paired by `GET /light/hue/bridge/discover` (press the
button of the bridge first): local network (mDNS), then the Philips service,
or `?ip=` for a bridge that is not found.

### Resource edition and history

Each resource router created with `CRUDRouting.createRouter()` (and the Hue
lights router) also serves:

- `GET /<resource>/schema`: the JSON schema of the resource, built from its
  Mongoose model. The app generates its edition forms from it: fields, types,
  required fields, and the `title`, `description`, `format` (`ipv4`, `ipv6`,
  `mac`…), `example`, `min`/`max` and `readOnly` options of the model's paths,
  and two for the forms: `x-enumLabels` (the label of each value of an `enum`)
  and `x-visibleWhen` (`{ field: value | [values] }`: the field is shown, and
  checked, only when the other fields have these values; on the server, make
  its `required` a function of the same condition);
- `GET /<resource>/:id/history`: the last 3 configurations replaced by an
  update or a restoration, most recent first (`ConfigurationVersion` model);
- `POST /<resource>/:id/history/:versionId/restore`: restores one of them; the
  configuration it replaces is added to the history.

`PUT /<resource>/:id` returns the updated resource and `400` when it does not
pass the model's validation; a `null` value removes an optional field. Paths
marked `readOnly` cannot be changed through these routes.

### Deleting a device (trash)

The devices (Daikin, endpoints, Lumene, video projectors, robots, Hue bridges
and lights) use the `softDelete` plugin (`lib/api/softDelete.ts`):
`DELETE /<resource>/:id` puts the device in the trash (`deletedAt`) instead of
deleting it, with its configuration and its history. Every query on these models
leaves the trash out, so the actions, the polling, the notifications and the
discovery ignore it; the routines and the schedules skip the actions on a device
in the trash (or on a light of a bridge in the trash) instead of failing, and
they apply again once it is restored. To reach the trash in code, name
`deletedAt` in the filter (`IN_TRASH`, or `withDeleted(filter)` for all).

- `GET /<resource>/trash`: the devices in the trash, most recently deleted first;
- `POST /<resource>/trash/:id/restore`: takes one out of the trash, as it was;
- `DELETE /<resource>/trash/:id`: deletes it for good, with its configuration
  history (a bridge, with its lights). Only a device in the trash can be.

The discovery (`/api/discovery/:kind`) tells with `trashed` that a device found
is in the trash, so the app offers to restore it; pairing a Hue bridge of the
trash again takes it out, and a light put in the trash is not created again.
Nothing leaves the trash by itself.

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
- `POST /scene/:id` runs the actions of the scene and answers
  `{ total, done, failed }`, `failed` being the descriptions (or routes) of
  the actions that failed, so that the app can say which ones. The devices
  are driven at the same time; the actions of one device run one after the
  other, by `order` (turn the projector on, then choose its input: the
  `source` action with `waitUntilOn` waits for the end of the warm-up).
- The app creates routines from templates filled with the devices (« Cinéma »,
  « Je pars », « Je rentre », « Bonne nuit ») or from nothing, and launches
  them in one tap from its home page.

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

### Video projectors

One class per brand, one subclass per model (`lib/video-projector/`): `VideoProjector` says what Helix can
ask of any projector; the brand gives how to reach it, the model its commands and inputs.

```
VideoProjector
├── ViewSonicProjector  serial port (RS-232)  └── ViewSonicPX800HD
└── EpsonProjector      serial port (RS-232)  └── EpsonEHQS100W (and EH-QS100B)
                        or network (ESC/VP.net)
```

Each brand keeps its collection and its address, `/api/video-projector/<brand>` (`viewsonic`, `epson`), with
a `projectorModel` field (the projectors saved before it existed are PX800HD). Every brand has the same
routes; a model that lacks a command answers 400:

- `POST …/:id/power-on`, `POST …/:id/power-off`; `GET …/:id/state`: `ON`, `OFF` or `UNKNOWN` (text, as before).
- `GET …/:id/information`: `power` (`on`, `off`, `warming`, `cooling`, `error`, `unknown`), `capabilities`
  (`sources`, `mute`, `detailedPower`) and, by model, `source`, `sources`, `muted`, `lightSourceHours`,
  `fault`, `serialNumber`.
- `POST …/:id/source` `{ source }` (an input code from `sources`), `POST …/:id/mute` `{ enabled }`.
- `GET /api/video-projector/models`: the models known, and what each allows.

A new model: a subclass of its brand's class (`lib/video-projector/<brand>/`), listed in
`lib/video-projector/models.ts` and in the `projectorModel` list of the brand's schema. A new brand: its
class, its Mongoose model (with `videoProjectorFields()`), `projectorRouter()` in
`api/video-projector/<brand>/`, and its address in the app (`home/homeDevices.ts`).

#### Epson (EH-QS100W)

ESC/VP21 commands, over the RS-232 port of the projector or over the network; `connection` chooses:

- `serial`: `{ name, connection: "serial", serialPortPath, projectorModel }`. The port of the server (a USB
  adapter, `/dev/ttyUSB0`, or better its stable link in `/dev/serial/by-id/`), at 9600 bauds, 8 data bits, no
  parity, 1 stop bit, with a crossed (null modem) cable. No password. Each session starts with a bare carriage
  return, answered by `:` once the projector is ready (`504` if it does not answer within 3 s: cable, power);
  `502` when the port cannot be opened.
- `network` (the default, and that of the projectors saved before the choice existed):
  `{ name, connection: "network", host, port?, password?, projectorModel }`, ESC/VP.net on TCP port 3629.

The edition form shows only the fields of the connection chosen (`x-visibleWhen` in the schema), and the
discovery of the serial ports (`/api/discovery/serial`) counts the ports used by an Epson.
The commands and their answers are the same either way (`lib/video-projector/epson/EscVp21.ts`, the transports
in `EscVpSerial.ts` and `EscVpNet.ts`). One session at a time per projector: Helix waits for its own, and, on
the network, tries again when the projector is busy.
A power command answers within 4 seconds (the projector only acknowledges once warmed up or cooled down);
meanwhile the state says `warming` or `cooling`. The inputs are read from the projector (`SOURCELIST?`).

On the projector, for the network (EH-QS100 user's guide):
- Network > Network Settings > Projector Control > **Command Communication: Compatible**: commands with the
  **Monitor Password** in plain text (16 letters or digits at most). *Protected* uses another authentication,
  that Helix does not speak. The Monitor Password is set once in Epson Web Control (the projector's address
  in a browser, user `EPSONWEB`, the Web Control Password); give it in `password`, encrypted with
  `HELIX_SECRET` (see Devices' secrets).
- Operation > **Standby Mode: Communication On**, else the projector cannot be turned on over the network.
- Its inputs: HDMI1, HDMI2 and USB (Content Playback), read from the projector. The projector also speaks
  PJLink Class 2 (port 4352, PJLink Password): not used by Helix, ESC/VP21 gives more (state, inputs, faults).

### Computers (network endpoints)

`POST /api/network/endpoints/:id/wake` sends a Wake-on-LAN magic packet (UDP, `port`, 7 by default, to
`gateway4`/`gateway6`, else the broadcast address); `GET …/alive` pings `ip4` (else `ip6`).

`POST /api/network/endpoints/:id/shutdown` turns the computer off through a shutdown service running on it,
an HTTP server on `ip4` (else `ip6`) and `shutdownPort`:

1. `GET /status`: the service must answer `2xx`, else nothing is sent (`503` if it does not answer within
   3 s, `502` if it refuses);
2. `POST /shutdown`: `200` `{ message }` once the service answered `2xx` (`504` without an answer within 5 s).

With a `shutdownToken`, both requests carry `Authorization: Bearer <token>`; a `401`/`403` is answered with
a message about the token. The token is encrypted with `HELIX_SECRET` and never given by the API (see
Devices' secrets); redirections are not followed, so it goes to that address only, and nothing of the
service's answers is passed on. The requests are plain HTTP: on a network you don't trust, put the service
behind a TLS proxy. `400` when the endpoint has no address or no `shutdownPort`.

### Daikin air conditioners

The units are reached through the local HTTP API of their Wi-Fi adapter (BRP069…), with
[daikin-controller](https://www.npmjs.com/package/daikin-controller) 2.x. One connection is kept per
address, without polling.

- `GET /api/air/daikin/:id/consumption`: the electricity used, in kWh, as the adapter counts it (read at
  most every 10 minutes): `days` (the last 7, today last), `hours` (today and yesterday hour by hour,
  heating and cooling apart, recent adapters only), `months` (this year and the previous one) and
  `todayRuntime` (minutes). Shown in the details of the card.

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
