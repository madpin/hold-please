// Development proxy for the Bun API and stream routes.
import { defineConfig } from "vite";

const target = `http://localhost:${process.env.PORT || 3000}`;
const apiOrigin = new URL(process.env.PUBLIC_URL || target).origin;

export default defineConfig({
  appType: "spa",
  server: {
    proxy: {
      "/api": {
        target,
        configure(proxy) {
          proxy.on("proxyReq", (outgoing, incoming) => {
            // Preserve the server's origin check across the dev-only proxy.
            const origin = incoming.headers.origin;
            if (origin && URL.parse(origin)?.host === incoming.headers.host)
              outgoing.setHeader("Origin", apiOrigin);
          });
        },
      },
      "/stream": target,
    },
  },
});
