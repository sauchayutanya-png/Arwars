
const WORLD_RADIUS = 150;
const MAX_HEALTH = 100;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Multiplayer WebSocket connection
    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("WebSocket required", {
          status: 426
        });
      }

      const id = env.GAME_ROOM.idFromName("public-world");
      const room = env.GAME_ROOM.get(id);

      return room.fetch(request);
    }

    // Serve website files through Cloudflare Assets
    return env.ASSETS.fetch(request);
  }
};

export class GameRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.players = new Map();
    this.sockets = new Map();
    this.cooldowns = new Map();
  }

  async fetch(request) {
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    server.accept();

    const id = crypto.randomUUID();

    this.players.set(id, {
      id,
      name: "Player",
      lat: null,
      lon: null,
      health: MAX_HEALTH,
      score: 0,
      lastSeen: Date.now()
    });

    this.sockets.set(id, server);

    server.send(JSON.stringify({
      type: "welcome",
      id
    }));

    server.addEventListener("message", event => {
      this.handleMessage(id, event.data);
    });

    server.addEventListener("close", () => {
      this.removePlayer(id);
    });

    server.addEventListener("error", () => {
      this.removePlayer(id);
    });

    this.broadcast();

    return new Response(null, {
      status: 101,
      webSocket: client
    });
  }

  removePlayer(id) {
    this.players.delete(id);
    this.sockets.delete(id);
    this.cooldowns.delete(id);
    this.broadcast();
  }

  distance(a, b) {
    if (
      a.lat === null || b.lat === null ||
      a.lon === null || b.lon === null
    ) {
      return Infinity;
    }

    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLon = (b.lon - a.lon) * rad;

    const x =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(dLon / 2) ** 2;

    return 6371000 * 2 *
      Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  }

  handleMessage(id, raw) {
    let data;

    try {
      data = JSON.parse(raw);
    } catch {
      return;
    }

    const player = this.players.get(id);
    if (!player) return;

    if (data.type === "update") {
      const lat = Number(data.lat);
      const lon = Number(data.lon);

      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        Math.abs(lat) > 90 ||
        Math.abs(lon) > 180
      ) {
        return;
      }

      player.name = String(data.name || "Player")
        .replace(/[<>]/g, "")
        .slice(0, 16);

      player.lat = lat;
      player.lon = lon;
      player.lastSeen = Date.now();

      this.broadcast();
    }

    if (data.type === "tag") {
      const target = this.players.get(String(data.target));
      const now = Date.now();

      if (!target || target.id === id) return;
      if (now - (this.cooldowns.get(id) || 0) < 3000) return;
      if (target.health <= 0) return;
      if (this.distance(player, target) > WORLD_RADIUS) return;

      this.cooldowns.set(id, now);
      target.health = Math.max(0, target.health - 10);
      player.score += 10;

      this.broadcast();
    }
  }

  broadcast() {
    const now = Date.now();

    // Remove inactive players first
    for (const [id, player] of this.players) {
      if (now - player.lastSeen > 60000) {
        this.players.delete(id);
        this.sockets.delete(id);
        this.cooldowns.delete(id);
      }
    }

    // Send nearby player information
    for (const [id, player] of this.players) {
      const nearby = [];

      for (const other of this.players.values()) {
        if (
          other.id !== id &&
          this.distance(player, other) <= WORLD_RADIUS
        ) {
          nearby.push({
            id: other.id,
            name: other.name,
            health: other.health,
            score: other.score
          });
        }
      }

      const socket = this.sockets.get(id);

      if (socket) {
        try {
          socket.send(JSON.stringify({
            type: "players",
            me: {
              health: player.health,
              score: player.score
            },
            players: nearby
          }));
        } catch {
          this.players.delete(id);
          this.sockets.delete(id);
          this.cooldowns.delete(id);
        }
      }
    }
  }
}
