import { defineConfig, type Connect } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// Match Cloudflare's extensionless HTML routes before Vite falls back to the SPA.
const publicPages: Connect.NextHandleFunction = (req, _res, next) => {
  const request = req as { url?: string };
  request.url = request.url?.replace(/^\/(privacy|terms)(?=\?|$)/, "/$1.html");
  next();
};
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "public-pages",
      configureServer(server) {
        server.middlewares.use(publicPages);
      },
      configurePreviewServer(server) {
        server.middlewares.use(publicPages);
      },
    },
  ],
});
