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

## Design

Colors, radii (`RADIUS`) and touch sizes (`TOUCH`) are defined once in
`src/theme.ts`, for a light and a dark color scheme (MUI CSS variables, the
`data-helix-mode` attribute on `<html>`). Use the palette keys (`surface.muted`,
`accent.soft`, `warningSoft`…), the `value` and `cardTitle` typography variants
and the `tonal` button variant rather than raw colors or sizes in components.

The theme follows the system unless a choice is made in « Affichage »; that menu
also keeps the screen on and opens the wall tablet mode (`#/wall`: full screen,
clock, routines, chosen rooms, dimmed at night after a minute without a touch).
