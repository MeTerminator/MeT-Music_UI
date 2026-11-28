import { z } from "zod";
import type {
  LocalLibraryLookup,
  LocalLibraryRequest,
  LocalLibraryResponse,
} from "@met/core";
import { useSettingsStore } from "@/stores/settings";

type LocalLibraryHook = (
  payload: LocalLibraryRequest,
  signal: AbortSignal,
) => LocalLibraryResponse | Promise<LocalLibraryResponse>;

declare global {
  interface Window {
    $MeTMusic_LocalLibrary?: LocalLibraryHook;
  }
}

const hookName = "$MeTMusic_LocalLibrary";
const hooksChanged = "met:local-library-hooks-changed";

if (typeof window !== "undefined" &&
    Object.getOwnPropertyDescriptor(window, hookName)?.configurable !== false) {
  let hook = window[hookName];
  Object.defineProperty(window, hookName, {
    configurable: true,
    get: () => hook,
    set: (value: LocalLibraryHook | undefined) => {
      hook = value;
      window.dispatchEvent(new Event(hooksChanged));
    },
  });
}

export const hasLocalLibraryHook = () => typeof window[hookName] === "function";

export const subscribeLocalLibraryHooks = (callback: () => void) => {
  window.addEventListener(hooksChanged, callback);
  return () => window.removeEventListener(hooksChanged, callback);
};

export const localLibraryEndpoint = (value: string) => {
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.hash)
      return url;
  } catch {
    // 用户可以在输入框里暂存尚未填写完的地址。
  }
  return null;
};

const localHitSchema = z.object({
  use_local: z.literal(true),
  url: z.string().trim().min(1),
  quality: z.object({
    level: z.string().trim().min(1).optional(),
    label: z.string().trim().min(1).optional(),
    format: z.enum([
      "mp3", "mpeg", "m4a", "mp4", "aac", "ogg", "oga", "opus",
      "wav", "wave", "flac", "webm", "weba", "nac",
    ]).optional(),
  }).optional(),
});

export const getLocalLibraryLookup = (): LocalLibraryLookup | undefined => {
  const {
    localLibraryEnabled,
    localLibraryApiUrl,
    localLibraryPreferQuality,
    localLibraryTimeoutMs,
  } = useSettingsStore.getState();
  if (!localLibraryEnabled) return;
  const hook = window[hookName];
  const endpoint = typeof hook === "function" ? null : localLibraryEndpoint(localLibraryApiUrl.trim());
  if (typeof hook !== "function" && !endpoint) return;

  return async (params, response, parentSignal) => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (parentSignal.aborted) return null;
    parentSignal.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, localLibraryTimeoutMs);
    try {
      const payload: LocalLibraryRequest = {
        ...params,
        ...response,
        prefer_local_quality: localLibraryPreferQuality,
      };
      const cancelled = new Promise<null>((resolve) => {
        controller.signal.addEventListener("abort", () => resolve(null), { once: true });
      });
      const lookup = async () => {
        if (endpoint) {
          const result = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
            credentials: "omit",
            signal: controller.signal,
          });
          return result.ok ? result.json() : null;
        }
        return hook?.(structuredClone(payload), controller.signal);
      };
      const parsed = localHitSchema.safeParse(await Promise.race([lookup(), cancelled]));
      if (!parsed.success || controller.signal.aborted) return null;
      const hit = parsed.data;
      const playbackUrl = new URL(hit.url, endpoint ?? window.location.href);
      if (playbackUrl.protocol === "blob:" && !endpoint)
        return { ...hit, url: playbackUrl.href };
      if (["http:", "https:"].includes(playbackUrl.protocol) && !playbackUrl.username && !playbackUrl.password)
        return { ...hit, url: playbackUrl.href };
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
      parentSignal.removeEventListener("abort", abort);
    }
  };
};
