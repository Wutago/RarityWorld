
const SUPABASE_URL = "https://sgxaqogyowhmgzlxebpd.supabase.co";

const SUPABASE_KEY =
  "sb_publishable_pBnjwpD3OdToM2FGZDL6rw_lcMvjpSv";

export async function serverRequest(action = "me", params = {}) {
  const initData = window.Telegram?.WebApp?.initData;

  if (!initData) {
    throw new Error("Открой игру через Telegram");
  }

  const response = await fetch(
    `${SUPABASE_URL}/functions/v1/rarity-world-api`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_KEY,
      },
      body: JSON.stringify({
        initData,
        action,
        ...params,
      }),
    }
  );

  const result = await response.json();

  if (!response.ok) {
    throw new Error(
      result.error || `Ошибка сервера: ${response.status}`
    );
  }

  return result;
}

export async function connectTelegram() {
  return serverRequest("me");
}

export async function saveGame(game_state) {
  return serverRequest("save_game", { game_state });
}

export async function createClan(name, tag, description = "") {
  return serverRequest("create_clan", { name, tag, description });
}

export async function joinClan(clan_id) {
  return serverRequest("join_clan", { clan_id });
}

export async function leaveClan() {
  return serverRequest("leave_clan");
}

export async function getPlayerRanking() {
  return serverRequest("player_ranking");
}

export async function getClanRanking() {
  return serverRequest("clan_ranking");
}

export async function getClans() {
  return serverRequest("clans");
}
