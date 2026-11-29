import type { PlaybackResponse } from "../api/contracts";
import type { LocalLibraryLookup, LocalLibraryQuality } from "./local-library";
import type { SpatialCodec } from "../qq-qualities";
/**
 * 播放引擎的依赖注入边界。
 *
 * 引擎从旧 src/utils/Player.js 移植,逻辑照抄;所有对 Pinia store、
 * $message/$dialog、mediaSession、DOM(document.title / Image / Electron IPC)
 * 的隐式依赖在此收敛为显式接口,由应用层(web / Electron renderer)注入。
 *
 * State 三件套的字段名与旧 store 完全一致,便于 U2 阶段用 zustand
 * 实现同构投影并保持 localStorage 持久化键兼容。
 */
import type { Notifier } from "../types/notify";
import type { ParsedLyric, Song } from "../types/song";
import type { RoomState } from "../listen-together/types";

/** 对应旧 stores/musicData.js */
export interface MusicState {
  playList: Song[];
  playSongData: Song;
  privateFmSong?: Song;
  playSongLyric: ParsedLyric;
  /** 未完成或失败时仍不能判定为无歌词。 */
  playSongLyricStatus?: "idle" | "loading" | "ready" | "error";
  /** 私人 FM 模式下返回 privateFmSong,否则 playSongData(旧 getPlaySongData getter) */
  readonly getPlaySongData: Song;
  setPlayHistory(data: Song | null, clean?: boolean): void;
  /** 私人 FM:切换至下一首 FM 歌曲(旧 musicData.setPersonalFm) */
  setPersonalFm(change: boolean): Promise<void>;
}

/** 对应旧 stores/siteStatus.js(引擎触及的字段) */
export interface PlayTimeData {
  currentTime: number;
  duration: number;
  bar: string | number;
  played: string;
  durationTime: string;
}

export interface PlaybackQualityState {
  songKey: string;
  actualLevel: string | null;
  requestedLevel: string;
  availableLevels: string[] | null;
  overrideLevel: string | null;
  switching: boolean;
  localLibraryQuality?: LocalLibraryQuality;
}

export interface StatusState {
  /** Runtime only: actual resource and one-play quality override; never persisted. */
  playbackQuality?: PlaybackQualityState | null;
  playbackResponse?: PlaybackResponse | null;
  playState: boolean;
  /** 音频正在跳转或等待数据；保留 playState 表示用户的播放意图。 */
  playBuffering?: boolean;
  playLoading: boolean;
  playUseOtherSource: boolean;
  playSeek: number;
  playSeekMs: number;
  /** 音乐资源自动缓存的下载进度(0-100);-1 表示当前没有在下载 */
  songCacheProgress: number;
  hasNextSong: boolean;
  coverTheme: Record<string, unknown>;
  coverBackground: string | null;
  playSongLyricIndex: number;
  playTimeData: PlayTimeData;
  playRate: number;
  playVolume: number;
  playVolumeMute: number;
  playIndex: number;
  playMode: "normal" | "fm" | "dj";
  playSongMode: "normal" | "random" | "repeat";
  playHeartbeatMode: boolean;
  isInRoom: boolean;
}

/** 对应旧 stores/siteSettings.js(引擎触及的字段) */
export interface PlayerSettings {
  songLevel: string;
  neteaseSongLevel?: string;
  songVolumeFade: boolean;
  memorySeek: boolean;
  useMusicCache: boolean;
  html5Player: boolean;
  simulationPlaying: boolean;
  showYrc: boolean;
  lyricsOffset: number;
  /** 歌词时间平移(ms,可负):正值让歌词整体延后出现,负值提前 */
  lyricsShiftMs: number;
  uncensorMaskedProfanity?: boolean;
  useAMttmlDB: boolean;
  removeInfo: boolean;
  removeAMInfo: boolean;
  themeAutoCover: boolean;
  themeAutoCoverType: string;
  listenTogetherSyncThreshold: number;
}

/** 对应旧 stores/siteData.js(引擎仅读 userId 用于播放上报) */
export interface SiteState {
  userData: { userId: number | string | null };
}

/**
 * 一起听桥接。引擎不直接持有 ListenTogetherClient,
 * 应用层将 client + 房间状态包装为此接口注入。
 */
export interface ListenTogetherBridge {
  roomState: RoomState;
  serverTimeOffset: number;
  sendNext(): void;
  sendChangeIndex(type: "next" | "prev"): void;
  sendPlayOrPause(): void;
  sendSeek(seconds: number): void;
}

