import "@netlify/database";
import { withLambda } from "@netlify/aws-lambda-compat";
import handlers from "../lib/scheduleHandlers.js";

export default withLambda(handlers.backup);

export const config = {
  schedule: "0 */4 * * 1-6"
};
