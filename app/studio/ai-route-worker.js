import { loadMap } from "./map-data.js";
import { generatePlayerLikeRoute } from "./ai-route.js";

self.onmessage = async ({ data }) => {
  try {
    const map = await loadMap(data.place, async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Could not load map data (${response.status}).`);
      return response.json();
    });
    const routes = [];
    for (let i = 0; i < data.players.length; i++) {
      const player = data.players[i];
      routes.push(generatePlayerLikeRoute(data.drill, map, player.start, player.samples));
      self.postMessage({ type: "progress", completed: i + 1, total: data.players.length });
    }
    self.postMessage({ type: "result", routes });
  } catch (error) {
    self.postMessage({ type: "error", message: error.message || "Could not generate routes." });
  }
};
