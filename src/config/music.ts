export interface MusicTrack {
  name: string;
  artist: string;
  url: string;
  cover: string;
  lrc?: string;
}

export interface MusicConfig {
  enabled: boolean;
  /** "meting" fetches playlist via Meting API with automatic fallback to local; "local" uses local only */
  mode: "meting" | "local";
  volume: number;
  playMode: "list" | "one" | "random";
  showLyrics: boolean;
  meting: {
    api: string;
    server: string;
    type: string;
    id: string;
    auth: string;
    fallbackApis: string[];
  };
  local: {
    playlist: MusicTrack[];
  };
}

/** Playlist 10046455237 migrated from Firefly with verified working primary Meting API */
export const musicConfig: MusicConfig = {
  enabled: true,
  mode: "meting",
  volume: 0.7,
  playMode: "list",
  showLyrics: true,
  meting: {
    api: "https://api.injahow.cn/meting/?server=:server&type=:type&id=:id",
    server: "netease",
    type: "playlist",
    id: "10046455237",
    auth: "",
    fallbackApis: [
      "https://api.moeyao.cn/meting/?server=:server&type=:type&id=:id",
      "https://api.i-meto.com/meting/api?server=:server&type=:type&id=:id&r=:r",
    ],
  },
  local: {
    playlist: [
      {
        name: "使一颗心免于哀伤",
        artist: "知更鸟 / HOYO-MiX / Chevy",
        url: "/assets/music/使一颗心免于哀伤-哼唱.mp3",
        cover: "/assets/music/cover/109951169585655912.webp",
        lrc: "",
      },
    ],
  },
};
