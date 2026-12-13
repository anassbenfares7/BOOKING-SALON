interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  BACKEND_URL: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const requestUrl = new URL(request.url);

    if (requestUrl.pathname === "/api" || requestUrl.pathname.startsWith("/api/")) {
      const backendPath = requestUrl.pathname.slice("/api".length) || "/";
      const backendUrl = new URL(`${backendPath}${requestUrl.search}`, env.BACKEND_URL);
      return fetch(new Request(backendUrl, request));
    }

    return env.ASSETS.fetch(request);
  },
};
