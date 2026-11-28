import { useSyncExternalStore } from "react";
import { Switch } from "@/components/ui/switch";
import {
  hasLocalLibraryHook,
  localLibraryEndpoint,
  subscribeLocalLibraryHooks,
} from "@/player/local-library";
import {
  MAX_LOCAL_LIBRARY_TIMEOUT,
  MIN_LOCAL_LIBRARY_TIMEOUT,
  useSettingsStore,
} from "@/stores/settings";
import { SettingItem, SettingSection } from "./SettingItem";
import { SettingNumber } from "./SettingNumber";

const set = useSettingsStore.setState;

const requestExample = `{
  "platform": "qq",
  "id": "0005dirY2kDGd8",
  "level": "rs",
  "audio_api": 2,
  "codecs": "mp3,aac,flac,ogg,nac",
  "timestamp": 1795847206831,
  "prefer_local_quality": true,
  "data": [],
  "code": 200
}`;

const responseExample = `{
  "use_local": true,
  "url": "http://127.0.0.1:8765/audio/example.flac",
  "quality": { "level": "SQ", "label": "无损 FLAC", "format": "flac" }
}`;

const hookExample = `window.$MeTMusic_LocalLibrary = async ({ platform, id }, signal) => {
  // platform 为 "qq" 或 "netease"。
  return { use_local: false };
};`;

export function LocalLibrarySettings() {
  const enabled = useSettingsStore((state) => state.localLibraryEnabled);
  const apiUrl = useSettingsStore((state) => state.localLibraryApiUrl);
  const preferQuality = useSettingsStore((state) => state.localLibraryPreferQuality);
  const timeout = useSettingsStore((state) => state.localLibraryTimeoutMs);
  const injected = useSyncExternalStore(subscribeLocalLibraryHooks, hasLocalLibraryHook, () => false);
  const invalid = !injected && apiUrl.trim() !== "" && !localLibraryEndpoint(apiUrl.trim());

  return (
    <SettingSection title="本地曲库">
      <SettingItem name="启用本地曲库" tip="在线歌曲取链后查询本地文件，设置在下次取链时生效。">
        <Switch aria-label="启用本地曲库" checked={enabled} onCheckedChange={(value) => set({ localLibraryEnabled: value })} />
      </SettingItem>
      <SettingItem
        name="本地曲库 API 地址"
        column
        tip={
          <span id="local-library-api-help">
            {injected
              ? "接入方式：Hook注入。将 Hook 设回 undefined 后可恢复使用已保存的地址。"
              : "接入方式：API 地址。此处只填包含接口路径的完整 URL。播放器会自动把歌曲数据放在 POST 的 JSON 请求体中。"}
          </span>
        }
      >
        <input
          type="url"
          aria-label="本地曲库 API 地址"
          aria-invalid={invalid}
          aria-describedby={
            invalid ? "local-library-api-help local-library-api-error" : "local-library-api-help"
          }
          autoCapitalize="none"
          spellCheck={false}
          disabled={injected}
          value={apiUrl}
          placeholder="http://127.0.0.1:8765/api/library/playback"
          onChange={(event) => set({ localLibraryApiUrl: event.target.value })}
          className="w-full rounded-lg border border-[var(--met-border)] bg-[var(--met-bg)] px-3 py-2 text-sm text-[var(--met-fg)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--met-primary)] disabled:opacity-50"
        />
        {invalid && <p id="local-library-api-error" className="mt-2 text-xs text-red-500">请输入完整的 HTTP 或 HTTPS 接口地址。</p>}
      </SettingItem>
      <SettingItem name="优先播放本地音质" tip="将偏好传给曲库。关闭时，曲库应优先匹配本次请求的音质。">
        <Switch aria-label="优先播放本地音质" checked={preferQuality} onCheckedChange={(value) => set({ localLibraryPreferQuality: value })} />
      </SettingItem>
      <SettingItem name="本地曲库请求超时" column tip="同时用于 HTTP 和 Hook 查询，超时后继续处理云端音源。">
        <SettingNumber
          label="本地曲库请求超时"
          value={timeout}
          min={MIN_LOCAL_LIBRARY_TIMEOUT}
          max={MAX_LOCAL_LIBRARY_TIMEOUT}
          step={100}
          unit="ms"
          onChange={(value) => set({ localLibraryTimeoutMs: value })}
        />
      </SettingItem>
      <details className="rounded-lg border border-[var(--met-border)] bg-[var(--met-bg-elevated)] px-5 py-4">
        <summary className="cursor-pointer text-base font-medium text-[var(--met-fg)]">接入文档</summary>
        <div className="mt-3 space-y-3 text-sm leading-6 text-[var(--met-fg-dim)]">
          <p>HTTP 接入只需填写接口 URL，例如 <code>http://127.0.0.1:8765/api/library/playback</code>。启用后，播放器在切歌或切换音质时先请求 <code>/api/web/song/url/v1</code>，再向填写的地址发起 <code>POST</code>，请求头为 <code>Content-Type: application/json</code>。</p>
          <p>JSON 请求体包含原 v1 查询参数、完整的 <code>data</code> 和 <code>code</code>，以及本地音质偏好 <code>prefer_local_quality</code>。<code>codecs</code> 随原 v1 请求传入，示例以空 <code>data</code> 缩写。</p>
          <pre className="overflow-x-auto rounded-lg bg-[var(--met-bg)] p-3 text-xs">{requestExample}</pre>
          <p>命中时返回 HTTP 200 和以下 JSON。可通过 <code>quality.level</code> 标识实际音质，通过 <code>label</code> 提供显示名称，通过 <code>format</code> 指定文件格式。播放 URL 建议使用绝对地址。相对地址以接口 URL 或调用 Hook 的页面 URL 为基准。无文件扩展名时请提供 <code>format</code>。</p>
          <pre className="overflow-x-auto rounded-lg bg-[var(--met-bg)] p-3 text-xs">{responseExample}</pre>
          <p>未命中时返回 <code>{'{"use_local": false}'}</code>。超时、请求失败或响应无效时继续使用云端取链结果。跨域接口应允许当前 UI 的来源、POST 和 Content-Type。音频服务也应允许当前来源，并支持 Range 请求以便拖动进度。请只接入你信任的服务，<code>data</code> 包含云端播放链接。</p>
          <p>QQ 和网易云共用 <code>window.$MeTMusic_LocalLibrary</code>，初始值为 <code>undefined</code>。函数收到与 HTTP 相同的请求数据，通过 <code>request.platform</code> 区分 <code>qq</code> 和 <code>netease</code>，第二个参数是用于超时和取消的 <code>AbortSignal</code>。函数可同步返回，也可返回 Promise。将 Hook 设回 <code>undefined</code> 可恢复 HTTP 接入。</p>
          <pre className="overflow-x-auto rounded-lg bg-[var(--met-bg)] p-3 text-xs">{hookExample}</pre>
        </div>
      </details>
    </SettingSection>
  );
}
