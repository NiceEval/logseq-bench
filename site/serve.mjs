import { render } from "./build.mjs";
import { createServer } from "node:http";
const port = Number(process.env.PORT || 4173);
createServer(async (req, res) => {
  if (req.url?.split("?")[0] !== "/") return res.writeHead(404).end();
  let html;
  try {
    html = await render();
  } catch (error) {
    console.error(error);
    return res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end("读取 NiceEval 成绩失败，请检查本地服务日志。");
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
  res.end(html);
}).listen(port, "127.0.0.1", () => console.log("http://127.0.0.1:" + port));
