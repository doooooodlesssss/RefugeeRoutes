// Everything under /api/desk needs or manages an account, except reading a shared report.
import { handle } from "../../../server/desk.ts";
import type { Context } from "../../../server/http.ts";

export const onRequest = ({ request, env, params }: Context): Promise<Response> => handle(request, [params.path ?? []].flat().join("/"), env.DB);