/** 对应旧 utils/mediaSession.js 的五个导出;web 与 Electron 均由平台层实现 */
export interface MediaSessionAdapter {
  bindActions(
    handlers: Record<
      string,
      (details?: { seekTime?: number; seekOffset?: number }) => void
    >,
  ): void;
  setMetadata(meta: {
    title: string;
    artist: string;
    album: string;
    artwork: { src: string; sizes: string; type: string }[];
  }): void;
  setPlaybackState(playing: boolean): void;
  updatePosition(
    state: { duration: number; position: number; playbackRate: number },
    force?: boolean,
  ): void;
  clear(): void;
}

export const noopMediaSession: MediaSessionAdapter = {
  bindActions: () => {},
  setMetadata: () => {},
  setPlaybackState: () => {},
  updatePosition: () => {},
  clear: () => {},
};

/** 环境能力(浏览器/Electron 差异全部收敛在这里) */
/** 播放控制公共接口，由 Howler 或 NAC AudioWorklet 实现。 */
export interface PlayerAudio {
  /** Optional read-only branch point for playback visualization. */
  analysisOutput?(): AudioNode | null;
  on(event: string, callback: (...args: any[]) => void): unknown;
  once(event: string, callback: (...args: any[]) => void): unknown;
  off(event: string, callback?: (...args: any[]) => void): unknown;
  play(): unknown;
  pause(): unknown;
  stop(): unknown;
  unload(): unknown;
  playing(): boolean;
  state(): string;
  duration(): number;
  seek(): number;
  seek(value: number): unknown;
  volume(): number;
  volume(value: number): unknown;
  rate(value: number): unknown;
  fade(from: number, to: number, duration: number): unknown;
}

export interface PlayerEnv {
  localLibraryLookup?(): LocalLibraryLookup | undefined;
  supportedQQCodecs?(): string[];
  /** Safari 原生 FLAC seek 的媒体时钟可能与实际样本失步。 */
  preferSoftwareFlac?(): boolean;
  /** 更新页面标题(旧 document.title 写入点) */
  setTitle(title: string): void;
  /** 播放上报用会话 id(旧 helper.getSessionId) */
  sessionId(): string;
  /** 致命错误对话框确认后的整页刷新(旧 location.reload) */
  reload(): void;
  /** 本地歌曲封面解析(旧 helper.getLocalCoverData,仅 Electron 宿主有实现) */
  resolveLocalCover?(path: string): Promise<string | undefined>;
  /**
   * 音频缓存:URL → Blob URL(旧 helper.getBlobUrlFromUrl);缺省直接返回原 URL。
   * onProgress 为下载进度回调(0-100),供 UI 把进度条临时用作下载进度显示。
   */
  toBlobUrl?(
    url: string,
    onProgress?: (percent: number) => void,
  ): Promise<string>;
  supportedSpatialCodecs?(): readonly SpatialCodec[];
  decodeSpatial?(
    codec: SpatialCodec,
    url: string,
    signal: AbortSignal,
    onProgress: (percent: number) => void,
    /** 普通 FLAC 边下载边解码；空间音源默认保留原有输出选择。 */
    streamInput?: boolean,
  ): Promise<
    | { player: PlayerAudio; dispose(): void }
    | { url: string; format: string; native: true; dispose(): void }
  >;
  /** 在取链前的用户手势内解锁 PCM 音频上下文。 */
  unlockNac?(): void;
  /** NAC 首块就绪即返回播放器；后台继续解码，dispose 释放资源。 */
  decodeNac?(
    url: string,
    signal: AbortSignal,
    onProgress: (percent: number) => void,
  ): Promise<
    | {
        url: string;
        format: string;
        dispose(): void;
      }
    | { player: PlayerAudio; dispose(): void }
  >;
  /** 封面渐变取色(旧 utils/cover-color.getCoverGradient,DOM 实现留在应用层) */
  coverGradient?(coverUrl: string): Promise<string>;
  /**
   * 播放 tick 回调(旧 updateHookData 的调用点)。
   * 应用层在此组装宿主契约 v2 的 HookPayload 并广播,core 不感知契约。
   */
  onTick?(): void;
  /** 显式跳转完成、进度状态已更新后通知 UI,区别于自然播放 tick。 */
  onSeek?(): void;
}

/** 引擎依赖总集 */
export interface PlayerDeps {
  music(): MusicState;
  status(): StatusState;
  settings(): PlayerSettings;
  site(): SiteState;
  lt(): ListenTogetherBridge;
  notify: Notifier;
  media: MediaSessionAdapter;
  env: PlayerEnv;
}
