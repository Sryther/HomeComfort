# Helix app

Web interface of Helix, built with [Vite](https://vite.dev), React and MUI.

## Available scripts

### `npm start`

Runs the app in development mode on [http://localhost:3000](http://localhost:3000),
with hot reload.

### `npm run build`

Type-checks the code and builds the app for production into the `build` folder.

### `npm run preview`

Serves the production build locally.

### `npm run compile`

Type-checks the code only.

## Configuration

By default the app calls the API on the origin of the page (`<origin>/api`).
Set `VITE_API_HOST` at build time (e.g. `VITE_API_HOST=http://192.168.1.10:3000`)
to target another server.
