import type { APIRoute } from "astro";
import { readTraces } from "../../../traces.js";

export async function getStaticPaths() {
  const records = await readTraces();
  return records.map(({ summary, detail }) => ({ params: { key: summary.key }, props: { detail } }));
}

export const GET: APIRoute = ({ props }) => Response.json(props.detail);
