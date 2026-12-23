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
