import type { APIRoute } from "astro";
import { readTraces, readDetail } from "../../../traces.js";

export async function getStaticPaths() {
  const records = await readTraces();
  return records.map(({ summary, detail }) => ({ params: { key: summary.key }, props: { detail } }));
}

export const GET: APIRoute = async ({ params, props }) => {
  const detail = props.detail ?? await readDetail(params.key);
  return detail ? Response.json(detail) : new Response(null, { status: 404 });
};
