import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { makeChecker } from "./auth.mjs";
import { makeHandler } from "./app.mjs";
import { makeLawProxy } from "./lawwatch.mjs";

const check = makeChecker({ allowedEmail: process.env.ALLOWED_EMAIL, audience: process.env.IAP_AUDIENCE });
const root = fileURLToPath(new URL("../dist", import.meta.url));
const port = Number(process.env.PORT || 8080);
createServer(makeHandler({ check, root, law: makeLawProxy({ oc: process.env.LAW_OC }) })).listen(port, () => console.log(`listening on ${port}`));
